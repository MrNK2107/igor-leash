/* global setTimeout, fetch, WebSocket, Buffer, console */
// Dev helper: serve apps/cloud-crypt/dist under /cloud-crypt/, drive headless Chrome over CDP,
// save screenshots. Usage: node scripts/shoot-cloud-crypt.mjs [outDir]
// (run `npm run build -w apps/cloud-crypt` first)
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { auditReducedMotion, describeFocus, pressKey, tabTo } from './lib/cdp-checks.mjs';

const root = join(process.cwd(), 'apps/cloud-crypt/dist');
const outDir = process.argv[2] ?? 'docs';
mkdirSync(outDir, { recursive: true });
const CHROME = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find(existsSync);
if (CHROME === undefined) throw new Error('No Chrome or Edge found.');

const PORT = 4174;
const DEBUG_PORT = 9334;
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};
const server = createServer((req, res) => {
  const path =
    decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\/cloud-crypt\/?/, '') ||
    'index.html';
  const file = normalize(join(root, path));
  if (!file.startsWith(root) || !existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(readFileSync(file));
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

const chrome = spawn(
  CHROME,
  [
    '--headless=new',
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--user-data-dir=' + join(process.env.TEMP ?? '.', 'cloud-crypt-shoot-profile'),
    '--window-size=1440,900',
    'about:blank',
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function target() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}

const ws = new WebSocket(await target());
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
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
const clickText = (selector, text) =>
  evalJs(
    `(() => { const b = [...document.querySelectorAll(${JSON.stringify(selector)})].find(x => x.textContent.includes(${JSON.stringify(text)})); if (!b) return 'missing'; b.click(); return 'ok'; })()`,
  );
const tickAll = () =>
  evalJs(
    `(() => { const boxes = [...document.querySelectorAll('.confirm input[type=checkbox]')]; boxes.forEach(b => { if (!b.checked) b.click(); }); return boxes.length; })()`,
  );
const overflow = () =>
  evalJs(`document.documentElement.scrollWidth - document.documentElement.clientWidth`);

async function viewport(width, height, mobile) {
  await send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: mobile ? 2 : 1,
    mobile,
  });
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/cloud-crypt/` });
  await sleep(1500);
}

try {
  await send('Page.enable');
  await send('Runtime.enable');

  await viewport(1440, 900, false);
  console.log('page text:', await evalJs(`document.body.innerText.slice(0, 80)`));
  await shot('cloud-crypt-idle.png');

  console.log(await clickText('.chip', 'delete the old buckets'));
  await sleep(600);
  await shot('cloud-crypt-rejected-c2.png');

  console.log('confirmations ticked:', await tickAll());
  console.log(await clickText('button', 'Apply with confirmations'));
  await sleep(900);
  await shot('cloud-crypt-approved.png');

  console.log(await clickText('button', 'Reset'));
  console.log(await clickText('.chip', 'scale up prod web'));
  await sleep(600);
  await shot('cloud-crypt-rejected-c1.png');

  console.log(await clickText('button', 'Reset'));
  console.log(await clickText('.chip', 'scale staging to 40'));
  await sleep(600);
  await shot('cloud-crypt-rejected-c3.png');
  console.log('desktop horizontal overflow px:', await overflow());

  // Keyboard-only flow: chip -> verdict checkboxes -> Apply with confirmations.
  await viewport(1440, 900, false);
  await send('Page.bringToFront');
  const toChip = await tabTo(
    send,
    evalJs,
    "e.classList.contains('chip') && e.textContent.includes('delete the old buckets')",
  );
  console.log('keyboard: tabs to example chip', toChip, await describeFocus(evalJs));
  await pressKey(send, 'Enter');
  await sleep(700);
  const onHeading = await evalJs("document.activeElement?.matches('.verdict-panel h2') === true");
  console.log('keyboard: focus moved to verdict heading:', onHeading);
  if (!onHeading) throw new Error('keyboard: focus did not move to the verdict heading');
  const toBox = await tabTo(send, evalJs, "e.matches('.confirm input[type=checkbox]')");
  console.log('keyboard: tabs to first confirm checkbox', toBox, await describeFocus(evalJs));
  if (toBox !== 1) throw new Error(`keyboard: expected 1 Tab from the heading, got ${toBox}`);
  await shot('cloud-crypt-keyboard.png');
  let toggled = 0;
  for (;;) {
    await pressKey(send, 'Space');
    toggled++;
    if (toggled > 10) throw new Error('keyboard: checkbox did not toggle');
    const left = await evalJs(
      "document.querySelectorAll('.confirm input[type=checkbox]:not(:checked)').length",
    );
    if (left === 0) break;
    await tabTo(send, evalJs, "e.matches('.confirm input[type=checkbox]:not(:checked)')", 5);
  }
  console.log('keyboard: checkboxes toggled with Space', toggled);
  const toApply = await tabTo(
    send,
    evalJs,
    "e.tagName === 'BUTTON' && e.textContent.includes('Apply with confirmations')",
    10,
  );
  console.log(
    'keyboard: Apply with confirmations focused after tabs',
    toApply,
    await describeFocus(evalJs),
  );
  if (toApply < 0) throw new Error('keyboard: Apply with confirmations is unreachable');
  await pressKey(send, 'Enter');
  await sleep(900);
  const applied = await evalJs('/approved|applied/i.test(document.body.innerText)');
  console.log('keyboard: plan applied via keyboard only:', applied);
  if (!applied) throw new Error('keyboard flow did not apply the plan');

  await auditReducedMotion(send, evalJs, 'cloud-crypt');

  await viewport(390, 844, true);
  console.log('mobile horizontal overflow px:', await overflow());
  await shot('cloud-crypt-mobile-idle.png');
  console.log(await clickText('.chip', 'delete the old buckets'));
  await sleep(900);
  await shot('cloud-crypt-mobile.png');
  console.log('mobile horizontal overflow px after verdict:', await overflow());
} finally {
  ws.close();
  chrome.kill();
  server.close();
}
process.exit(0);
