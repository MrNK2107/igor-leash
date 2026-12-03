/* global setTimeout, fetch, WebSocket, Buffer, console */
// Dev helper: serve apps/igor/dist under /igor/, drive headless Chrome over CDP, save screenshots.
// Usage: node scripts/shoot-igor.mjs [outDir] [--quick]   (run `npm run build -w apps/igor` first)
// --quick: only the 1600 x 900 scene shots (idle, rejected, playback), no keyboard or mobile checks.
// --recording: only the Gazebo recording mode, paused mid-run (docs/img/igor-recording.png).
// --compare: copies PACT's docs/img/sim3d.png to docs/pact-sim3d.png and writes
//   docs/igor-vs-pact-fulfilment.png (IGOR default camera left, PACT right, 3200 x 900). Only the
//   fulfilment map exists (cross-dock and cold-store were cut). PACT path: env PACT_SIM3D.
// Uses software WebGL (SwiftShader), so frame rates measured here are NOT representative.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { auditReducedMotion, describeFocus, pressKey, tabTo } from './lib/cdp-checks.mjs';

const root = join(process.cwd(), 'apps/igor/dist');
const args = process.argv.slice(2);
const quick = args.includes('--quick');
const recordingOnly = args.includes('--recording');
const compare = args.includes('--compare');
const PACT_SIM3D =
  process.env.PACT_SIM3D ?? 'C:/Users/nanda/Desktop/projects/PACT/docs/img/sim3d.png';
if (compare && !existsSync(PACT_SIM3D)) throw new Error('PACT screenshot not found: ' + PACT_SIM3D);
// --compare: the two halves of the side-by-side page are served from memory under /__compare/.
const comparePngs = new Map();
const outDir = args.find((a) => !a.startsWith('--')) ?? 'docs';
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
  '.json': 'application/json',
};
const server = createServer((req, res) => {
  if ((req.url ?? '').startsWith('/__compare/')) {
    const name = (req.url ?? '').slice('/__compare/'.length);
    if (name === '') {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(
        '<!doctype html><html><body style="margin:0;background:#0b0d14;display:flex;width:3200px;height:900px;overflow:hidden">' +
          '<img src="igor.png" width="1600" height="900" style="display:block;object-fit:contain">' +
          '<img src="pact.png" width="1600" height="900" style="display:block;object-fit:contain">' +
          '</body></html>',
      );
      return;
    }
    const png = comparePngs.get(name);
    if (!png) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'image/png' });
    res.end(png);
    return;
  }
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
    '--window-size=1600,900',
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
  shoot: {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Log.enable');
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1600,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    if (compare) {
      await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/' });
      await sleep(1500);
      await evalJs('localStorage.clear()');
      await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/?map=fulfilment' });
      await sleep(7000);
      const igor = await send('Page.captureScreenshot', { format: 'png' });
      comparePngs.set('igor.png', Buffer.from(igor.result.data, 'base64'));
      const pact = readFileSync(PACT_SIM3D);
      comparePngs.set('pact.png', pact);
      writeFileSync(join('docs', 'pact-sim3d.png'), pact);
      console.log('saved', join('docs', 'pact-sim3d.png'));
      await send('Emulation.setDeviceMetricsOverride', {
        width: 3200,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send('Page.navigate', { url: 'http://127.0.0.1:4173/__compare/' });
      await sleep(1500);
      const both = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: 3200, height: 900, scale: 1 },
      });
      writeFileSync(
        join('docs', 'igor-vs-pact-fulfilment.png'),
        Buffer.from(both.result.data, 'base64'),
      );
      console.log('saved', join('docs', 'igor-vs-pact-fulfilment.png'));
      console.log('console noise:', noise.length === 0 ? 'none' : noise.join('\n  '));
      break shoot;
    }
    if (recordingOnly) {
      await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/' });
      await sleep(1500);
      await evalJs('localStorage.clear()');
      await send('Page.navigate', { url: 'http://127.0.0.1:4173/igor/?mode=recording' });
      await sleep(7000);
      // pause, then put the play head half way through the run with the timeline slider
      console.log(await clickText('Pause'));
      console.log(
        await evalJs(`(() => {
          const r = document.querySelector('.rec-range');
          if (!r) return 'no slider';
          const mid = Math.round((Number(r.min) + Number(r.max)) / 2);
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(r, String(mid));
          r.dispatchEvent(new Event('input', { bubbles: true }));
          return 'seek ' + mid;
        })()`),
      );
      await sleep(2500);
      const out = join('docs', 'img', 'igor-recording.png');
      const r = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(out, Buffer.from(r.result.data, 'base64'));
      console.log('saved', out);
      // close-up on robot 1 (lidar robot): URDF body, fields and the recorded scan points
      const at = await evalJs(
        `(() => { const l = [...document.querySelectorAll('.scene-label-robot')].find((e) => e.textContent.startsWith('R1')); if (!l) return null; const b = l.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height + 22]; })()`,
      );
      if (at) {
        for (let i = 0; i < 26; i++) {
          await send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x: at[0],
            y: at[1],
            deltaX: 0,
            deltaY: -300,
          });
          await sleep(120);
        }
        await sleep(1500);
        const c = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(
          join('docs', 'img', 'igor-recording-closeup.png'),
          Buffer.from(c.result.data, 'base64'),
        );
        console.log('saved', join('docs', 'img', 'igor-recording-closeup.png'));
      }
      console.log(
        'badge:',
        await evalJs(`document.querySelector('[data-testid=mode-badge]')?.textContent`),
      );
      console.log(
        'top bar height (px, one row is 52):',
        await evalJs(
          `Math.round(document.querySelector('.topbar').getBoundingClientRect().height)`,
        ),
      );
      console.log(
        'right column scrolls @1600x900:',
        await evalJs(
          `(() => { const s = document.querySelector('.side'); return s.scrollHeight > s.clientHeight + 1; })()`,
        ),
      );
      console.log('console noise:', noise.length === 0 ? 'none' : noise.join('\n  '));
      break shoot;
    }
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
    await shot('igor-fulfilment.png');
    console.log(await clickText('Send robot 1 to dock door 3'));
    await sleep(3000);
    await shot('igor-rejected.png');
    console.log(await clickText('Clear aisle H'));
    await sleep(3200);
    await shot('igor-trails.png');
    // the full console: approved plan mid-playback, nothing selected (the INSPECTOR is one line)
    await sleep(700);
    await shot('igor-console.png');
    // layout checks at 1600 x 900: the right column and the top bar must not need scrolling or wrapping
    console.log(
      'right column scrolls @1600x900:',
      await evalJs(
        `(() => { const s = document.querySelector('.side'); return s.scrollHeight > s.clientHeight + 1; })()`,
      ),
    );
    console.log(
      'tabs bottom edge (px, window 900):',
      await evalJs(`Math.round(document.querySelector('.lower').getBoundingClientRect().bottom)`),
    );
    console.log(
      'top bar height (px, one row is 52):',
      await evalJs(`Math.round(document.querySelector('.topbar').getBoundingClientRect().height)`),
    );
    // robot 1 picked in the FLEET list: the INSPECTOR opens
    console.log(
      await evalJs(
        `(() => { const b = document.querySelector('.fleet-row[data-robot="robot-1"]'); if (!b) return 'missing'; b.click(); return 'ok'; })()`,
      ),
    );
    await sleep(500);
    await shot('igor-inspector.png');
    // close-up: wait until a robot carries a pallet, pause, zoom in on it with the mouse wheel
    for (let i = 0; i < 40; i++) {
      const carrying = await evalJs(`document.querySelector('.fleet-load') !== null`);
      if (carrying) break;
      await sleep(250);
    }
    console.log(await clickText('Pause'));
    const at = await evalJs(
      `(() => { const l = [...document.querySelectorAll('.scene-label-robot')].find((e) => e.textContent.startsWith('R1')); if (!l) return null; const r = l.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height + 22]; })()`,
    );
    if (at) {
      for (let i = 0; i < 30; i++) {
        await send('Input.dispatchMouseEvent', {
          type: 'mouseWheel',
          x: at[0],
          y: at[1],
          deltaX: 0,
          deltaY: -300,
        });
        await sleep(120);
      }
      await sleep(1500);
    }
    // resume so the moving robots show their speed-banded (longer) fields, then shoot mid-move
    console.log(await clickText('Play'));
    await sleep(900);
    await shot('igor-fulfilment-playback.png');
    await sleep(5000);
    await shot('igor-playing.png');
    console.log(await clickText('2D top-down'));
    await sleep(2500);
    await shot('igor-top-down.png');
    console.log(
      'horizontal overflow @1600:',
      await evalJs('document.documentElement.scrollWidth > innerWidth'),
    );
    // people and forklift: back to 3D (the camera resets), zoom to the packing area where packers stand
    console.log(await clickText('3D'));
    await sleep(2500);
    // the default 3D camera is fixed: the packing area sits near this point of the 1600 x 900 page
    const packing = [1010, 262];
    for (let i = 0; i < 22; i++) {
      await send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: packing[0],
        y: packing[1],
        deltaX: 0,
        deltaY: -300,
      });
      await sleep(120);
    }
    await sleep(1500);
    await shot('igor-people.png');
    if (quick) {
      console.log('console noise:', noise.length === 0 ? 'none' : noise.join('\n  '));
      break shoot;
    }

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
  }
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
process.exit(0);
