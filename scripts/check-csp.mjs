/* global setTimeout, clearTimeout, fetch, WebSocket, console */
// CSP regression check. Serves dist/site with the exact headers from dist/site/_headers, opens
// /, /igor/ and /cloud-crypt/ in headless Chrome over CDP, clicks one example chip per app and
// fails (exit 1) on any CSP violation, console error, uncaught exception, missing/different CSP
// header, or if the verdict text does not appear.
// Usage: node scripts/check-csp.mjs     (run `npm run build:site` first)
// Chrome: $CHROME_PATH, else google-chrome/chromium on PATH (Linux CI), else Chrome/Edge on Windows.
// Software GL (SwiftShader) is used, so no GPU is needed.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { headersFor, parseHeaders, serveDir } from './lib/static-server.mjs';

const siteDir = join(process.cwd(), 'dist', 'site');
const OVERALL_TIMEOUT_MS = 120_000;
const VERDICT_TIMEOUT_MS = 20_000;

const PAGES = [
  { path: '/', label: 'landing' },
  {
    path: '/igor/',
    label: 'IGOR',
    chip: 'through the loading dock',
    verdict: 'REJECTED',
  },
  {
    path: '/cloud-crypt/',
    label: 'Cloud Crypt',
    chip: 'scale down staging',
    verdict: 'APPROVED',
  },
];

function findChrome() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  if (process.platform === 'win32') {
    const roots = [
      process.env.PROGRAMFILES,
      process.env['PROGRAMFILES(X86)'],
      process.env.LOCALAPPDATA,
    ];
    const rel = ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'];
    for (const r of rel) {
      for (const root of roots) {
        if (root && existsSync(join(root, r))) return join(root, r);
      }
    }
    return undefined;
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim() !== '') return found.stdout.trim();
  }
  return undefined;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const problems = [];
const fail = (page, what) => problems.push(`[${page}] ${what}`);
const notes = new Set();

// zod 4 probes for eval support with `try { Function('') } catch {}` and falls back to its
// non-JIT parser. Under our CSP that probe fires a securitypolicyviolation event (and a
// DevTools console message) although nothing breaks. It is tolerated, but only when the reported
// source position really is an empty-string Function(...) call; any other eval is a failure.
// See LOG.md (Finding, 2026-12-01).
async function isKnownZodProbe(v) {
  if (v.directive !== 'script-src-elem' && v.directive !== 'script-src') return false;
  if (v.blocked !== 'eval' || typeof v.file !== 'string' || !v.file.startsWith(server.url))
    return false;
  try {
    const source = (await (await fetch(v.file)).text()).split('\n')[v.line - 1] ?? '';
    const near = source.slice(Math.max(0, v.column - 60), v.column + 20);
    return /Function\((``|""|'')\)/.test(near);
  } catch {
    return false;
  }
}

const headersText = existsSync(join(siteDir, '_headers'))
  ? readFileSync(join(siteDir, '_headers'), 'utf8')
  : undefined;
if (headersText === undefined) {
  console.error('dist/site/_headers not found. Run `npm run build:site` first.');
  process.exit(1);
}
const expectedCsp = Object.entries(headersFor(parseHeaders(headersText), '/')).find(
  ([k]) => k.toLowerCase() === 'content-security-policy',
)?.[1];
if (expectedCsp === undefined) {
  console.error('dist/site/_headers has no Content-Security-Policy for /*.');
  process.exit(1);
}

const chromePath = findChrome();
if (chromePath === undefined) {
  console.error('No Chrome or Edge found. Set CHROME_PATH.');
  process.exit(1);
}

const server = await serveDir(siteDir);
const profile = mkdtempSync(join(tmpdir(), 'leash-csp-'));
const chrome = spawn(
  chromePath,
  [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--no-sandbox',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

function stopChrome() {
  if (chrome.exitCode !== null || chrome.pid === undefined) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    chrome.kill('SIGKILL');
  }
}

async function cleanup() {
  stopChrome();
  await server.close().catch(() => undefined);
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    /* a locked profile in the OS temp dir is harmless */
  }
}

const watchdog = setTimeout(async () => {
  console.error('check-csp: timed out');
  await cleanup();
  process.exit(1);
}, OVERALL_TIMEOUT_MS);

async function pageSocket() {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100; i++) {
    if (existsSync(portFile)) {
      const port = readFileSync(portFile, 'utf8').split('\n')[0]?.trim();
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
        const page = list.find((t) => t.type === 'page');
        if (page) return page.webSocketDebuggerUrl;
      } catch {
        /* not up yet */
      }
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}

let current = 'startup';
try {
  const ws = new WebSocket(await pageSocket());
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed'));
  });
  let nextId = 0;
  const pending = new Map();
  const documentCsp = new Map(); // url -> CSP header seen on the document response
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      return;
    }
    const p = msg.params;
    switch (msg.method) {
      case 'Runtime.consoleAPICalled':
        if (p.type === 'error' || p.type === 'assert') {
          fail(
            current,
            'console.' + p.type + ': ' + p.args.map((a) => a.value ?? a.description).join(' '),
          );
        }
        break;
      case 'Runtime.exceptionThrown':
        fail(
          current,
          'uncaught exception: ' +
            (p.exceptionDetails.exception?.description ?? p.exceptionDetails.text),
        );
        break;
      case 'Log.entryAdded':
        // Browser-side messages: CSP blocks ("Refused to ...") and failed loads are source
        // `security` / `network` entries, not console calls.
        if (p.entry.level === 'error' || p.entry.source === 'security') {
          fail(
            current,
            `browser ${p.entry.source} ${p.entry.level}: ${p.entry.text} ${p.entry.url ?? ''}`,
          );
        }
        break;
      case 'Network.responseReceived':
        if (p.type === 'Document') {
          const h = Object.entries(p.response.headers).find(
            ([k]) => k.toLowerCase() === 'content-security-policy',
          );
          documentCsp.set(p.response.url, h?.[1]);
        }
        break;
      case 'Network.loadingFailed':
        if (!p.canceled) fail(current, `request failed: ${p.errorText} ${p.blockedReason ?? ''}`);
        break;
      default:
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++nextId;
      pending.set(id, resolve);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evalJs = async (expression) => {
    const r = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    return r.result?.result?.value;
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  // Record CSP violation events in the page itself, in addition to the console messages.
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__cspViolations = [];
      document.addEventListener('securitypolicyviolation', (e) => {
        window.__cspViolations.push({
          directive: e.violatedDirective,
          blocked: e.blockedURI || 'inline',
          file: e.sourceFile,
          line: e.lineNumber,
          column: e.columnNumber,
        });
      });`,
  });

  for (const page of PAGES) {
    current = page.label;
    const url = server.url + page.path;
    await send('Page.navigate', { url });
    // Wait for the document to load and the app to mount something.
    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      await sleep(200);
      ready =
        (await evalJs(
          `document.readyState === 'complete' && document.body !== null && document.body.innerText.trim().length > 0`,
        )) === true;
    }
    if (!ready) fail(page.label, 'page did not render any text');

    const seen = documentCsp.get(url);
    if (seen === undefined)
      fail(page.label, 'document response had no Content-Security-Policy header');
    else if (seen !== expectedCsp) fail(page.label, `CSP header differs from _headers: ${seen}`);

    if (page.chip !== undefined) {
      const clicked = await evalJs(`(() => {
        const b = [...document.querySelectorAll('button.chip')].find((x) => x.textContent.includes(${JSON.stringify(page.chip)}));
        if (!b) return false;
        b.click();
        return true;
      })()`);
      if (clicked !== true) {
        fail(page.label, `example chip "${page.chip}" not found`);
      } else {
        const deadline = Date.now() + VERDICT_TIMEOUT_MS;
        let shown = false;
        while (Date.now() < deadline && !shown) {
          await sleep(250);
          shown =
            (await evalJs(`document.body.innerText.includes(${JSON.stringify(page.verdict)})`)) ===
            true;
        }
        if (!shown)
          fail(page.label, `verdict text "${page.verdict}" did not appear after the chip click`);
      }
    }
    await sleep(500); // let late console messages arrive

    const violations = await evalJs('JSON.stringify(window.__cspViolations || [])');
    for (const v of JSON.parse(violations ?? '[]')) {
      if (await isKnownZodProbe(v)) {
        notes.add("zod feature probe `Function('')` blocked by CSP (caught by zod, harmless)");
      } else {
        fail(
          page.label,
          `CSP violation: ${v.directive} blocked ${v.blocked} at ${v.file}:${v.line}:${v.column}`,
        );
      }
    }
    console.log(
      `${problems.some((p) => p.startsWith(`[${page.label}]`)) ? 'FAIL' : 'ok  '} ${page.path}`,
    );
  }
  ws.close();
} catch (e) {
  fail(current, `check crashed: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  clearTimeout(watchdog);
  await cleanup();
}

if (problems.length > 0) {
  console.error(`check-csp: ${problems.length} problem(s)`);
  for (const p of problems.slice(0, 20)) console.error('  ' + p.slice(0, 400));
  process.exit(1);
}
for (const n of notes) console.log('note: ' + n);
console.log('check-csp: no CSP violations, console errors or exceptions');
