/** Server-rendered HTML. Every dynamic value goes through esc(); pages load no scripts. */

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const APP_NAME = 'Canvas Bridge';

const styles = `
  :root { color-scheme: light dark; --bg:#f6f7fb; --card:#fff; --ink:#151a33; --muted:#5b6280; --line:#dfe3f0;
          --brand:#3346B5; --brand-ink:#fff; --warn-bg:#fff4e0; --warn-ink:#7a4b00; --err-bg:#fde8e8; --err-ink:#9b1c1c; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#0f1226; --card:#171b36; --ink:#eef0fb; --muted:#a3a9c7; --line:#2a3058;
            --brand:#6f80ff; --brand-ink:#0f1226; --warn-bg:#3a2c0f; --warn-ink:#f6d28b; --err-bg:#3d1717; --err-ink:#ffb4b4; } }
  * { box-sizing: border-box; }
  body { margin:0; font:16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background:var(--bg); color:var(--ink); }
  main { max-width: 460px; margin: 48px auto; padding: 0 20px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:28px; }
  header { display:flex; align-items:center; gap:12px; margin-bottom:20px; }
  header { margin-bottom:8px; } header img { width:44px; height:44px; }
  .indie { font-size:12px; margin:0 0 18px; }
  h1 { font-size:20px; margin:0; } h2 { font-size:16px; margin:24px 0 8px; }
  p, li { color:var(--muted); } .sub { margin:2px 0 0; font-size:14px; }
  label { display:block; font-weight:600; margin:18px 0 6px; font-size:14px; }
  input { width:100%; padding:11px 12px; border:1px solid var(--line); border-radius:10px; background:var(--bg); color:var(--ink); font:inherit; }
  input:focus { outline:2px solid var(--brand); outline-offset:1px; }
  .hint { font-size:13px; margin:6px 0 0; }
  button { margin-top:22px; width:100%; padding:12px; border:0; border-radius:10px; background:var(--brand); color:var(--brand-ink); font:600 16px/1 inherit; cursor:pointer; }
  .note { font-size:13px; background:var(--warn-bg); color:var(--warn-ink); padding:10px 12px; border-radius:10px; margin-top:18px; }
  .error { background:var(--err-bg); color:var(--err-ink); padding:10px 12px; border-radius:10px; font-size:14px; }
  details { margin-top:14px; font-size:14px; } summary { cursor:pointer; color:var(--brand); }
  ol { padding-left:20px; margin:8px 0 0; } code { font-size:14px; background:var(--bg); border:1px solid var(--line); padding:2px 6px; border-radius:6px; word-break:break-all; }
  .url { display:block; padding:12px; margin:8px 0; font-size:15px; }
  footer { text-align:center; font-size:12px; color:var(--muted); margin:20px 0 40px; }
  footer a { color:inherit; }
`;

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/icon-512.png" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${styles}</style></head><body><main>${body}
<footer>${esc(APP_NAME)} is an independent open-source project. It is not affiliated with Instructure or Anthropic.</footer>
</main></body></html>`;
}

const brandHeader = (subtitle: string) =>
  `<header><img src="/icon-512.png" alt=""><div><h1>${esc(APP_NAME)}</h1><p class="sub">${esc(subtitle)}</p></div></header>
<p class="indie">Independent open-source connector. Not made by or affiliated with Instructure (Canvas) or Anthropic.</p>`;

export function connectPage(opts: {
  pending: string; clientName?: string; redirectHost: string; error?: string; canvasUrl?: string;
}): string {
  const who = opts.clientName ? `${opts.clientName} (${opts.redirectHost})` : opts.redirectHost;
  return layout(`Connect Canvas · ${APP_NAME}`, `<div class="card">
${brandHeader('Connect your Canvas account to Claude')}
${opts.error ? `<p class="error" role="alert">${esc(opts.error)}</p>` : ''}
<p>You are connecting Canvas to <strong>${esc(who)}</strong>.</p>
<p class="note"><strong>Only continue if you clicked Connect in Claude yourself just now.</strong>
If someone sent you this link, close this page: they could get access to your Canvas account.</p>
<form method="post" action="/connect" autocomplete="off">
  <input type="hidden" name="pending" value="${esc(opts.pending)}">
  <label for="canvas_url">Your Canvas web address</label>
  <input id="canvas_url" name="canvas_url" type="text" inputmode="url" required maxlength="255"
         placeholder="canvas.yourschool.edu" value="${esc(opts.canvasUrl ?? '')}" spellcheck="false" autocapitalize="off">
  <p class="hint">Copy it from your browser's address bar when you are logged in to Canvas.</p>
  <label for="canvas_token">Canvas access token</label>
  <input id="canvas_token" name="canvas_token" type="password" required maxlength="512" spellcheck="false" autocapitalize="off">
  <details><summary>How do I get a token?</summary><ol>
    <li>In Canvas, click your profile picture, then <strong>Settings</strong>.</li>
    <li>Scroll to <strong>Approved Integrations</strong> and click <strong>+ New Access Token</strong>.</li>
    <li>Name it "Claude", optionally set an expiry date, and click <strong>Generate Token</strong>.</li>
    <li>Copy the token and paste it here.</li></ol></details>
  <button type="submit">Connect</button>
</form>
<p class="note">Your token is encrypted and kept only inside your Claude connection. This server has no database and does not store it.
To disconnect, delete the token in Canvas under Settings → Approved Integrations.</p>
</div>`);
}

export function messagePage(title: string, message: string): string {
  return layout(`${title} · ${APP_NAME}`, `<div class="card">${brandHeader(title)}<p class="error">${esc(message)}</p></div>`);
}

export function homePage(mcpUrl: string, openedConnectorUrl = false): string {
  return layout(`${APP_NAME} · Canvas LMS connector for Claude`, `<div class="card">
${brandHeader('Canvas LMS connector for Claude')}
${openedConnectorUrl ? `<p class="note">This is the connector URL. It doesn't open in a browser: paste it into Claude as shown below.</p>` : ''}
<p>Ask Claude about your courses, deadlines, rubrics, grades and feedback, straight from your school's Canvas.</p>
<h2>Add it to Claude</h2>
<ol>
  <li>In Claude, open <strong>Settings → Connectors</strong> and click <strong>Add custom connector</strong>.</li>
  <li>Name it <strong>Canvas</strong> and paste this URL:<code class="url">${esc(mcpUrl)}</code></li>
  <li>Click <strong>Connect</strong>, then enter your Canvas web address and an access token.</li>
</ol>
<h2>Good to know</h2>
<ul>
  <li>Nothing is stored on this server. Your token lives encrypted in your Claude connection.</li>
  <li>It can submit work and post to discussions for you. Those tools are marked as write actions; set them to "Needs approval" in the connector's settings in Claude.</li>
  <li>Disconnect any time by deleting the token in Canvas under Settings → Approved Integrations.</li>
</ul>
</div>`);
}
