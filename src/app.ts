import express, { type NextFunction, type Request, type Response } from 'express';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { mcpAuthRouter, getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { rateLimit } from 'express-rate-limit';
import { CanvasClient } from './canvas/client.js';
import { installOutboundGuard } from './net.js';
import { buildMcpServer } from './mcp.js';
import { completeSignIn, isAllowedRedirect, provider } from './provider.js';
import { open } from './seal.js';
import { connectPage, homePage, messagePage } from './pages.js';

function publicUrl(): URL {
  const raw = process.env.APP_URL ?? process.env.PUBLIC_URL
    ?? (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined)
    ?? `http://localhost:${process.env.PORT ?? 8787}`;
  const url = new URL(raw);
  return new URL(url.origin);
}

// Icons are read once at start-up from /public (bundled with the function on Vercel).
const publicDir = path.join(process.cwd(), 'public');
const assets: Record<string, { type: string; body: Buffer }> = {};
for (const [file, type] of [
  ['icon.svg', 'image/svg+xml'], ['favicon.ico', 'image/x-icon'],
  ['icon-512.png', 'image/png'], ['apple-touch-icon.png', 'image/png'],
] as const) {
  try {
    assets[`/${file}`] = { type, body: readFileSync(path.join(publicDir, file)) };
  } catch {
    // icon missing: the route just 404s
  }
}

export function createApp() {
  installOutboundGuard();
  const base = publicUrl();
  const mcpUrl = new URL('/mcp', base);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // behind Vercel's proxy: lets rate limits see the real client IP

  // Security headers for every response. Pages load no scripts at all.
  app.use((_req, res, next) => {
    res.setHeader('Content-Security-Policy',
      "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self' https:; frame-ancestors 'none'; base-uri 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Browsers that land on an old address (e.g. the first *.vercel.app alias) go to the canonical one.
  // Only HTML page views are redirected; OAuth and MCP requests are left alone.
  app.use((req, res, next) => {
    const wantsHtml = (req.headers.accept ?? '').includes('text/html');
    if (process.env.VERCEL && req.method === 'GET' && wantsHtml && req.hostname !== base.hostname) {
      res.redirect(301, new URL(req.originalUrl, base).href);
      return;
    }
    next();
  });

  // OAuth 2.1 authorization server: metadata, dynamic client registration, /authorize, /token.
  app.use(mcpAuthRouter({
    provider,
    issuerUrl: base,
    resourceServerUrl: mcpUrl,
    resourceName: 'Canvas Bridge',
    clientRegistrationOptions: { clientIdGeneration: false, clientSecretExpirySeconds: 0 },
  }));

  // The sign-in form posts here. Rate-limited so it cannot be used to hammer Canvas hosts.
  const connectLimit = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => { res.status(429).type('html').send(messagePage('Too many attempts', 'Too many sign-in attempts. Wait 15 minutes and try again.')); } });
  app.post('/connect', connectLimit, express.urlencoded({ extended: false, limit: '16kb', parameterLimit: 10 }),
    async (req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const result = await completeSignIn(req.body ?? {});
      if ('redirect' in result) {
        res.redirect(302, result.redirect);
        return;
      }
      const pending = result.pending ? open<{ ru: string }>('pending', result.pending) : null;
      if (!result.pending || !pending || !isAllowedRedirect(pending.ru)) {
        res.status(400).type('html').send(messagePage('Sign-in expired', result.error));
        return;
      }
      res.status(400).type('html').send(connectPage({
        pending: result.pending,
        redirectHost: new URL(pending.ru).host,
        error: result.error,
        canvasUrl: result.canvasUrl,
      }));
    });

  // The MCP endpoint. Stateless: each request builds a server for the caller's own Canvas account.
  const auth = requireBearerAuth({ verifier: provider, resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpUrl) });
  app.post('/mcp', auth, express.json({ limit: '4mb' }), async (req: Request, res: Response) => {
    const extra = req.auth?.extra as { canvasBaseUrl: string; canvasToken: string };
    const server = buildMcpServer(
      new CanvasClient({ baseUrl: extra.canvasBaseUrl, apiToken: extra.canvasToken }),
      new URL('/icon-512.png', base).href,
    );
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  });
  // Someone opened the connector URL in a browser: explain how to use it instead of showing JSON.
  // MCP clients never ask for text/html, so this does not change what Claude sees.
  app.get('/mcp', (req, res, next) => {
    const accept = req.headers.accept ?? '';
    if (!accept.includes('text/html') || accept.includes('text/event-stream')) return next();
    res.type('html').send(homePage(mcpUrl.href, true));
  });
  app.all('/mcp', (_req, res) => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  });

  app.get('/', (_req, res) => {
    res.type('html').send(homePage(mcpUrl.href));
  });
  app.get(Object.keys(assets), (req, res) => {
    const asset = assets[req.path];
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.type(asset.type).send(asset.body);
  });

  app.use((_req, res) => {
    res.status(404).type('text').send('Not found');
  });
  // Never echo internal errors (they could contain request data).
  app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (!res.headersSent) res.status(500).type('text').send('Something went wrong');
  });
  return app;
}
