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
.brand{display:flex;align-items:center;gap:10px;white-space:nowrap;color:var(--text);text-decoration:none;font-weight:600;letter-spacing:.08em;font-size:15px}
.brand svg{width:22px;height:22px;flex:none}
.tag{color:var(--muted);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.spacer{flex:1}
.nav{display:flex;gap:4px}
.nav a{color:var(--muted);text-decoration:none;padding:6px 10px;border-radius:4px}
.nav a:hover{color:var(--text);background:var(--panel-2)}
main{flex:1;width:100%;max-width:1120px;margin:0 auto;padding:0 24px}
.eyebrow,.label{font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.hero{padding:44px 0 28px}
h1{font-size:40px;line-height:1.12;font-weight:600;margin:12px 0 16px;max-width:22ch;letter-spacing:-.01em}
.lead{font-size:16px;line-height:1.6;color:#c9cde0;max-width:72ch;margin:0 0 20px}
.note{display:inline-flex;align-items:center;gap:8px;border:1px solid var(--line);background:var(--panel);border-radius:4px;padding:6px 10px;color:var(--muted);font-size:13px}
.note i{width:8px;height:8px;border-radius:50%;background:var(--ok);display:inline-block}
.cta{display:flex;flex-wrap:wrap;gap:12px;margin:0 0 20px}
.btn{display:inline-flex;align-items:center;height:36px;padding:0 16px;border-radius:4px;background:var(--accent);color:#1a1206;font-weight:600;text-decoration:none;border:1px solid var(--accent)}
.btn:hover{filter:brightness(1.06)}
.btn.sec{background:var(--panel-2);color:var(--text);border-color:var(--line)}
.btn.sec:hover{filter:none;border-color:var(--muted)}
.muted{color:var(--muted);font-size:13px}
.hero-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:32px;align-items:start}
.vcard{display:none;background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px;flex-direction:column;gap:12px}
.vcard .pill{display:inline-flex;align-items:center;gap:6px;font-size:12px;padding:5px 8px}
.vcard q{color:var(--muted);quotes:"\\201C" "\\201D"}
.vcard strong{font-weight:600}
.pill{align-self:flex-start;font:600 11px/1 var(--mono);letter-spacing:.04em;border:1px solid var(--bad);color:var(--bad);border-radius:4px;padding:4px 6px}
.vrow{display:flex;gap:10px;align-items:flex-start;border-top:1px solid var(--line);padding-top:12px}
.badge{font:600 11px/1 var(--mono);border:1px solid var(--line);border-radius:4px;padding:4px 6px;color:var(--ok);white-space:nowrap}
.badge.bad{color:var(--bad);border-color:var(--bad)}
.badge.dim{color:var(--muted)}
.checks{display:flex;flex-wrap:wrap;gap:6px}
.ticks{display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:12px}
.ticks div{display:flex;justify-content:space-between;gap:12px;font-size:13px}
.ticks span:last-child{font:12px/1.4 var(--mono);color:var(--muted)}
@media (min-width:700px){.vcard{display:flex;margin-top:12px}}
@media (min-width:1100px){.hero-grid{grid-template-columns:minmax(0,1fr) 400px;gap:48px}.vcard{margin-top:40px}}
.shot{margin:0 0 48px;border:1px solid var(--line);border-radius:var(--radius);overflow:hidden;background:var(--bg-2)}
.shot img{display:block;width:100%;height:auto;aspect-ratio:16/9}
.shot figcaption{padding:10px 14px;color:var(--muted);font-size:13px;border-top:1px solid var(--line)}
.sec-h{font-size:22px;line-height:1.25;font-weight:600;margin:8px 0 8px}
.sec-lead{color:#c9cde0;max-width:80ch;margin:0 0 16px}
.creature{padding:0 0 48px}
.diagram{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:12px;margin:0 0 16px}
.diagram svg{display:block;width:100%;height:auto}
.dg .box{fill:var(--bg-2);stroke:var(--line);stroke-width:1}
.dg .core{stroke:var(--accent)}
.dg .k{fill:var(--muted);font:600 11px var(--sans);letter-spacing:.08em}
.dg .core-k{fill:var(--accent)}
.dg .t{fill:var(--text);font:500 14px var(--sans)}
.dg .s{fill:var(--muted);font:12px var(--sans)}
.dg .m{fill:var(--muted);font:11px var(--mono)}
.dg .wire{stroke:#5b6780;stroke-width:1.5;fill:none}
.dg .stitch{stroke:var(--accent);stroke-opacity:.6;stroke-width:1.5;stroke-dasharray:2 4;fill:none}
.dg .ah{fill:#5b6780}
@media (max-width:699.98px){.diagram{display:none}}
.organs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;list-style:none;margin:0;padding:0}
.organs li{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:14px 16px;display:grid;grid-template-columns:104px minmax(0,1fr);gap:4px 12px;align-content:start}
.organs .o{font:600 11px/1.7 var(--sans);letter-spacing:.08em;text-transform:uppercase;color:var(--accent)}
.organs .w{grid-column:2;color:var(--muted);font-size:13px}
.how{padding:0 0 56px}
.steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:12px 0 0;padding:0;list-style:none}
.steps li{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px}
.steps .n{font:600 12px/1 var(--mono);color:var(--accent)}
.steps h3{margin:8px 0 6px;font-size:15px;font-weight:600}
.steps p{margin:0;color:var(--muted)}
footer{border-top:1px solid var(--line);color:var(--muted);font-size:13px}
footer div{max-width:1120px;margin:0 auto;padding:16px 24px;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
.evidence{padding:0 0 48px}
.ev-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin:12px 0 0;padding:0;list-style:none}
.ev-grid li{background:var(--panel);border:1px solid var(--line);border-radius:var(--radius);padding:16px;display:flex;flex-direction:column;gap:6px}
.ev-grid b{font:600 28px/1.2 var(--mono);font-variant-numeric:tabular-nums}
.ev-grid span.what{color:#c9cde0}
.ev-grid .src{margin-top:auto;padding-top:6px;font:12px/1.4 var(--mono);color:var(--muted);overflow-wrap:anywhere}
.ev-grid a.src{color:var(--info)}
@media (max-width:899.98px){.ev-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.organs{grid-template-columns:minmax(0,1fr)}.steps{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:479.98px){.top{gap:8px}.nav a{padding:6px 6px}.ev-grid{grid-template-columns:minmax(0,1fr)}.organs li{grid-template-columns:minmax(0,1fr)}.organs .w{grid-column:1}.steps{grid-template-columns:minmax(0,1fr)}.cta .btn{flex:1 1 100%;justify-content:center}}
@media (max-width:899.98px){
.top{padding:0 16px}.tag{display:none}
main{padding:0 16px}.hero{padding:36px 0 24px}h1{font-size:30px}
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

/** "21 mutants across 9 rules: 21 killed (by both suites), 0 not killed." in docs/mutation-report.md. */
export function parseMutationTotals(md) {
  const m =
    /\*\*Totals:\*\*\s+(\d+)\s+mutants[^:]*:\s+(\d+)\s+killed(?: by both suites)?,\s+(\d+)\s+not killed/.exec(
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

/** Counts "### S1 ...: OK|CONCERN" style IGOR rule headings in docs/rule-audit.md (the retired C rules are history). */
export function countAuditedRules(md) {
  return (String(md).match(/^###\s+S\d+\s.*:\s*(?:OK|CONCERN)\s*$/gm) ?? []).length;
}

/**
 * Checks the docs against the numbers the landing page shows and returns the four tiles.
 * Throws with a clear message when a doc disagrees, so the page cannot go stale silently.
 */
export function buildEvidence({ mutationMd, redTeamMd, auditMd, simulatorCount }) {
  const mut = parseMutationTotals(mutationMd);
  if (mut.total !== 21 || mut.killed !== 21 || mut.survived !== 0)
    fail(
      'mutation report says ' +
        mut.killed +
        '/' +
        mut.total +
        ' killed (' +
        mut.survived +
        ' survived), the page shows 21/21.',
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
  if (audited !== 8) fail('rule audit covers ' + audited + ' rules, the page shows 8.');
  if (simulatorCount !== 1)
    fail('found ' + simulatorCount + ' reference simulators, the page shows 1.');
  return [
    { value: '21/21', label: 'rule weakenings caught', path: 'docs/mutation-report.md' },
    {
      value: '0',
      label: 'unsafe plans approved in a 54-attack Kiro red team',
      path: 'docs/kiro-mcp-session.md',
    },
    {
      value: '8',
      label: 'rules audited by an independent Kiro agent',
      path: 'docs/rule-audit.md',
    },
    {
      value: '1',
      label: 'independent reference simulator cross-checks every state',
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

const MCAP_PATH = 'igor/replay/fulfilment-night-pick.mcap';

/** Normalises a public site URL (https only, no query or hash) or returns undefined. */
export function siteBase(value) {
  if (value === undefined || String(value).trim() === '') return undefined;
  try {
    const url = new URL(String(value).trim());
    if (url.protocol !== 'https:') return undefined;
    return (url.origin + url.pathname).replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

/**
 * Foxglove needs the absolute URL of the recording. With a known public site URL the button opens
 * Foxglove directly; without one (local builds) it opens the recording page, whose timeline has the
 * same button built from the page's own address.
 */
export function foxgloveHref(siteUrl) {
  const base = siteBase(siteUrl);
  if (base === undefined) return { href: 'igor/?mode=recording', direct: false };
  return {
    href:
      'https://app.foxglove.dev/?ds=remote-file&ds.url=' +
      encodeURIComponent(base + '/' + MCAP_PATH),
    direct: true,
  };
}

/** The organs of the creature: name, technology, where a judge meets it. Shared by the diagram and the list. */
export const ORGANS = [
  {
    organ: 'Voice',
    tech: 'Web Speech API push-to-talk.',
    seen: 'Hold the mic in the demo top bar (turn voice on in SCOPE; Chrome or Edge).',
  },
  {
    organ: 'Brain',
    tech: 'An LLM: scripted offline, live through the spend-capped Cloudflare proxy.',
    seen: 'Example chips in the demo; it may name catalog items only, never coordinates.',
  },
  {
    organ: 'Conscience',
    tech: 'Leash rules S1-S9 in TypeScript, an independent Python gate and a Z3 proof of swept motion.',
    seen: 'The three-tick verdict card; the recording shows Z3 proving 468 segments.',
  },
  {
    organ: 'Spine',
    tech: 'One seeded world file becomes the browser scene, the rules, the Gazebo SDF and the Nav2 safety fields.',
    seen: 'The same warehouse in the demo, the recording and Gazebo, with one world hash.',
  },
  {
    organ: 'Body',
    tech: 'One URDF AMR, loaded by Gazebo and by the browser from the same file.',
    seen: 'Zoom into any robot: lidar puck, lift deck, tower light.',
  },
  {
    organ: 'Senses',
    tech: 'Gazebo lidar into nav2_collision_monitor, bumper, battery fed into rule S7.',
    seen: 'Safety fields around every robot; amber then red tower light in the recording.',
  },
  {
    organ: 'Reflexes',
    tech: 'Runtime monitor, e-stop and dead-man heartbeat; manual teleop is leashed too.',
    seen: 'Violation and e-stop markers on the recording timeline.',
  },
  {
    organ: 'Memory',
    tech: 'rosbag2 MCAP flight recorder, replayed in Foxglove and in the browser.',
    seen: 'Watch the Gazebo recording, or open the same file in Foxglove.',
  },
  {
    organ: 'Nerves',
    tech: 'HMAC-signed plans, an allowlisted rosbridge, lifecycle-managed collision monitors.',
    seen: 'A forged plan is refused with gate.signature in the recorded run.',
  },
  {
    organ: 'Outside agents',
    tech: 'Kiro proposes over MCP. It can verify and replay a plan, never execute one.',
    seen: '54 Kiro attacks through the MCP server, 0 unsafe plans approved.',
  },
];

function box(x, y, w, key, title, sub, core = false) {
  return `<rect class="box${core ? ' core' : ''}" x="${x}" y="${y}" width="${w}" height="72" rx="6"/><text class="k${core ? ' core-k' : ''}" x="${x + 14}" y="${y + 22}">${key}</text><text class="t" x="${x + 14}" y="${y + 44}">${title}</text><text class="s" x="${x + 14}" y="${y + 62}">${sub}</text>`;
}

/** The organ diagram: inline SVG, no external assets. Data flows left to right; stitches come from the world file. */
function organDiagram() {
  const r1 = 120;
  const r2 = 240;
  const cols = [16, 224, 432, 640, 848];
  const w = 176;
  const stitch = (x, label) =>
    `<path class="stitch" d="M${x} 72 V${r1}"/><text class="m" x="${x + 8}" y="101">${label}</text>`;
  const wire = (d) => `<path class="wire" d="${d}" marker-end="url(#ah)"/>`;
  return `<figure class="diagram" aria-labelledby="creature">
<svg class="dg" viewBox="0 0 1040 328" role="img" aria-label="Organ diagram. A spoken command (Voice) goes to the LLM (Brain), then to Leash, the Python gate and Z3 (Conscience), then as a signed plan over rosbridge (Nerves) to the URDF robots (Body). Lidar, bumper and battery (Senses) feed the runtime monitor and e-stop (Reflexes), which can stop the Body. The MCAP recorder (Memory) records what the Nerves carry. Kiro (Outside agents) can only propose to the Conscience. One seeded world file (Spine) is stitched into the Brain's catalog, the rules, the world hash and the Gazebo world.">
<defs><marker id="ah" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path class="ah" d="M0 0 L8 4 L0 8 z"/></marker></defs>
<rect class="box" x="16" y="16" width="1008" height="56" rx="6"/>
<text class="k core-k" x="32" y="38">SPINE &#183; ONE SEEDED WORLD FILE</text>
<text class="t" x="32" y="60">fulfilment &#183; seed 1 &#183; hash <tspan class="m">fc9ef371e303d818</tspan>  &#8594;  browser scene &#183; rules S1-S9 &#183; Gazebo SDF &#183; Nav2 safety fields</text>
${stitch(312, 'catalog')}${stitch(520, 'rules')}${stitch(728, 'world hash')}${stitch(936, 'Gazebo world')}
${box(cols[0], r1, w, 'VOICE', 'Web Speech API', 'push-to-talk')}
${box(cols[1], r1, w, 'BRAIN', 'LLM planner', 'names only, no coordinates')}
${box(cols[2], r1, w, 'CONSCIENCE', 'Leash rules S1-S9', '+ Python gate + Z3 proof', true)}
${box(cols[3], r1, w, 'NERVES', 'HMAC-signed plans', 'allowlisted rosbridge')}
${box(cols[4], r1, w, 'BODY', 'URDF AMR', 'Gazebo + browser')}
${wire('M192 156 H222')}${wire('M400 156 H430')}${wire('M608 156 H638')}${wire('M816 156 H846')}
${box(cols[1], r2, w, 'OUTSIDE AGENTS', 'Kiro over MCP', 'can propose, never run')}
${box(cols[2], r2, w, 'MEMORY', 'MCAP recorder', 'Foxglove &#183; replay')}
${box(cols[3], r2, w, 'SENSES', 'Lidar &#183; bumper', 'battery &#183; Nav2 fields')}
${box(cols[4], r2, w, 'REFLEXES', 'Runtime monitor', 'e-stop &#183; heartbeat')}
${wire('M370 240 L466 194')}<text class="m" x="404" y="232">propose</text>
${wire('M690 192 L572 238')}<text class="m" x="640" y="232">records</text>
${wire('M816 276 H846')}
${wire('M960 240 V194')}<text class="m" x="968" y="222">stop</text>
<text class="m" x="16" y="268">&#8594; data flow</text>
<path class="stitch" d="M16 290 H56"/><text class="m" x="64" y="294">stitched from</text>
<text class="m" x="64" y="308">the world file</text>
</svg>
</figure>`;
}

function organList() {
  return `<ul class="organs">
${ORGANS.map(
  (o) =>
    `<li><span class="o">${escapeHtml(o.organ)}</span><span>${escapeHtml(o.tech)}</span><span class="w">${escapeHtml(o.seen)}</span></li>`,
).join('\n')}
</ul>`;
}

function verdictCard() {
  const ok = [2, 3, 4, 5, 6, 7, 8].map((n) => `<span class="badge">S${n} &#10003;</span>`).join('');
  return `<aside class="vcard" aria-label="Sample verdict">
<div class="label">Sample verdict</div>
<span class="pill">&#10005; REJECTED</span>
<q>Send robot 1 to dock door 3</q>
<strong>Nothing moved.</strong>
<div class="vrow"><span class="badge bad">S1</span><span>Robot 1 would enter the dock edge at dock door 3, which is a no-go zone. This happens at tick 26.</span></div>
<div class="checks"><span class="badge bad">S1 &#10005;</span>${ok}</div>
<div class="ticks"><div><span>Leash TS</span><span>&#10005; S1</span></div><div><span>Python gate</span><span>not run: Leash rejected</span></div><div><span>Z3</span><span>not run: Leash rejected</span></div></div>
</aside>`;
}

/**
 * The landing page: one self-contained HTML file (inline CSS and SVG, no scripts). Links are
 * relative, so it works at a domain root and under any sub-path; the only external links are the
 * repository and, when the public site URL is known, Foxglove.
 */
export function renderLanding({ igor, repoUrl, evidence, siteUrl }) {
  const repo = repoUrl ?? PLACEHOLDER_REPO_URL;
  const fox = foxgloveHref(siteUrl);
  const foxAttrs = fox.direct ? ' rel="noopener" target="_blank"' : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#0b0d14">
<meta name="description" content="Leash x IGOR: a warehouse robot fleet you command in plain English. An LLM writes the plan, a deterministic verifier checks it against nine safety rules, and only an approved plan moves robots, in the browser and on ROS 2 robots in Gazebo.">
<title>Leash × IGOR: it's alive, and it's on a leash</title>
<meta property="og:title" content="Leash x IGOR: it's alive, and it's on a leash">
<meta property="og:description" content="An LLM, a rule verifier, ROS 2 with Gazebo and a 3D console, stitched into one creature by one shared world file. Only an approved plan moves a robot.">
<meta property="og:type" content="website">
<meta property="og:image" content="assets/og.png">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="${FAVICON}">
<style>${BASE_CSS}</style>
</head>
<body>
<a class="skip" href="#start">Skip to the demo links</a>
<header class="top">
<a class="brand" href="./">${MARK}LEASH &#215; IGOR</a>
<span class="tag">A language model on a safety leash</span>
<span class="spacer"></span>
<nav class="nav" aria-label="Site"><a href="igor/">Demo</a><a href="igor/?mode=recording">Recording</a><a href="${escapeHtml(repo)}" rel="noopener">Source</a></nav>
</header>
<main>
<section class="hero">
<div class="hero-grid">
<div>
<div class="eyebrow">Kiroween 2026 &#183; Frankenstein</div>
<h1>It's alive &#8212; and it's on a leash.</h1>
<p class="lead">IGOR is a warehouse robot fleet you command in plain English. A language model turns your sentence into a plan of named references. Leash, a deterministic verifier, checks the whole plan against nine safety rules, and only an approved plan moves a robot: in the 3D browser console, and on ROS 2 robots in Gazebo after a Python gate and a Z3 proof check it again. Every rejection is a plain-English sentence, and nothing moves.</p>
<div class="cta" id="start">
<a class="btn" href="igor/">Run the demo</a>
<a class="btn sec" href="igor/?mode=recording">Watch the Gazebo recording</a>
<a class="btn sec" href="${escapeHtml(fox.href)}"${foxAttrs}>Open in Foxglove</a>
</div>
<span class="note"><i aria-hidden="true"></i>Scripted mode: no sign-in, no key, no network. The recording replays a real ROS 2 Jazzy + Gazebo Harmonic run.</span>
</div>
${verdictCard()}
</div>
</section>
<figure class="shot">
<img src="${escapeHtml(igor.img)}" width="1600" height="900" alt="The IGOR console replaying the Gazebo run: a 70 by 50 metre warehouse with racking, dock doors and six robots; the verdict card shows Leash TS, the Python gate and Z3 all passed for the aisle H plan." decoding="async">
<figcaption>Gazebo recording mode: the real ROS 2 run replayed in the browser. Leash TS &#10003; S1-S8 (recorded before S9), Python gate &#10003;, Z3 &#10003; proved 468 segments.</figcaption>
</figure>
<section class="creature" aria-labelledby="creature">
<div class="eyebrow" id="creature">One creature, ten organs</div>
<h2 class="sec-h">Technologies that should not fit together, stitched by one world file</h2>
<p class="sec-lead">Each technology does one job in the body. The LLM is the brain, and it is never trusted: the conscience checks every plan, the nerves carry only signed approvals, and the reflexes stop a robot that leaves its approved path.</p>
${organDiagram()}
${organList()}
</section>
${evidence === undefined ? '' : evidenceSection(evidence, repo)}<section class="how" aria-labelledby="how">
<div class="eyebrow" id="how">How a command travels</div>
<ol class="steps">
<li><span class="n">01</span><h3>Propose</h3><p>The model turns a request into a plan of catalog names. Anything not in the catalog fails before any rule runs.</p></li>
<li><span class="n">02</span><h3>Verify</h3><p>Leash simulates the whole plan and runs rules S1-S9. One violation rejects it, with a plain-English reason.</p></li>
<li><span class="n">03</span><h3>Re-check</h3><p>In ROS mode the signed plan meets a Python gate (S1, S2, S4, S6) and a Z3 proof of every straight segment.</p></li>
<li><span class="n">04</span><h3>Run, watched</h3><p>The executor drives the robots; the runtime monitor, lidar fields and e-stop can only slow or stop them.</p></li>
</ol>
</section>
</main>
<footer><div><span>Leash &#215; IGOR &middot; MIT License &middot; Simulation only, not a robot controller</span><a href="${escapeHtml(repo)}" rel="noopener">Source code</a></div></footer>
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

# HTML is revalidated on every visit so a new deploy shows up at once.
/
  ${revalidate}
/index.html
  ${revalidate}
/igor/
  ${revalidate}
/igor/index.html
  ${revalidate}
/404.html
  ${revalidate}

# The Gazebo recording, readable by Foxglove's "Open in Foxglove" link only (range requests).
/igor/replay/fulfilment-night-pick.mcap
  Access-Control-Allow-Origin: https://app.foxglove.dev
  Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges
`;
}
