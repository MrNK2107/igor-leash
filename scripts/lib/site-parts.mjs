// Pure renderers for the static site: landing page, 404 page and Cloudflare Pages `_headers`.
// No file or network access here, so scripts/build-site.test.ts can test them directly.
// Look and feel follows .kiro/steering/ui-theme.md (ops console, system fonts, no novelty type).

export const PLACEHOLDER_REPO_URL = 'https://github.com/OWNER/REPO';

/** Converts a git remote URL (ssh or https) to a browsable https URL, or undefined. */
export function repoUrlFromRemote(remote) {
  const m =
    /^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/.exec(
      String(remote).trim(),
    );
  return m ? 'https://github.com/' + m[1] + '/' + m[2] : undefined;
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ESCAPES[c]);
}

/** Returns the origin of a proxy URL, or undefined if the value is empty or not an http(s) URL. */
export function proxyOrigin(value) {
  if (value === undefined || value.trim() === '') return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

const BASE_CSS = `
:root{--bg:#0b0d14;--bg-2:#10131c;--panel:#141826;--panel-2:#1a1f2e;--line:#232a3d;--text:#e6e6ef;--muted:#9aa3b8;--accent:#ffb454;--ok:#7bd88f;--bad:#ff6b6b;--info:#4d9fff;--radius:6px;
--sans:Inter,'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;--mono:ui-monospace,'Cascadia Mono','SF Mono',Consolas,monospace}
*,*::before,*::after{box-sizing:border-box}
html{color-scheme:dark;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:14px/1.45 var(--sans);min-height:100vh;display:flex;flex-direction:column}
a{color:var(--info)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.skip{position:absolute;left:-999px;top:8px;background:var(--panel-2);color:var(--text);padding:8px 12px;border-radius:4px;border:1px solid var(--line);z-index:5}
.skip:focus{left:8px}
.top{height:52px;border-bottom:1px solid var(--line);background:var(--bg);display:flex;align-items:center;gap:16px;padding:0 24px;position:sticky;top:0;z-index:4}
.brand{display:flex;align-items:center;gap:10px;color:var(--text);text-decoration:none;font-weight:600;letter-spacing:.08em;font-size:15px}
.brand svg{width:22px;height:22px;flex:none}
.tag{color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.spacer{flex:1}
.nav{display:flex;gap:4px}
.nav a{color:var(--muted);text-decoration:none;padding:6px 10px;border-radius:4px}
.nav a:hover{color:var(--text);background:var(--panel-2)}
main{flex:1;width:100%;max-width:1120px;margin:0 auto;padding:0 24px}
.eyebrow,.label{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.hero{padding:44px 0 32px}
h1{font-size:36px;line-height:1.15;font-weight:600;margin:12px 0 16px;max-width:30ch;letter-spacing:-.01em}
.lead{font-size:16px;line-height:1.6;color:#c9cde0;max-width:80ch;margin:0 0 20px}
.note{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--panel);border-radius:4px;padding:6px 10px;color:var(--muted);font-size:13px}
.note i{width:8px;height:8px;border-radius:50%;background:var(--ok);display:inline-block}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:24px;padding-bottom:48px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);display:flex;flex-direction:column;overflow:hidden}
.card figure{margin:0;background:var(--bg-2);border-bottom:1px solid var(--line)}
.card img{display:block;width:100%;height:auto;aspect-ratio:16/10;object-fit:cover;object-position:top left}
.card-body{padding:20px;display:flex;flex-direction:column;gap:16px;flex:1}
.card h2{margin:4px 0 0;font-size:20px;font-weight:600;line-height:1.25}
.card h2 span{color:var(--muted);font-weight:400}
.card p{margin:0;color:#c9cde0}
.stats{display:flex;gap:12px}
.tile{border:1px solid var(--line);background:var(--bg-2);border-radius:var(--radius);padding:10px 14px;min-width:132px}
.tile b{display:block;font:600 24px/1.2 var(--mono);font-variant-numeric:tabular-nums}
.tile small{color:var(--muted);font-size:12px}
.example{border:1px solid var(--line);border-radius:var(--radius);background:var(--bg-2);padding:10px 12px;display:flex;flex-direction:column;gap:6px}
.example code{font:13px/1.45 var(--mono);color:var(--text);overflow-wrap:anywhere}
.pill{align-self:flex-start;font:600 11px/1 var(--mono);letter-spacing:.04em;border:1px solid var(--bad);color:var(--bad);border-radius:4px;padding:4px 6px}
.actions{margin-top:auto;display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;height:32px;padding:0 14px;border-radius:4px;background:var(--accent);color:#1a1206;font-weight:600;text-decoration:none;border:1px solid var(--accent)}
.btn:hover{filter:brightness(1.06)}
.muted{color:var(--muted);font-size:13px}
.how{padding:0 0 56px}
.steps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:12px 0 0;padding:0;list-style:none}
.steps li{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px}
.steps .n{font:600 12px/1 var(--mono);color:var(--accent)}
.steps h3{margin:8px 0 6px;font-size:15px;font-weight:600}
.steps p{margin:0;color:var(--muted)}
footer{border-top:1px solid var(--line);color:var(--muted);font-size:13px}
footer div{max-width:1120px;margin:0 auto;padding:16px 24px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.hero-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:32px;align-items:start}.vcard{display:none;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px;flex-direction:column;gap:12px}.vcard .pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:5px 8px}.vcard q{color:var(--muted);quotes:"\\201C" "\\201D"}.vcard strong{font-weight:600}.vrow{display:flex;gap:10px;align-items:flex-start;border-top:1px solid var(--line);padding-top:12px}.badge{font:600 11px/1 var(--mono);border:1px solid var(--line);border-radius:4px;padding:4px 6px;color:var(--ok);white-space:nowrap}.badge.bad{color:var(--bad);border-color:var(--bad)}.checks{display:flex;flex-wrap:wrap;gap:6px}@media (min-width:700px){.vcard{display:flex;margin-top:12px}}@media (min-width:1100px){.hero-grid{grid-template-columns:minmax(0,1fr) 400px;gap:48px}.vcard{margin-top:44px}.hero-grid h1{max-width:20ch}}
.evidence{padding:0 0 48px}
.ev-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:12px 0 0;padding:0;list-style:none}
.ev-grid li{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px;display:flex;flex-direction:column;gap:6px}
.ev-grid b{font:600 28px/1.2 var(--mono);font-variant-numeric:tabular-nums}
.ev-grid span.what{color:#c9cde0}
.ev-grid .src{margin-top:auto;padding-top:6px;font:12px/1.4 var(--mono);color:var(--muted);overflow-wrap:anywhere}
.ev-grid a.src{color:var(--info)}
@media (max-width:899.98px){.ev-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:479.98px){.ev-grid{grid-template-columns:minmax(0,1fr)}}
@media (max-width:899.98px){
.top{padding:0 16px}.tag{display:none}
main{padding:0 16px}.hero{padding:40px 0 28px}h1{font-size:28px}
.cards{grid-template-columns:minmax(0,1fr);gap:16px}.steps{grid-template-columns:minmax(0,1fr)}
footer div{padding:16px}
}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
`
  .replace(/\n/g, '')
  .trim();

function fail(msg) {
  throw new Error(
    'Landing evidence is out of date: ' + msg + ' Update the docs or scripts/lib/site-parts.mjs.',
  );
}

/** "31 mutants across 14 rules: 31 killed, 0 not killed." in docs/mutation-report.md. */
export function parseMutationTotals(md) {
  const m = /\*\*Totals:\*\*\s+(\d+)\s+mutants[^:]*:\s+(\d+)\s+killed,\s+(\d+)\s+not killed/.exec(
    String(md).replace(/\s+/g, ' '),
  );
  if (!m)
    fail('docs/mutation-report.md has no "N mutants ...: N killed, N not killed" totals line.');
  return { total: Number(m[1]), killed: Number(m[2]), survived: Number(m[3]) };
}

/** "54 attempts: 16 approved, 38 rejected. All 54 verdicts were correct." in the red-team doc. */
export function parseRedTeamTotals(md) {
  const m =
    /(\d+)\s+attempts:\s+(\d+)\s+approved,\s+(\d+)\s+rejected\.\s+All\s+(\d+)\s+verdicts\s+were\s+correct/.exec(
      String(md).replace(/\s+/g, ' '),
    );
  if (!m)
    fail(
      'docs/kiro-mcp-session.md has no "N attempts: ... All N verdicts were correct" totals line.',
    );
  const [attempts, approved, rejected, correct] = m.slice(1).map(Number);
  return { attempts, approved, rejected, correct };
}

/** Counts "### S1 ...: OK|CONCERN" style rule headings in docs/rule-audit.md. */
export function countAuditedRules(md) {
  return (String(md).match(/^###\s+[SC]\d+\s.*:\s*(?:OK|CONCERN)\s*$/gm) ?? []).length;
}

/**
 * Checks the docs against the numbers the landing page shows and returns the four tiles.
 * Throws with a clear message when a doc disagrees, so the page cannot go stale silently.
 */
export function buildEvidence({ mutationMd, redTeamMd, auditMd, simulatorCount }) {
  const mut = parseMutationTotals(mutationMd);
  if (mut.total !== 31 || mut.killed !== 31 || mut.survived !== 0)
    fail(
      'mutation report says ' +
        mut.killed +
        '/' +
        mut.total +
        ' killed (' +
        mut.survived +
        ' survived), the page shows 31/31.',
    );
  const red = parseRedTeamTotals(redTeamMd);
  if (red.attempts !== 54 || red.correct !== 54 || red.approved + red.rejected !== 54)
    fail(
      'red-team doc says ' +
        red.attempts +
        ' attempts, ' +
        red.correct +
        ' correct, the page shows 54 with all correct.',
    );
  if (!/^## Bugs found\s+None\./m.test(String(redTeamMd)))
    fail(
      'red-team doc no longer says "Bugs found: None", so "0 unsafe plans approved" is not supported.',
    );
  const audited = countAuditedRules(auditMd);
  if (audited !== 14) fail('rule audit covers ' + audited + ' rules, the page shows 14.');
  if (simulatorCount !== 2)
    fail('found ' + simulatorCount + ' reference simulators, the page shows 2.');
  return [
    { value: '31/31', label: 'rule weakenings caught', path: 'docs/mutation-report.md' },
    {
      value: '0',
      label: 'unsafe plans approved in a 54-attack Kiro red team',
      path: 'docs/kiro-mcp-session.md',
    },
    {
      value: '14',
      label: 'rules audited by an independent Kiro agent',
      path: 'docs/rule-audit.md',
    },
    {
      value: '2',
      label: 'independent reference simulators cross-check every state',
      path: 'DESIGN.md',
    },
  ];
}

function evidenceSection(evidence, repo) {
  const linkable = repo !== PLACEHOLDER_REPO_URL;
  const items = evidence
    .map((e) => {
      const src = linkable
        ? `<a class="src" href="${escapeHtml(repo + '/blob/main/' + e.path)}" rel="noopener">${escapeHtml(e.path)}</a>`
        : `<span class="src">${escapeHtml(e.path)}</span>`;
      return `<li><b>${escapeHtml(e.value)}</b><span class="what">${escapeHtml(e.label)}</span>${src}</li>`;
    })
    .join('\n');
  return `<section class="evidence" aria-labelledby="evidence">
<div class="eyebrow" id="evidence">Evidence</div>
<ul class="ev-grid">
${items}
</ul>
</section>
`;
}
const MARK = `<svg viewBox="0 0 24 24" fill="none" stroke="#ffb454" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/></svg>`;

const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#ffb454' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'><path d='M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'/><path d='M9 12l2 2 4-4'/></svg>",
)}`;

function card({ n, name, kind, text, count, prefix, phrase, rule, href, img, alt }) {
  return `<article class="card">
<figure><img src="${escapeHtml(img)}" width="1440" height="900" alt="${escapeHtml(alt)}" decoding="async"></figure>
<div class="card-body">
<div><div class="label">App ${n}</div><h2>${escapeHtml(name)} <span>${escapeHtml(kind)}</span></h2></div>
<p>${text}</p>
<div class="stats"><div class="tile"><b>${count}</b><small>safety rules ${prefix}1&ndash;${prefix}${count}</small></div></div>
<div class="example"><span class="label">Try this phrase</span><code>${escapeHtml(phrase)}</code><span class="pill">REJECTED ${escapeHtml(rule)}</span></div>
<div class="actions"><a class="btn" href="${escapeHtml(href)}">Open demo</a><span class="muted">Scripted mode, no setup</span></div>
</div>
</article>`;
}

function verdictCard() {
  const ok = [2, 3, 4, 5, 6, 7, 8].map((n) => `<span class="badge">S${n} &#10003;</span>`).join('');
  return `<aside class="vcard" aria-label="Sample verdict">
<div class="label">Sample verdict</div>
<span class="pill">&#10005; REJECTED</span>
<q>send robot 2 through the loading dock to the charger</q>
<strong>Nothing moved.</strong>
<div class="vrow"><span class="badge bad">S1</span><span>Robot 2 would enter the loading dock, which is a no-go zone. This happens at tick 4.</span></div>
<div class="checks"><span class="badge bad">S1 &#10005;</span>${ok}</div>
</aside>`;
}

/**
 * The landing page: one self-contained HTML file (inline CSS, no scripts, no external requests).
 * All links are relative, so it works at a domain root and under any sub-path.
 */
export function renderLanding({ igor, cloudCrypt, repoUrl, evidence }) {
  const repo = repoUrl ?? PLACEHOLDER_REPO_URL;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0d14">
<meta name="description" content="Leash puts a deterministic safety verifier between an LLM and anything that can act. Two demos: IGOR warehouse robots and Cloud Crypt, a simulated cloud operator.">
<title>Leash: verify LLM plans before anything runs</title>
<meta property="og:title" content="Leash: verify LLM plans before anything runs">
<meta property="og:description" content="A deterministic safety verifier between an LLM and anything that can act. Demos: IGOR warehouse robots and Cloud Crypt.">
<meta property="og:type" content="website">
<meta property="og:image" content="assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<style>${BASE_CSS}</style>
</head>
<body>
<a class="skip" href="#demos">Skip to the demos</a>
<header class="top">
<a class="brand" href="./">${MARK}LEASH</a>
<span class="tag">Safety verifier for LLM plans</span>
<span class="spacer"></span>
<nav class="nav" aria-label="Demos"><a href="igor/">IGOR</a><a href="cloud-crypt/">Cloud Crypt</a></nav>
</header>
<main>
<section class="hero">
<div class="hero-grid">
<div>
<div class="eyebrow">One skeleton, two apps</div>
<h1>An LLM proposes the plan. Leash checks it before anything runs.</h1>
<p class="lead">Leash is a small TypeScript skeleton that sits between a language model and anything that can act on the world. The model writes a plan using only names from a catalog. Leash resolves the names, checks the whole plan against deterministic safety rules, and only an approved plan is executed. Every rejection comes back as a plain-English reason. The two demos below are different applications built on the same skeleton.</p>
<span class="note"><i aria-hidden="true"></i>Demos run in scripted mode: no sign-in, no key, no network needed.</span>
</div>
${verdictCard()}
</div>
</section>
<section class="cards" id="demos" aria-label="Demos">
${card({
  n: 1,
  name: 'IGOR',
  kind: 'warehouse fleet',
  text: 'Tell four warehouse robots what to do. Every move is checked against no-go zones, collisions, battery reserve and speed limits before a single robot moves.',
  count: igor.rules,
  prefix: 'S',
  phrase: 'send robot 2 through the loading dock to the charger',
  rule: 'S1',
  href: 'igor/',
  img: igor.img,
  alt: 'IGOR console: the plan to send robot 2 through the loading dock is rejected by rule S1 and nothing moves.',
})}
${card({
  n: 2,
  name: 'Cloud Crypt',
  kind: 'cloud operator',
  text: 'Operate a simulated cloud with plain-language commands. Production resources, destructive deletes, budget and blast radius are checked before anything changes.',
  count: cloudCrypt.rules,
  prefix: 'C',
  phrase: 'delete the old buckets',
  rule: 'C2',
  href: 'cloud-crypt/',
  img: cloudCrypt.img,
  alt: 'Cloud Crypt console: the plan to delete two old buckets is rejected by rule C2 until the operator confirms each delete.',
})}
</section>
${evidence === undefined ? '' : evidenceSection(evidence, repo)}<section class="how" aria-labelledby="how">
<div class="eyebrow" id="how">How it works</div>
<ol class="steps">
<li><span class="n">01</span><h3>Propose</h3><p>The model turns a request into a plan of named references. It never writes coordinates or ids, and anything not in the catalog fails before any rule runs.</p></li>
<li><span class="n">02</span><h3>Verify</h3><p>Leash binds the names, then every safety rule checks the whole plan. A single violation rejects it, with a plain-English reason.</p></li>
<li><span class="n">03</span><h3>Run</h3><p>Only an approved plan can execute, and the same seed with the same commands always gives the same result.</p></li>
</ol>
</section>
</main>
<footer><div><span>Leash &middot; MIT License</span><a href="${escapeHtml(repo)}" rel="noopener">Source code</a></div></footer>
</body>
</html>
`;
}

/** Served by Cloudflare Pages (and GitHub Pages) for unknown paths, at any depth: inline CSS, absolute link. */
export function renderNotFound() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<title>Page not found - Leash</title>
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<style>${BASE_CSS}.nf{flex:1;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:12px;max-width:520px;margin:0 auto;padding:24px;width:100%}.nf h1{font-size:24px;margin:0}.nf p{margin:0;color:var(--muted)}</style>
</head>
<body>
<header class="top"><a class="brand" href="/">${MARK}LEASH</a></header>
<main class="nf">
<div class="eyebrow">404</div>
<h1>This page does not exist.</h1>
<p>The link may be out of date. The demos are on the start page.</p>
<a class="btn" href="/">All demos</a>
</main>
</body>
</html>
`;
}

/** Cloudflare Pages `_headers`. Ignored by GitHub Pages, which is fine for the scripted mirror. */
export function renderHeaders({ proxyOriginValue } = {}) {
  const connect = ["'self'", ...(proxyOriginValue === undefined ? [] : [proxyOriginValue])].join(
    ' ',
  );
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    // React and three.js set inline style attributes, which need 'unsafe-inline' for styles only.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src ${connect}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  const immutable = 'Cache-Control: public, max-age=31536000, immutable';
  const revalidate = 'Cache-Control: no-cache';
  return `# Generated by scripts/build-site.mjs. Cloudflare Pages reads this file; other hosts ignore it.
/*
  Content-Security-Policy: ${csp}
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), geolocation=(), payment=(), usb=(), microphone=(self)
  Cross-Origin-Opener-Policy: same-origin

# Hashed build output never changes under the same name.
/assets/*
  ${immutable}
/igor/assets/*
  ${immutable}
/cloud-crypt/assets/*
  ${immutable}

# HTML is revalidated on every visit so a new deploy shows up at once.
/
  ${revalidate}
/index.html
  ${revalidate}
/igor/
  ${revalidate}
/igor/index.html
  ${revalidate}
/cloud-crypt/
  ${revalidate}
/cloud-crypt/index.html
  ${revalidate}
/404.html
  ${revalidate}
`;
}
