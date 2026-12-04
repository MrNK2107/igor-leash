// Renders the cards in video/cards/cards.html to video/cards/png/<name>.png (1920 x 1080) with the
// system Chrome over CDP (tools/rec/cdp.mjs; no extra dependency).
//   node video/tools/render_cards.mjs [name ...] [--ros-tests N] [--vitest-json <file>]
// The Built-with-Kiro card (kiro) reads its numbers at render time (tools/card_stats.mjs): a fresh vitest run,
// the colcon results in WSL (or --ros-tests N), LOG.md, docs/mutation-report.md and .kiro/. A missing source stops
// the render with an error. --vitest-json reuses an existing vitest run --reporter=json report instead of a new run.
// It also compares the voice-over numbers in script/narration.json with the fresh ones and warns on a difference.
// Overlays (bug_*) are rendered with a transparent background. Placeholder cards come from
// video/script/slots.json. LIVE_URL and REPO_URL fill the end card when they are set.
/* global console, process, Buffer, URLSearchParams */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO, launch, sleep } from './rec/cdp.mjs';
import { gatherStats, narrationWarning } from './card_stats.mjs';

const V = join(REPO, 'video');
const OUT = join(V, 'cards', 'png');
mkdirSync(OUT, { recursive: true });
const html = pathToFileURL(join(V, 'cards', 'cards.html')).href;
const slots = JSON.parse(readFileSync(join(V, 'script', 'slots.json'), 'utf8')).slots;

const argv = process.argv.slice(2);
const opt = (flag) => {
  const i = argv.indexOf(flag);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (v === undefined || v.startsWith('--')) throw new Error(`${flag} needs a value`);
  argv.splice(i, 2);
  return v;
};
const rosFlag = opt('--ros-tests');
const rosTests = rosFlag === undefined ? undefined : Number(rosFlag);
const vitestJson = opt('--vitest-json');
const want = argv;

const end = { card: 'end' };
if (process.env.LIVE_URL) end.live = process.env.LIVE_URL;
if (process.env.REPO_URL) end.repo = process.env.REPO_URL;

let kiro = { card: 'kiro' };
if (!want.length || want.includes('kiro')) {
  const { stats, sources } = gatherStats({ vitestJson, rosTests });
  kiro = { card: 'kiro', stats: JSON.stringify(stats) };
  mkdirSync(join(V, 'out'), { recursive: true });
  writeFileSync(
    join(V, 'out', 'card-stats.json'),
    JSON.stringify({ stats, sources }, null, 2) + '\n',
  );
  console.log('card numbers (read now):');
  for (const [k, v] of Object.entries(stats)) console.log(`  ${k.padEnd(10)} ${v}`);
  console.log(`  (ROS 2 tests: ${sources.ros})`);
  if (stats.ros !== stats.rosTotal)
    console.log(
      `WARNING: ${stats.rosTotal - stats.ros} ROS 2 tests failed in the latest colcon run; the card shows ${stats.ros}/${stats.rosTotal}.`,
    );
  const narration = JSON.parse(readFileSync(join(V, 'script', 'narration.json'), 'utf8'));
  const warning = narrationWarning(narration, stats);
  console.log(warning || 'narration numbers match the card.');
}

const cards = {
  title: { card: 'title' },
  kiro,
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
  const err = await page.eval(`document.body.dataset.error || ''`);
  if (err) throw new Error(`${name}: ${err}`);
  const shot = await page.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  });
  writeFileSync(join(OUT, `${name}.png`), Buffer.from(shot.data, 'base64'));
  console.log(`${name} ok`);
}
await page.close();
process.exit(0);
