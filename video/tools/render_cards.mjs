// Renders the cards in video/cards/cards.html to video/cards/png/<name>.png (1920 x 1080) with the
// system Chrome over CDP (tools/rec/cdp.mjs; no extra dependency).
//   node video/tools/render_cards.mjs [name ...]
// Overlays (bug_*) are rendered with a transparent background. Placeholder cards come from
// video/script/slots.json. LIVE_URL and REPO_URL fill the end card when they are set.
/* global console, process, Buffer, URLSearchParams */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, launch, sleep } from './rec/cdp.mjs';

const V = join(REPO, 'video');
const OUT = join(V, 'cards', 'png');
mkdirSync(OUT, { recursive: true });
const html = pathToFileURL(join(V, 'cards', 'cards.html')).href;
const slots = JSON.parse(readFileSync(join(V, 'script', 'slots.json'), 'utf8')).slots;

const end = { card: 'end' };
if (process.env.LIVE_URL) end.live = process.env.LIVE_URL;
if (process.env.REPO_URL) end.repo = process.env.REPO_URL;

const cards = {
  title: { card: 'title' },
  kiro: { card: 'kiro' },
  end,
  ...Object.fromEntries(
    Array.from({ length: 11 }, (_, n) => [
      `organs_${String(n).padStart(2, '0')}`,
      { card: 'organs', n },
    ]),
  ),
  ...Object.fromEntries(
    slots.map((s) => [
      `ph_${s.file.replace(/\.mp4$/, '')}`,
      { card: 'ph', slot: s.file, title: s.title, beat: s.beat },
    ]),
  ),
  split_twin: {
    card: 'split',
    clear: 1,
    e: 'ONE WORLD FILE · TWO RUNTIMES',
    t: 'Same plan, same robot file, same safety fields',
    l: 'Gazebo · ROS 2 Jazzy',
    r: 'Browser twin',
  },
  bug_browser: {
    card: 'bug',
    clear: 1,
    text: 'Live site',
    sub: 'scripted mode · real UI, no ROS needed',
  },
  bug_recording: {
    card: 'bug',
    clear: 1,
    text: 'Gazebo recording',
    sub: 'the real ROS 2 run, replayed in the browser',
  },
  bug_landing: { card: 'bug', clear: 1, pos: 'right', text: 'Landing page', sub: 'the live URL' },
};

const want = process.argv.slice(2);
const page = await launch();
for (const [name, params] of Object.entries(cards)) {
  if (want.length && !want.includes(name)) continue;
  const clear = Boolean(params.clear);
  await page.send(
    'Emulation.setDefaultBackgroundColorOverride',
    clear ? { color: { r: 0, g: 0, b: 0, a: 0 } } : {},
  );
  await page.goto(
    `${html}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`,
  );
  await page.eval(
    `document.getElementById('__rec_cursor')?.remove(); document.fonts.ready.then(() => true)`,
  );
  await sleep(250);
  const shot = await page.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
  console.log(`${name} ok`);
}
await page.close();
process.exit(0);
