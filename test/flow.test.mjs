// End-to-end test: full OAuth flow + MCP calls against a mock Canvas, plus attack cases.
// Run with: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';

const APP_PORT = 18787;
const CANVAS_PORT = 18788;
process.env.SEAL_KEY = crypto.randomBytes(32).toString('base64');
process.env.PUBLIC_URL = `http://localhost:${APP_PORT}`;
process.env.UNSAFE_ALLOW_LOCAL_CANVAS = '1';
delete process.env.VERCEL;

const APP = `http://localhost:${APP_PORT}`;
const CANVAS = `http://localhost:${CANVAS_PORT}`;
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const GOOD_TOKEN = 'good-canvas-token';
const canvasRequests = [];

const mockCanvas = http.createServer((req, res) => {
  canvasRequests.push(req.url);
  if (req.headers.authorization !== `Bearer ${GOOD_TOKEN}`) {
    res.writeHead(401, { 'content-type': 'application/json' }).end('{"errors":[{"message":"Invalid access token."}]}');
    return;
  }
  if (req.url.startsWith('/api/v1/users/self')) {
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 7, name: 'Test Student' }));
  } else if (req.url.startsWith('/api/v1/courses')) {
    res.writeHead(200, {
      'content-type': 'application/json',
      // A hostile "next page" link to another host: must NOT be followed.
      link: '<https://attacker.invalid/steal?page=2>; rel="next"',
    }).end(JSON.stringify([{ id: 101, name: 'Accounting', course_code: 'ACC', term: { name: 'MT26' } }]));
  } else {
    res.writeHead(404).end('[]');
  }
});

let appServer;
before(async () => {
  await new Promise(r => mockCanvas.listen(CANVAS_PORT, r));
  const { createApp } = await import('../dist/app.js');
  appServer = await new Promise(r => { const s = createApp().listen(APP_PORT, () => r(s)); });
});
after(() => { appServer?.close(); mockCanvas.close(); });

const b64url = buf => buf.toString('base64url');
const pkce = () => {
  const verifier = b64url(crypto.randomBytes(32));
  return { verifier, challenge: b64url(crypto.createHash('sha256').update(verifier).digest()) };
};
const form = obj => new URLSearchParams(obj).toString();

async function register(redirect = CALLBACK) {
  return fetch(`${APP}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect], token_endpoint_auth_method: 'client_secret_post',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] }),
  });
}

async function startAuthorize(client, challenge, state = 'st-123') {
  const url = new URL(`${APP}/authorize`);
  Object.entries({ response_type: 'code', client_id: client.client_id, redirect_uri: CALLBACK,
    code_challenge: challenge, code_challenge_method: 'S256', state, resource: `${APP}/mcp` })
    .forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, { redirect: 'manual' });
  const html = await res.text();
  const pending = html.match(/name="pending" value="([^"]+)"/)?.[1];
  return { res, html, pending };
}

const connect = (fields) => fetch(`${APP}/connect`, {
  method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form(fields),
});

async function token(client, fields) {
  return fetch(`${APP}/token`, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: client.client_id, client_secret: client.client_secret, ...fields }),
  });
}

async function fullSignIn() {
  const client = await (await register()).json();
  const { verifier, challenge } = pkce();
  const { pending } = await startAuthorize(client, challenge);
  const res = await connect({ pending, canvas_url: CANVAS, canvas_token: GOOD_TOKEN });
  const code = new URL(res.headers.get('location')).searchParams.get('code');
  const tokens = await (await token(client, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CALLBACK })).json();
  return { client, tokens };
}

const mcp = (bearer, body) => fetch(`${APP}/mcp`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) },
  body: JSON.stringify(body),
});
const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } };

test('publishes OAuth discovery metadata', async () => {
  const prm = await (await fetch(`${APP}/.well-known/oauth-protected-resource/mcp`)).json();
  assert.equal(prm.resource, `${APP}/mcp`);
  const as = await (await fetch(`${APP}/.well-known/oauth-authorization-server`)).json();
  assert.equal(as.registration_endpoint, `${APP}/register`);
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
});

test('refuses client registration for non-Claude redirect URIs', async () => {
  for (const bad of ['https://evil.example/cb', 'http://claude.ai/cb', 'https://claude.ai.evil.example/cb', 'https://user:pw@claude.ai/cb']) {
    const res = await register(bad);
    assert.equal(res.status, 400, bad);
  }
  assert.equal((await register()).status, 201);
});

test('sign-in page escapes the client name and sets security headers', async () => {
  const res = await fetch(`${APP}/register`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: '<script>alert(1)</script>', redirect_uris: [CALLBACK] }),
  });
  const client = await res.json();
  const { res: page, html } = await startAuthorize(client, pkce().challenge);
  assert.equal(page.status, 200);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
});

test('rejects wrong tokens, private addresses and tampered forms', async () => {
  const client = await (await register()).json();
  const { pending } = await startAuthorize(client, pkce().challenge);
  const cases = [
    [{ canvas_url: CANVAS, canvas_token: 'wrong' }, 'did not accept that token'],
    [{ canvas_url: 'https://169.254.169.254', canvas_token: 'x' }, 'not an IP address'],
    [{ canvas_url: 'http://example.com', canvas_token: 'x' }, 'Only https'],
    [{ canvas_url: 'https://metadata.google.internal', canvas_token: 'x' }, 'not a public Canvas site'],
    [{ canvas_url: CANVAS, canvas_token: '' }, 'Paste your Canvas access token'],
  ];
  for (const [fields, expected] of cases) {
    const res = await connect({ pending, ...fields });
    assert.equal(res.status, 400);
    assert.ok((await res.text()).includes(expected), expected);
  }
  const tampered = await connect({ pending: pending.slice(0, -4) + 'AAAA', canvas_url: CANVAS, canvas_token: GOOD_TOKEN });
  assert.equal(tampered.status, 400);
  assert.ok((await tampered.text()).includes('expired'));
});

test('full flow: sign in, exchange code with PKCE, call tools', async () => {
  const client = await (await register()).json();
  const { verifier, challenge } = pkce();
  const { pending } = await startAuthorize(client, challenge, 'state-abc');
  const res = await connect({ pending, canvas_url: CANVAS, canvas_token: GOOD_TOKEN });
  assert.equal(res.status, 302);
  const location = new URL(res.headers.get('location'));
  assert.equal(location.origin + location.pathname, CALLBACK);
  assert.equal(location.searchParams.get('state'), 'state-abc');
  const code = location.searchParams.get('code');
  assert.ok(!code.includes(GOOD_TOKEN), 'Canvas token must not be readable in the code');

  const wrongVerifier = await token(client, { grant_type: 'authorization_code', code, code_verifier: pkce().verifier, redirect_uri: CALLBACK });
  assert.equal(wrongVerifier.status, 400);

  const other = await (await register()).json();
  const stolen = await token(other, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CALLBACK });
  assert.equal(stolen.status, 400, 'a code must only work for the client it was issued to');

  const tokRes = await token(client, { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: CALLBACK });
  assert.equal(tokRes.status, 200);
  const tokens = await tokRes.json();
  assert.equal(tokens.token_type, 'Bearer');
  assert.ok(!tokens.access_token.includes(GOOD_TOKEN));

  const init = await mcp(tokens.access_token, initialize);
  assert.equal(init.status, 200);
  const info = (await init.json()).result.serverInfo;
  assert.equal(info.name, 'canvas-bridge');
  assert.ok(info.icons?.[0]?.src.endsWith('/icon-512.png'));

  const list = await (await mcp(tokens.access_token, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  const tools = list.result.tools;
  assert.equal(tools.length, 19);
  const submit = tools.find(t => t.name === 'submit_assignment');
  assert.equal(submit.annotations.readOnlyHint, false);
  assert.equal(submit.annotations.destructiveHint, true);
  assert.equal(tools.find(t => t.name === 'list_courses').annotations.readOnlyHint, true);
  assert.equal(tools.find(t => t.name === 'upload_file').inputSchema.properties.submit_after_upload.default, false);

  canvasRequests.length = 0;
  const call = await (await mcp(tokens.access_token, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'list_courses', arguments: {} } })).json();
  assert.ok(call.result.content[0].text.includes('Accounting'));
  assert.ok(canvasRequests.every(u => u.startsWith('/api/v1/')), 'only Canvas API paths requested');
  assert.equal(canvasRequests.filter(u => u.startsWith('/api/v1/courses')).length, 1, 'hostile next link not followed');
});

test('access is refused without a valid access token', async () => {
  const { tokens } = await fullSignIn();
  const none = await mcp(null, initialize);
  assert.equal(none.status, 401);
  assert.match(none.headers.get('www-authenticate'), /resource_metadata=/);
  assert.equal((await mcp(tokens.refresh_token, initialize)).status, 401, 'refresh token is not an access token');
  const flipped = tokens.access_token.slice(0, -2) + (tokens.access_token.endsWith('AA') ? 'BB' : 'AA');
  assert.equal((await mcp(flipped, initialize)).status, 401, 'tampered token rejected');
  const prevKey = process.env.SEAL_KEY;
  process.env.SEAL_KEY = crypto.randomBytes(32).toString('base64');
  assert.equal((await mcp(tokens.access_token, initialize)).status, 401, 'token from another key rejected');
  process.env.SEAL_KEY = prevKey;
});

test('refresh tokens work, but only for their own client', async () => {
  const { client, tokens } = await fullSignIn();
  const other = await (await register()).json();
  assert.equal((await token(other, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token })).status, 400);
  const res = await token(client, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
  assert.equal(res.status, 200);
  const fresh = await res.json();
  assert.equal((await mcp(fresh.access_token, initialize)).status, 200);
});

test('/mcp only accepts POST from MCP clients, and explains itself to browsers', async () => {
  assert.equal((await fetch(`${APP}/mcp`)).status, 405);
  assert.equal((await fetch(`${APP}/mcp`, { headers: { accept: 'text/event-stream' } })).status, 405);
  const browser = await fetch(`${APP}/mcp`, { headers: { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' } });
  assert.equal(browser.status, 200);
  assert.ok((await browser.text()).includes('This link is for Claude, not your browser'));
});

test('outbound guard refuses private addresses at connect time (DNS rebinding)', async () => {
  const { guardedLookup, isPrivateAddress } = await import('../dist/net.js');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '::ffff:7f00:1', '0:0:0:0:0:ffff:a9fe:a9fe', '::ffff:0:0']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '151.101.1.1', '2606:4700::1111', '::ffff:8.8.8.8', '::ffff:808:808', '1.1.1.1']) assert.equal(isPrivateAddress(ip), false, ip);

  process.env.UNSAFE_ALLOW_LOCAL_CANVAS = '0';
  try {
    const err = await new Promise(resolve => guardedLookup('localhost', {}, e => resolve(e)));
    assert.equal(err?.code, 'EBLOCKED');
    const fetchErr = await fetch(`http://localhost:${CANVAS_PORT + 50}/api/v1/users/self`).then(() => null, e => e);
    assert.equal(fetchErr?.cause?.code, 'EBLOCKED', 'new connection to a loopback-resolving host must be refused by the guard');
  } finally {
    process.env.UNSAFE_ALLOW_LOCAL_CANVAS = '1';
  }
});

test('sign-in page warns against links sent by someone else', async () => {
  const client = await (await register()).json();
  const { html } = await startAuthorize(client, pkce().challenge);
  assert.ok(html.includes('Only continue if you just clicked Connect in Claude yourself'));
});

test('sign-in form is rate limited', async () => {
  let status = 0;
  for (let i = 0; i < 12 && status !== 429; i++) {
    status = (await connect({ pending: 'x', canvas_url: 'x', canvas_token: 'x' })).status;
  }
  assert.equal(status, 429);
});

test('pages state they are independent of Instructure', async () => {
  const client = await (await register()).json();
  const { html } = await startAuthorize(client, pkce().challenge);
  assert.ok(html.includes('Not made by or affiliated with Instructure'));
  assert.ok(html.includes('src="/icon-512.png"'));
});
