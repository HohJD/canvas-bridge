/** Server-rendered HTML. Every dynamic value goes through esc(); pages load no scripts. */

const esc = (value: unknown) =>
  String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const APP_NAME = 'Canvas Bridge';
const REPO_URL = 'https://github.com/HohJD/canvas-bridge';

const styles = `
  :root { color-scheme: light dark;
    --bg:#faf7f5; --surface:#ffffff; --sunken:#f4efec; --ink:#1d1a18; --muted:#6c6460; --faint:#9a918c; --line:#ebe4e0;
    --accent:#d64027; --accent-hover:#bd3520; --accent-ink:#ffffff; --accent-soft:#fdece8; --accent-line:#f6c9bf;
    --warn:#8a4b0f; --warn-soft:#fdf3e2; --warn-line:#f2dcb3; --ok:#2f6f4f;
    --shadow: 0 1px 2px rgba(40,20,10,.04), 0 8px 28px rgba(40,20,10,.07); }
  @media (prefers-color-scheme: dark) { :root {
    --bg:#131110; --surface:#1c1918; --sunken:#252120; --ink:#f4efec; --muted:#ada4a0; --faint:#7f7672; --line:#2f2a28;
    --accent:#f0603f; --accent-hover:#ff7556; --accent-ink:#1a0d09; --accent-soft:#33201b; --accent-line:#5a2e24;
    --warn:#f3c98b; --warn-soft:#2e2414; --warn-line:#4a3a1d; --ok:#7fcfa4; --shadow:none; } }
  * { box-sizing:border-box; }
  html { -webkit-text-size-adjust:100%; }
  body { margin:0; background:var(--bg); color:var(--ink);
    font:16px/1.55 ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
    background-image: radial-gradient(1100px 420px at 50% -120px, var(--accent-soft), transparent 70%); background-repeat:no-repeat; }
  main { max-width:560px; margin:0 auto; padding:56px 20px 32px; }
  main.narrow { max-width:460px; }
  a { color:var(--accent); text-decoration-thickness:1px; text-underline-offset:2px; }
  strong { font-weight:600; color:var(--ink); }

  .brand { display:flex; align-items:center; gap:14px; }
  .brand img { width:52px; height:52px; flex:none; }
  .brand h1 { font-size:22px; line-height:1.2; margin:0; letter-spacing:-.01em; }
  .brand p { margin:2px 0 0; color:var(--muted); font-size:15px; }
  .hero { text-align:center; margin-bottom:28px; }
  .hero img { width:76px; height:76px; }
  .hero h1 { font-size:34px; line-height:1.1; margin:16px 0 8px; letter-spacing:-.02em; }
  .hero .lead { font-size:18px; color:var(--muted); margin:0 auto; max-width:30em; }
  .pills { display:flex; justify-content:center; flex-wrap:wrap; gap:8px; margin-top:16px; }
  .pill { font-size:13px; color:var(--muted); background:var(--surface); border:1px solid var(--line); border-radius:999px; padding:4px 12px; }

  .card { background:var(--surface); border:1px solid var(--line); border-radius:20px; padding:28px; box-shadow:var(--shadow); }
  .card + .card { margin-top:16px; }
  .card h2 { font-size:17px; margin:0 0 18px; letter-spacing:-.005em; }
  .muted { color:var(--muted); }
  .small { font-size:14px; }

  .steps { list-style:none; padding:0; margin:0; counter-reset:step; }
  .steps > li { position:relative; padding:0 0 22px 48px; counter-increment:step; }
  .steps > li:last-child { padding-bottom:0; }
  .steps > li::before { content:counter(step); position:absolute; left:0; top:-2px; width:30px; height:30px; border-radius:50%;
    background:var(--accent-soft); color:var(--accent); border:1px solid var(--accent-line); font-weight:700; font-size:14px;
    display:grid; place-items:center; }
  .steps > li:not(:last-child)::after { content:""; position:absolute; left:15px; top:32px; bottom:6px; width:1px; background:var(--line); }
  .steps h3 { font-size:16px; margin:0 0 4px; line-height:1.4; }
  .steps p { margin:0; color:var(--muted); font-size:15px; }
  .path { display:inline-flex; flex-wrap:wrap; align-items:center; gap:4px; margin-top:8px; }
  .path span { font-size:13px; font-weight:600; background:var(--sunken); border:1px solid var(--line); border-radius:7px; padding:3px 9px; }
  .path i { font-style:normal; color:var(--faint); font-size:13px; }

  .copy { display:block; margin-top:10px; padding:12px 14px; border-radius:12px; background:var(--sunken); border:1px dashed var(--accent-line);
    font:600 15px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace; word-break:break-all; user-select:all; -webkit-user-select:all; cursor:text; }
  .copy-hint { font-size:13px; color:var(--faint); margin-top:6px; }

  .asks { display:flex; flex-wrap:wrap; gap:8px; }
  .asks span { font-size:14px; background:var(--sunken); border:1px solid var(--line); border-radius:12px; padding:8px 12px; }

  .features { display:grid; gap:16px; }
  .feature { display:flex; gap:12px; align-items:flex-start; }
  .feature svg { flex:none; width:22px; height:22px; color:var(--accent); margin-top:1px; }
  .feature h3 { margin:0; font-size:15px; } .feature p { margin:2px 0 0; color:var(--muted); font-size:14px; }

  .banner { display:flex; gap:10px; align-items:flex-start; font-size:14px; border-radius:12px; padding:11px 14px; margin:0 0 20px; }
  .banner svg { flex:none; width:18px; height:18px; margin-top:2px; }
  .banner.warn { background:var(--warn-soft); border:1px solid var(--warn-line); color:var(--warn); }
  .banner.warn strong { color:inherit; }
  .banner.error { background:var(--accent-soft); border:1px solid var(--accent-line); color:var(--accent); font-weight:500; }

  form { margin:0; }
  .field { margin-top:22px; }
  .field label { display:flex; align-items:baseline; gap:8px; font-weight:600; font-size:15px; margin-bottom:8px; }
  .field label b { width:22px; height:22px; border-radius:50%; background:var(--accent-soft); color:var(--accent); font-size:12px;
    display:inline-grid; place-items:center; flex:none; transform:translateY(-1px); }
  input[type=text], input[type=password] { width:100%; padding:13px 14px; border-radius:12px; border:1px solid var(--line); background:var(--bg);
    color:var(--ink); font:inherit; transition:border-color .15s, box-shadow .15s; }
  input::placeholder { color:var(--faint); }
  input:focus { outline:none; border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-soft); }
  .help { font-size:14px; color:var(--muted); margin:8px 0 0; }
  .howto { margin:0 0 10px; padding:12px 14px; border-radius:12px; background:var(--sunken); font-size:14px; color:var(--muted); }
  .howto ol { margin:6px 0 0; padding-left:20px; } .howto li { margin:2px 0; }
  button { margin-top:26px; width:100%; padding:14px; border:0; border-radius:12px; background:var(--accent); color:var(--accent-ink);
    font:600 16px/1 inherit; cursor:pointer; transition:background .15s, transform .05s; }
  button:hover { background:var(--accent-hover); } button:active { transform:translateY(1px); }
  .assure { display:flex; gap:10px; align-items:flex-start; margin-top:18px; font-size:13px; color:var(--muted); }
  .assure svg { flex:none; width:16px; height:16px; margin-top:2px; color:var(--ok); }

  footer { text-align:center; font-size:12px; color:var(--faint); margin:28px auto 0; max-width:34em; line-height:1.6; }
  footer a { color:inherit; }
  @media (max-width:520px) { main { padding-top:32px; } .card { padding:22px; border-radius:18px; } .hero h1 { font-size:28px; } }
`;

const icon = {
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6z"/><path d="M9 12l2 2 4-4"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v9"/><path d="M6.4 7.4a8 8 0 1 0 11.2 0"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l9.5 17h-19z"/><path d="M12 10v4"/><path d="M12 17.5v.01"/></svg>',
};

function layout(title: string, body: string, narrow = false): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="Connect your Canvas LMS courses to Claude. Free, open source, nothing stored.">
<title>${esc(title)}</title>
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${styles}</style></head><body><main${narrow ? ' class="narrow"' : ''}>${body}
<footer>${esc(APP_NAME)} is an independent, open-source project. It is not made by or affiliated with Instructure (Canvas) or Anthropic (Claude).
<br><a href="${REPO_URL}">Source code on GitHub</a></footer>
</main></body></html>`;
}

const brand = (subtitle: string) =>
  `<div class="brand"><img src="/icon-512.png" alt=""><div><h1>${esc(APP_NAME)}</h1><p>${esc(subtitle)}</p></div></div>
<p class="small muted" style="margin:12px 0 22px">Independent open-source connector for Canvas LMS. Not made by or affiliated with Instructure (Canvas) or Anthropic.</p>`;

export function connectPage(opts: {
  pending: string; clientName?: string; redirectHost: string; error?: string; canvasUrl?: string;
}): string {
  const isClaude = /(^|\.)claude\.(ai|com)$/i.test(opts.redirectHost.split(':')[0]);
  const app = opts.clientName || (isClaude ? 'Claude' : opts.redirectHost);
  return layout(`Connect Canvas · ${APP_NAME}`, `<div class="card">
${brand(`Connect Canvas to ${app}`)}
${opts.error ? `<div class="banner error" role="alert">${icon.alert}<span>${esc(opts.error)}</span></div>` : ''}
<div class="banner warn">${icon.alert}<span><strong>Only continue if you just clicked Connect in Claude yourself.</strong>
If someone sent you this link, close this page.</span></div>
<p class="small muted" style="margin:0">Sending you back to <strong>${esc(app)}</strong> at ${esc(opts.redirectHost)} when you're done.</p>
<form method="post" action="/connect" autocomplete="off">
  <input type="hidden" name="pending" value="${esc(opts.pending)}">
  <div class="field">
    <label for="canvas_url"><b>1</b> Your Canvas address</label>
    <input id="canvas_url" name="canvas_url" type="text" inputmode="url" required maxlength="255"
           placeholder="canvas.yourschool.edu" value="${esc(opts.canvasUrl ?? '')}" spellcheck="false" autocapitalize="off" autocorrect="off">
    <p class="help">The address in your browser bar when you're logged in to Canvas.</p>
  </div>
  <div class="field">
    <label for="canvas_token"><b>2</b> A Canvas access token</label>
    <div class="howto">Get one in Canvas (takes 30 seconds):
      <ol>
        <li>Go to <strong>Account</strong> → <strong>Settings</strong></li>
        <li>Under <strong>Approved Integrations</strong>, click <strong>+ New Access Token</strong></li>
        <li>Name it <strong>Claude</strong>, click <strong>Generate Token</strong>, then copy it</li>
      </ol>
    </div>
    <input id="canvas_token" name="canvas_token" type="password" required maxlength="512" placeholder="Paste your token here"
           spellcheck="false" autocapitalize="off" autocorrect="off">
  </div>
  <button type="submit">Connect to ${esc(app)}</button>
</form>
<div class="assure">${icon.lock}<span>Your token is encrypted and never stored on this server.
To disconnect later, delete the token in Canvas under Approved Integrations.</span></div>
</div>`, true);
}

export function messagePage(title: string, message: string): string {
  return layout(`${title} · ${APP_NAME}`, `<div class="card">${brand(title)}
<div class="banner error" role="alert">${icon.alert}<span>${esc(message)}</span></div>
<p class="small muted" style="margin:0">Go back to Claude and click <strong>Connect</strong> on the Canvas connector to start again.</p></div>`, true);
}

export function homePage(mcpUrl: string, openedConnectorUrl = false): string {
  return layout(`${APP_NAME}: your Canvas courses in Claude`, `
<div class="hero">
  <img src="/icon-512.png" alt="">
  <h1>${esc(APP_NAME)}</h1>
  <p class="lead">A Claude connector for Canvas LMS. Ask about your courses, deadlines, rubrics, grades and feedback.</p>
  <div class="pills"><span class="pill">Free</span><span class="pill">Open source</span><span class="pill">Nothing stored</span></div>
</div>
${openedConnectorUrl ? `<div class="banner warn">${icon.alert}<span><strong>This link is for Claude, not your browser.</strong> Follow the steps below to add it.</span></div>` : ''}
<div class="card">
  <h2>Set it up in 2 minutes</h2>
  <ol class="steps">
    <li>
      <h3>Copy the connector URL</h3>
      <code class="copy">${esc(mcpUrl)}</code>
      <p class="copy-hint">Click it to select, then copy (⌘C / Ctrl+C).</p>
    </li>
    <li>
      <h3>Add it in Claude</h3>
      <p>Open Claude and go to:</p>
      <div class="path"><span>Settings</span><i>→</i><span>Connectors</span><i>→</i><span>Add custom connector</span></div>
      <p style="margin-top:8px">Name it <strong>Canvas</strong>, paste the URL, and click <strong>Add</strong>.</p>
    </li>
    <li>
      <h3>Sign in with Canvas</h3>
      <p>Click <strong>Connect</strong>. A page opens where you enter your Canvas address and a Canvas access token. It shows you how to get one.</p>
    </li>
  </ol>
</div>
<div class="card">
  <h2>Then just ask</h2>
  <div class="asks"><span>What's due this week?</span><span>Show me the rubric for my essay</span><span>What feedback did I get last time?</span><span>Any new announcements?</span></div>
</div>
<div class="card">
  <h2>Private by design</h2>
  <div class="features">
    <div class="feature">${icon.lock}<div><h3>Nothing stored</h3><p>No database. Your token is encrypted inside your own Claude connection.</p></div></div>
    <div class="feature">${icon.shield}<div><h3>You approve changes</h3><p>Submitting work and posting are marked as actions. In Claude's connector settings, set them to <strong>Needs approval</strong>.</p></div></div>
    <div class="feature">${icon.power}<div><h3>Disconnect any time</h3><p>Delete the token in Canvas under <strong>Approved Integrations</strong>. It stops working instantly.</p></div></div>
  </div>
</div>`);
}
