/* global setTimeout, fetch, WebSocket, Buffer, console */
// Dev helper: serve dist/site, drive headless Chrome over CDP, save docs/landing.png (1440x900)
// and docs/landing-mobile.png (390x844). Also reports console errors and horizontal overflow.
// Usage: node scripts/shoot-landing.mjs [outDir]   (run `npm run build:site` first)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveDir } from './lib/static-server.mjs';

const outDir = process.argv[2] ?? 'docs';
mkdirSync(outDir, { recursive: true });
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (CHROME === undefined) throw new Error('No Chrome or Edge found.');

const server = await serveDir(join(process.cwd(), 'dist', 'site'));
const profile = join(process.env.TEMP ?? '.', 'landing-shoot-profile');
const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    '--remote-debugging-port=9334',
    '--user-data-dir=' + profile,
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch('http://127.0.0.1:9334/json')).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}

let ws;
try {
  ws = new WebSocket(await target());
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pending = new Map();
  const noise = [];
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
      noise.push(`${msg.params.entry.level}: ${msg.params.entry.text}`);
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
  await send('Page.enable');
  await send('Log.enable');

  for (const [name, width, height, scale, mobile, full] of [
    ['landing.png', 1440, 900, 1, false, false],
    ['landing-mobile.png', 390, 844, 2, true, true],
  ]) {
    await send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: scale,
      mobile,
    });
    await send('Page.navigate', { url: `${server.url}/` });
    await sleep(1200);
    const overflow = await evalJs(
      'document.documentElement.scrollWidth > document.documentElement.clientWidth',
    );
    const r = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: full,
    });
    writeFileSync(join(outDir, name), Buffer.from(r.result.data, 'base64'));
    console.log('saved', join(outDir, name), `horizontal overflow @${width}:`, overflow);
  }
  console.log(noise.length === 0 ? 'no console warnings' : noise.join('\n'));
} finally {
  ws?.close();
  chrome.kill();
  await server.close();
  await sleep(500);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    /* profile still locked: harmless */
  }
}
process.exit(0);
