// Minimal Chrome DevTools Protocol driver for the browser takes. No dependencies: Node's global
// WebSocket and fetch, the system Chrome (or Edge), like scripts/shoot-igor.mjs.
//
// What it gives a take script:
//   - a headless Chrome with GPU WebGL at 1920 x 1080 (deviceScaleFactor 1)
//   - a drawn cursor (headless Chrome has none) that follows the real mouse events we send
//   - eased mouse moves, clicks, typing, wheel zoom and drags, all as real input events
//   - a recorder: Page.startScreencast frames, resampled to a constant 30 fps, piped to ffmpeg
//   - preview(): starts `vite preview` on dist/site if nothing answers on the port yet
/* global WebSocket, fetch, setTimeout, clearTimeout, console, process, Buffer */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
export const W = 1920;
export const H = 1080;
export const FPS = 30;
const PORT = Math.trunc(Number(process.env.REC_PORT ?? 4173));
export const BASE = process.env.REC_BASE ?? `http://localhost:${PORT}`;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CHROME = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].find((p) => p && existsSync(p));

async function up(url) {
  try {
    const r = await fetch(url);
    return r.ok;
  } catch {
    return false;
  }
}

/** Serves dist/site with `vite preview` unless something already answers. Returns a stop function. */
export async function preview() {
  if (await up(`${BASE}/igor/`)) return () => {};
  if (!existsSync(join(REPO, 'dist/site/igor/index.html')))
    throw new Error('dist/site is missing: run `npm run build:site` first.');
  // one fixed command string (PORT is a number), run through the shell so npx resolves on Windows
  const child = spawn(`npx vite preview --outDir dist/site --port ${PORT} --strictPort`, {
    cwd: REPO,
    stdio: 'ignore',
    shell: true,
    detached: process.platform !== 'win32',
  });
  for (let i = 0; i < 60; i++) {
    if (await up(`${BASE}/igor/`)) return () => killTree(child.pid);
    await sleep(500);
  }
  killTree(child.pid);
  throw new Error('vite preview did not come up on ' + BASE);
}

function killTree(pid) {
  // synchronous, so the server is gone even when the caller exits right after
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(-pid);
}

const CURSOR_JS = `(() => {
  if (window.__recCursor) return;
  window.__recCursor = true;
  const add = () => {
    const c = document.createElement('div');
    c.id = '__rec_cursor';
    c.setAttribute('aria-hidden', 'true');
    c.style.cssText = 'position:fixed;left:0;top:0;width:28px;height:28px;z-index:2147483647;pointer-events:none;' +
      'transform:translate(-200px,-200px);will-change:transform';
    c.innerHTML = '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M5 3 L5 22 L10 17.5 L13.6 25 L17 23.4 L13.5 16 L20 16 Z" ' +
      'fill="#fff" stroke="#121614" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    const ring = document.createElement('div');
    ring.style.cssText = 'position:fixed;left:0;top:0;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;' +
      'border:3px solid rgba(125,191,58,.95);z-index:2147483646;pointer-events:none;opacity:0;transform:scale(.4)';
    document.documentElement.append(ring, c);
    window.addEventListener('mousemove', (e) => { c.style.transform = 'translate(' + (e.clientX - 5) + 'px,' + (e.clientY - 3) + 'px)'; }, true);
    window.addEventListener('mousedown', (e) => {
      ring.style.left = e.clientX + 'px'; ring.style.top = e.clientY + 'px';
      ring.animate([{ opacity: 1, transform: 'scale(.4)' }, { opacity: 0, transform: 'scale(1.3)' }], { duration: 520, easing: 'ease-out' });
    }, true);
  };
  if (document.documentElement) add(); else document.addEventListener('DOMContentLoaded', add);
})();`;

/** Launches Chrome and opens one page. */
export async function launch() {
  if (!CHROME) throw new Error('No Chrome or Edge found (set CHROME_PATH).');
  const profile = mkdtempSync(join(tmpdir(), 'igor-rec-'));
  const dbg = 9300 + Math.floor(Math.random() * 400);
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${dbg}`,
      `--user-data-dir=${profile}`,
      `--window-size=${W},${H}`,
      '--hide-scrollbars',
      '--mute-audio',
      '--no-first-run',
      '--no-default-browser-check',
      '--force-device-scale-factor=1',
      '--enable-gpu',
      '--ignore-gpu-blocklist',
      '--use-angle=d3d11',
      '--enable-features=Vulkan',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let wsUrl;
  for (let i = 0; i < 80 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${dbg}/json/list`)).json();
      wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    if (!wsUrl) await sleep(250);
  }
  if (!wsUrl) throw new Error('Chrome did not open a debugging port');
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString());
    if (m.id && pending.has(m.id)) {
      const { ok, err } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) err(new Error(m.error.message));
      else ok(m.result);
    } else if (m.method) for (const f of listeners.get(m.method) ?? []) f(m.params);
  };
  const send = (method, params = {}) =>
    new Promise((ok, err) => {
      const i = ++id;
      pending.set(i, { ok, err });
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const on = (method, f) => listeners.set(method, [...(listeners.get(method) ?? []), f]);
  const errors = [];
  on('Runtime.exceptionThrown', (p) =>
    errors.push(p.exceptionDetails?.exception?.description ?? 'exception'),
  );
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: W,
    height: H,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: CURSOR_JS });

  const page = new Page(send, on, errors);
  page.close = async () => {
    try {
      await send('Browser.close');
    } catch {
      /* already gone */
    }
    chrome.kill();
    await sleep(500);
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      /* Chrome may hold a lock for a moment */
    }
  };
  return page;
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

class Page {
  constructor(send, on, errors) {
    this.send = send;
    this.on = on;
    this.errors = errors;
    this.mouse = { x: W * 0.62, y: H * 0.55 };
  }

  async goto(url) {
    const loaded = new Promise((r) => this.on('Page.loadEventFired', r));
    await this.send('Page.navigate', { url });
    await loaded;
    await this.moveTo(this.mouse.x, this.mouse.y, 0); // shows the cursor
  }

  async eval(expr) {
    const r = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails)
      throw new Error('eval failed: ' + (r.exceptionDetails.exception?.description ?? expr));
    return r.result.value;
  }

  /** Polls a JS expression until it is truthy. */
  async waitFor(expr, timeout = 30000, what = expr) {
    const t0 = Date.now();
    for (;;) {
      const v = await this.eval(expr).catch(() => undefined);
      if (v) return v;
      if (Date.now() - t0 > timeout) throw new Error('timed out waiting for ' + what);
      await sleep(100);
    }
  }

  /** Centre of the first element matching a CSS selector (optionally with text), in CSS pixels. */
  async box(selector, text) {
    const b = await this.eval(`(() => {
      const els = [...document.querySelectorAll(${JSON.stringify(selector)})];
      const t = ${JSON.stringify(text ?? null)};
      const el = t === null ? els[0] : els.find((e) => (e.textContent || '').includes(t) || (e.getAttribute('aria-label') || '').includes(t));
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, left: r.left, top: r.top };
    })()`);
    if (!b) throw new Error(`element not found: ${selector} ${text ?? ''}`);
    return b;
  }

  async moveTo(x, y, ms = 700) {
    const { x: x0, y: y0 } = this.mouse;
    // timed by the wall clock, so a busy page drops steps instead of stretching the move
    const t0 = Date.now();
    for (let done = false; !done;) {
      const u = ms <= 0 ? 1 : Math.min(1, (Date.now() - t0) / ms);
      done = u >= 1;
      const k = ease(u);
      // a slight arc so the path does not look robotic
      const arc = Math.sin(Math.PI * k) * Math.min(40, Math.hypot(x - x0, y - y0) * 0.08);
      const px = x0 + (x - x0) * k;
      const py = y0 + (y - y0) * k - arc;
      await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: px, y: py });
      if (!done) await sleep(14);
    }
    this.mouse = { x, y };
  }

  async click(x, y, ms = 700) {
    await this.moveTo(x, y, ms);
    await sleep(120);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
    await sleep(70);
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x,
      y,
      button: 'left',
      clickCount: 1,
    });
  }

  async clickOn(selector, text, ms) {
    const b = await this.box(selector, text);
    await this.click(b.x, b.y, ms);
    return b;
  }

  async type(text, cps = 16) {
    for (const ch of text) {
      await this.send('Input.insertText', { text: ch });
      await sleep(1000 / cps + (ch === ' ' ? 30 : Math.random() * 25));
    }
  }

  async key(key, code = key, keyCode = 13) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'rawKeyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'char',
      key,
      code,
      text: key === 'Enter' ? '\r' : key,
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
    });
  }

  /**
   * Zoom with wheel notches at the cursor (negative = in). OrbitControls zooms by a fixed factor per
   * event, so the amount is the number of notches; damping smooths them over `ms`.
   */
  async wheel(notches, ms = 2000, at = this.mouse) {
    const n = Math.abs(Math.round(notches));
    const t0 = Date.now();
    for (let i = 0; i < n; i++) {
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: at.x,
        y: at.y,
        deltaX: 0,
        deltaY: Math.sign(notches) * 100,
      });
      const wait = t0 + ((i + 1) * ms) / n - Date.now();
      if (wait > 0) await sleep(wait);
    }
  }

  /** Drag with a button held (left orbits, right pans in OrbitControls / MapControls). */
  async drag(dx, dy, ms = 1500, button = 'left') {
    const { x, y } = this.mouse;
    const buttons = button === 'left' ? 1 : button === 'right' ? 2 : 4;
    await this.send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x,
      y,
      button,
      buttons,
      clickCount: 1,
    });
    const t0 = Date.now();
    for (let done = false; !done;) {
      const u = Math.min(1, (Date.now() - t0) / ms);
      done = u >= 1;
      const k = ease(u);
      await this.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: x + dx * k,
        y: y + dy * k,
        button,
        buttons,
      });
      if (!done) await sleep(14);
    }
    await this.send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: x + dx,
      y: y + dy,
      button,
      buttons,
      clickCount: 1,
    });
    this.mouse = { x: x + dx, y: y + dy };
  }

  /**
   * Records the page to an H.264 MP4 at a constant 30 fps. Screencast frames arrive only when the
   * page repaints, at uneven times, so each output frame shows the latest frame received before it.
   */
  async record(out) {
    const ff = spawn(
      'ffmpeg',
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'image2pipe',
        '-framerate',
        String(FPS),
        '-c:v',
        'mjpeg',
        '-i',
        '-',
        '-vf',
        `scale=${W}:${H}:flags=lanczos,format=yuv420p`,
        '-c:v',
        'h264_nvenc',
        '-preset',
        'p5',
        '-cq',
        '19',
        '-r',
        String(FPS),
        out,
      ],
      { stdio: ['pipe', 'inherit', 'inherit'] },
    );
    let last = null;
    let t0 = null;
    let written = 0;
    let received = 0;
    let stopped = false;
    const write = (buf) => {
      if (!ff.stdin.write(buf)) return new Promise((r) => ff.stdin.once('drain', r));
      return null;
    };
    const pump = async (now) => {
      if (last === null) return;
      while (t0 + written / FPS <= now) {
        const w = write(last);
        written++;
        if (w) await w;
      }
    };
    let chain = Promise.resolve();
    this.on('Page.screencastFrame', (p) => {
      this.send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
      if (stopped) return;
      const ts = Date.now() / 1000; // arrival time: one clock for frames and the idle heartbeat
      const buf = Buffer.from(p.data, 'base64');
      received++;
      chain = chain.then(async () => {
        if (t0 === null) t0 = ts;
        await pump(ts);
        last = buf;
      });
    });
    await this.send('Page.startScreencast', {
      format: 'jpeg',
      quality: 92,
      maxWidth: W,
      maxHeight: H,
      everyNthFrame: 1,
    });
    // a static page sends no frames: keep a heartbeat so idle stretches still advance the clock
    let beat;
    const tick = () => {
      beat = setTimeout(() => {
        chain = chain.then(() => (t0 === null ? null : pump(Date.now() / 1000 - 0.05)));
        tick();
      }, 200);
    };
    tick();
    // named moments (seconds into the take) for the edit: written next to the video as .marks.json
    const marks = {};
    return {
      mark: (name) => {
        marks[name] = t0 === null ? 0 : Math.round((Date.now() / 1000 - t0) * 100) / 100;
      },
      stop: async () => {
        clearTimeout(beat);
        await this.send('Page.stopScreencast');
        stopped = true;
        await chain;
        if (last !== null) await pump(Date.now() / 1000);
        ff.stdin.end();
        await new Promise((r) => ff.on('close', r));
        const secs = written / FPS;
        marks.end = Math.round(secs * 100) / 100;
        writeFileSync(out.replace(/\.mp4$/, '.marks.json'), JSON.stringify(marks, null, 1));
        console.log(
          `recorded ${out}: ${secs.toFixed(1)} s, ${received} screencast frames -> ${written} at ${FPS} fps`,
          JSON.stringify(marks),
        );
        return secs;
      },
    };
  }
}
