/* global setTimeout, fetch, WebSocket, Buffer, console */
// Dev helper: serve apps/igor/dist under /igor/, drive headless Chrome over CDP, save screenshots.
// Usage: node scripts/shoot-igor.mjs [outDir]   (run `npm run build -w apps/igor` first)
// Uses software WebGL (SwiftShader), so frame rates measured here are NOT representative.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { auditReducedMotion, describeFocus, pressKey, tabTo } from './lib/cdp-checks.mjs';

const root = join(process.cwd(), 'apps/igor/dist');
const outDir = process.argv[2] ?? 'docs';
mkdirSync(outDir, { recursive: true });
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (CHROME === undefined) throw new Error('No Chrome or Edge found.');

const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const server = createServer((req, res) => {
  const path =
    decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/igor\/?/, '') || 'index.html';
  const file = normalize(join(root, path));
  if (!file.startsWith(root) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(4173, '127.0.0.1', r));

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--remote-debugging-port=9333',
    '--user-data-dir=' + join(process.env.TEMP ?? '.', 'igor-shoot-profile'),
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist',
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function targets() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9333/json')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}

const ws = new WebSocket(await targets());
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const noise = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    noise.push(
      msg.params.type + ': ' + msg.params.args.map((a) => a.value ?? a.description).join(' '),
    );
  }
  if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
    noise.push('log ' + msg.params.entry.level + ': ' + msg.params.entry.text);
  }
  if (msg.id && pending.has(msg.id)) pending.get(msg.id)(msg);
};
const send = (method, params = {}) =>
  new Promise((resolve) => {
    const n = ++id;
    pending.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
const evalJs = async (expression) =>
  (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result
    ?.result?.value;
const shot = async (name) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
  console.log('saved', join(outDir, name));
};
const clickText = (text) =>
  evalJs(
    `(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes(${JSON.stringify(text)})); if (!b) return 'missing'; b.click(); return 'ok'; })()`,
  );

try {
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/' });
  await sleep(1500);
  // The profile persists between runs: clear saved prefs so every run starts from the defaults (3D view).
  await evalJs('localStorage.clear()');
  await send('Page.reload');
  await sleep(6000);
  await evalJs(`console.log('ready')`);
  const errors = await evalJs(`document.body.innerText.slice(0, 80)`);
  console.log('page text:', errors);
  await shot('igor-idle.png');
  console.log(await clickText('Send robot 1 to dock door 3'));
  await sleep(3000);
  await shot('igor-rejected.png');
  console.log(await clickText('Clear aisle H'));
  await sleep(3200);
  await shot('igor-trails.png');
  await sleep(6000);
  await shot('igor-playing.png');
  console.log(await clickText('2D top-down'));
  await sleep(2500);
  await shot('igor-top-down.png');
  console.log(
    'horizontal overflow @1440:',
    await evalJs('document.documentElement.scrollWidth > innerWidth'),
  );

  await evalJs('localStorage.clear()');
  // Keyboard-only: Tab to an example chip, Enter, the verdict appears.
  await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/' });
  await sleep(3000);
  await send('Page.bringToFront');
  const toChip = await tabTo(
    send,
    evalJs,
    "e.tagName === 'BUTTON' && e.textContent.includes('Send robot 1 to dock door 3')",
    60,
  );
  console.log('keyboard: tabs to example chip', toChip, await describeFocus(evalJs));
  if (toChip < 0) throw new Error('keyboard: IGOR example chip is unreachable');
  await pressKey(send, 'Enter');
  await sleep(1500);
  const onHeading = await evalJs("document.activeElement?.matches('.verdict-panel h2') === true");
  console.log('keyboard: focus moved to verdict heading:', onHeading);
  if (!onHeading) throw new Error('keyboard: focus did not move to the verdict heading');
  const rejected = await evalJs('/rejected/i.test(document.body.innerText)');
  console.log('keyboard: verdict shown via keyboard only:', rejected);
  if (!rejected) throw new Error('keyboard flow did not show a verdict');
  await auditReducedMotion(send, evalJs, 'igor');
  await send('Emulation.setEmulatedMedia', { features: [] });

  // Mobile: 390x844, stacked layout.
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/' });
  await sleep(5000);
  await shot('igor-mobile.png');
  console.log(
    'horizontal overflow @390:',
    await evalJs('document.documentElement.scrollWidth > innerWidth'),
  );
  console.log(await clickText('Send robot 1 to dock door 3'));
  await sleep(2500);
  await shot('igor-mobile-verdict.png');
  console.log(
    'horizontal overflow @390 after verdict:',
    await evalJs('document.documentElement.scrollWidth > innerWidth'),
  );
  await evalJs('window.scrollTo(0, document.documentElement.scrollHeight)');
  await sleep(500);
  await shot('igor-mobile-dock.png');
  console.log('console noise:', noise.length === 0 ? 'none' : noise.join('\n  '));
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
process.exit(0);
