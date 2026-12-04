// Browser takes for the demo video, recorded from the real built site (`npm run build:site`,
// served by `vite preview --outDir dist/site --port 4173`; started here if nothing answers).
//   node video/tools/rec/takes.mjs <reject|approve|recording|landing|all>
// Writes video/takes/browser_<name>.mp4 (landing.mp4 for the landing page), 1920 x 1080, 30 fps.
// Real UI only: every state on screen comes from clicking and typing in the shipped console. The
// cursor is drawn by cdp.mjs because headless Chrome has none. Captions are added in the edit.
/* global console, process */
import { mkdirSync } from 'node:fs';
import { cpus, freemem } from 'node:os';
import { join } from 'node:path';
import { BASE, REPO, launch, preview, sleep } from './cdp.mjs';

const OUT = join(REPO, 'video', 'takes');
mkdirSync(OUT, { recursive: true });

const MIN_FREE_GB = 2.5;
function checkRam() {
  const gb = freemem() / 1024 ** 3;
  if (gb < MIN_FREE_GB)
    throw new Error(`only ${gb.toFixed(1)} GB free; a take needs ${MIN_FREE_GB} GB`);
  return gb;
}

const verdictText = `(document.querySelector('[aria-live]')?.textContent || document.body.innerText)`;

/** Opens the console, waits for the scene to settle, returns the page. */
async function openConsole(path = '/igor/') {
  const page = await launch();
  await page.goto(BASE + path);
  await page.waitFor(
    `!!document.querySelector('canvas') && document.querySelectorAll('.fleet-row').length === 6`,
    60000,
    'the console',
  );
  await sleep(5000); // textures, shadows and labels settle before the take starts
  return page;
}

const takes = {
  /** "Send robot 1 to dock door 3": REJECTED under S1, red ring at the dock, nothing moves. */
  async reject() {
    const page = await openConsole();
    const rec = await page.record(join(OUT, 'browser_reject.mp4'));
    await sleep(1200);
    const input = await page.box('input.command-input');
    await page.click(input.left + 140, input.y, 1100);
    await sleep(300);
    rec.mark('type');
    await page.type('Send robot 1 to dock door 3', 15);
    await sleep(600);
    await page.clickOn('button.btn-primary', 'Check plan', 800);
    await page.waitFor(`/REJECTED/i.test(${verdictText})`, 15000, 'REJECTED');
    rec.mark('rejected');
    await sleep(1500);
    // read the S1 sentence in VERDICT
    const s1 = await page.box('.violations li', 'S1').catch(() => null);
    if (s1) await page.moveTo(s1.left + Math.min(s1.w - 20, 260), s1.y, 1100);
    await sleep(2200);
    // then over the scene to the dock door 3 ring, and a slow zoom into it
    const ring = await ringScreen(page);
    await page.moveTo(ring.x, ring.y, 1300);
    await sleep(400);
    rec.mark('zoom');
    await page.wheel(-14, 4200);
    await sleep(600);
    await page.moveTo(ring.x - 360, ring.y + 230, 1500); // off the ring, so it reads clearly
    await sleep(2600);
    await rec.stop();
    await page.close();
  },

  /** "Clear aisle H...": APPROVED, S1-S9 chips, playback with safety fields and tags, slow camera move. */
  async approve() {
    const page = await openConsole();
    const rec = await page.record(join(OUT, 'browser_approve.mp4'));
    await sleep(1000);
    rec.mark('chip');
    await page.clickOn('button.chip', 'Clear aisle H', 1300);
    await page.waitFor(`/APPROVED/i.test(${verdictText})`, 20000, 'APPROVED');
    rec.mark('approved');
    await sleep(600);
    // the S1-S9 chips under the verdict
    const chips = await page.box('[aria-label^="Safety"]').catch(() => null);
    if (chips) await page.moveTo(chips.left + chips.w * 0.5, chips.y + 4, 900);
    await sleep(1600);
    // playback runs by itself: robots 1 and 2 head for aisle H; zoom in on them as they go
    rec.mark('zoom');
    await page.moveTo(1060, 365, 1000);
    await page.wheel(-14, 4500);
    await sleep(1800);
    await page.drag(-60, -12, 3000, 'left'); // a gentle orbit
    await page.moveTo(1240, 760, 1200); // the cursor leaves the robots alone
    await sleep(11000);
    await rec.stop();
    await page.close();
  },

  /** Gazebo recording mode: scrub to the pallet drop and the e-stop, three ticks green, Foxglove. */
  async recording() {
    const page = await openConsole('/igor/?mode=recording');
    await page.waitFor(
      `!!document.querySelector('input.rec-range')`,
      30000,
      'the recording timeline',
    );
    await sleep(1500);
    const range = await page.box('input.rec-range');
    const span = await page.eval(
      `(() => { const r = document.querySelector('input.rec-range'); return [Number(r.min), Number(r.max)]; })()`,
    );
    // a click on the track jumps there; the thumb is ~16 px wide, so the usable track is inset by 8 px
    const xAt = (ms) => range.left + 8 + ((ms - span[0]) / (span[1] - span[0])) * (range.w - 16);
    // frame the working floor (aisle H mouth to the packing area and the chargers) before the take
    await page.moveTo(1250, 230, 0);
    await page.wheel(-9, 1500);
    await sleep(1200);
    await page.moveTo(900, 300, 0);
    await page.drag(0, 260, 900, 'right'); // pan: the north aisle with the chargers comes to the middle
    await sleep(1500);
    await page.moveTo(1500, 760, 0);
    const rec = await page.record(join(OUT, 'browser_recording.mp4'));
    await sleep(1200);
    // 1) the aisle H plan at work, three ticks green (verdict 14.9 s: 468 segments proved)
    rec.mark('ticks');
    await page.click(xAt(60000), range.y, 1400);
    await sleep(500);
    await playAt(page, '2x');
    await sleep(800);
    const ticks = await page.box('ul.ticks').catch(() => null);
    if (ticks) await page.moveTo(ticks.left + ticks.w * 0.6, ticks.y, 1200);
    await sleep(3500);
    // 2) beat 4: the route plan that meets the dropped pallet (approved 204.8 s)
    rec.mark('pallet');
    await page.click(xAt(205500), range.y, 1400);
    await sleep(1200);
    const r1 = await robotTag(page, 'R1');
    if (r1) {
      await page.moveTo(r1.x - 40, r1.y + 50, 1300); // point at robot 1 as the pallet field slows it
      await sleep(2200);
      await page.moveTo(r1.x + 200, r1.y + 320, 1000);
    }
    await sleep(3000);
    // 3) the e-stop markers (239.4 s): every robot stops, lights red
    rec.mark('estop');
    await page.click(xAt(237500), range.y, 1300);
    await sleep(5500);
    // 4) Open in Foxglove (hover only; it would open app.foxglove.dev in a new tab)
    await page.clickOn('button.btn-play, button[aria-label=Pause]', 'Pause', 900).catch(() => {});
    rec.mark('foxglove');
    const fox = await page.box('a.rec-foxglove');
    await page.moveTo(fox.x, fox.y, 1300);
    await sleep(2800);
    await rec.stop();
    await page.close();
  },

  /** The landing page, scrolled slowly from the hero through the organ diagram to the evidence. */
  async landing() {
    const page = await launch();
    await page.goto(BASE + '/');
    await sleep(2500);
    const rec = await page.record(join(OUT, 'landing.mp4'));
    await sleep(2000);
    const height = await page.eval('document.documentElement.scrollHeight - innerHeight');
    rec.mark('scroll');
    await page.moveTo(1500, 600, 900);
    // smooth scroll with wheel ticks: ~ 220 px/s
    const total = Math.min(height, 4200);
    const steps = Math.round(total / 6);
    for (let i = 0; i < steps; i++) {
      await page.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: 1500,
        y: 600,
        deltaX: 0,
        deltaY: 6,
      });
      await sleep(26);
    }
    await sleep(2000);
    await rec.stop();
    await page.close();
  },
};

/** Screen position of the rejection ring: its S1 tag sits just above it. */
async function ringScreen(page) {
  const lbl = await page
    .eval(
      `(() => { const el = [...document.querySelectorAll('*')].find((e) => e.childElementCount === 0 && /^S1: dock edge/.test((e.textContent || '').trim())); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
    )
    .catch(() => null);
  return lbl ? { x: lbl.x, y: lbl.y + 22 } : { x: 1350, y: 490 };
}

/** Screen centre of a robot's tag in the 3D stage (not the FLEET list). */
async function robotTag(page, id) {
  return page
    .eval(
      `(() => { const el = [...document.querySelectorAll('*')].find((e) => { if (e.childElementCount > 3) return false; const t = (e.textContent || '').trim(); const r = e.getBoundingClientRect(); return new RegExp('^' + '${id}' + '(\\s|$)').test(t) && r.width > 0 && r.width < 220 && r.left > 240 && r.right < 1560 && r.top > 60 && r.bottom < 960; }); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`,
    )
    .catch(() => null);
}

async function playAt(page, speed) {
  await page.clickOn('button.btn.mono', speed, 900).catch(() => {});
  await sleep(300);
  const playing = await page.eval(
    `!!document.querySelector('button.btn-play[aria-label=Pause], button.btn-play[aria-pressed=true]') || /Pause/.test(document.querySelector('button.btn-play')?.textContent || '')`,
  );
  if (!playing) await page.clickOn('button.btn-play', undefined, 900);
}

const which = process.argv[2] ?? 'all';
const names = which === 'all' ? Object.keys(takes) : [which];
const stop = await preview();
try {
  for (const n of names) {
    if (!takes[n]) throw new Error('unknown take ' + n);
    const gb = checkRam();
    console.log(`take ${n}: ${gb.toFixed(1)} GB free, ${cpus().length} cpus`);
    await takes[n]();
  }
} finally {
  stop();
}
process.exit(0);
