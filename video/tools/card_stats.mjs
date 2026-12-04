// Numbers for the "Built with Kiro" card, read from the repo at render time so they cannot go stale.
// Every source below must exist and parse, or this throws (no fallback value, no cached number).
//
//   tests, property tests   a fresh `vitest run --reporter=json` (same report format scripts/check-doc-numbers.mjs reads)
//   known-gap markers       `it.fails(` / `test.fails(` in the test sources (they count as passed in the report)
//   ROS 2 tests             colcon results in WSL: ~/.cache/igor/build/*/pytest.xml and */test_results/*/*.xml, summed.
//                           Read-only (`cat`); nothing is started in WSL. `--ros-tests N` overrides (N, all passing).
//                           The single `gz sdf` ctest check is not in those files, so it is not counted.
//   Kiro runs               the highest "Kiro run N" in a LOG.md heading
//   mutants                 docs/mutation-report.md "Totals" line
//   differential plans      plans in ros/igor_gate/test/fixtures/*.json
//   specs, steering, hooks, agents, rules   .kiro/ and the rule list in .kiro/steering/safety-rules.md
//
//   gatherStats({ vitestJson?, rosTests? }) -> stats; checkNarration(stats) -> [warning text]
/* global console, process */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REPO } from './rec/cdp.mjs';

const fail = (what, why) => {
  throw new Error(`card stats: ${what}: ${why}`);
};
const read = (rel) => {
  const p = join(REPO, rel);
  if (!existsSync(p)) fail(rel, 'file is missing');
  return readFileSync(p, 'utf8');
};
const listDir = (rel) => {
  const p = join(REPO, rel);
  if (!existsSync(p)) fail(rel, 'folder is missing');
  return readdirSync(p, { withFileTypes: true });
};

function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'dist' || e.name.startsWith('.')) continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.test\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

function vitest(jsonFile) {
  let tmp;
  let file = jsonFile;
  if (file)
    console.log('card stats: WARNING reusing ' + file + ' (not a fresh run; check its age)');
  if (!file) {
    tmp = mkdtempSync(join(tmpdir(), 'cardstats-'));
    file = join(tmp, 'vitest.json');
    console.log('card stats: running vitest (fresh count, this takes a minute) ...');
    try {
      execFileSync(
        process.execPath,
        [
          join(REPO, 'node_modules', 'vitest', 'vitest.mjs'),
          'run',
          '--reporter=json',
          `--outputFile=${file}`,
          '--maxWorkers=2',
        ],
        {
          cwd: REPO,
          stdio: ['ignore', 'ignore', 'ignore'],
          env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=2048' },
        },
      );
    } catch {
      // vitest exits non-zero when a test fails; the report below says how many
    }
  }
  try {
    if (!existsSync(file)) fail('vitest', `no JSON report at ${file}`);
    const j = JSON.parse(readFileSync(file, 'utf8'));
    if (!Number.isInteger(j.numPassedTests) || !Number.isInteger(j.numFailedTests))
      fail('vitest', 'the report has no test counts');
    if (j.numFailedTests > 0)
      fail('vitest', `${j.numFailedTests} tests fail; the card only shows passing counts`);
    const property = (j.testResults ?? [])
      .filter((r) => /\.prop\.test\.tsx?$/.test(r.name))
      .reduce((n, r) => n + r.assertionResults.filter((a) => a.status === 'passed').length, 0);
    return { passed: j.numPassedTests, property };
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

function knownGaps() {
  let n = 0;
  for (const top of ['apps', 'packages', 'deploy']) {
    const dir = join(REPO, top);
    if (!existsSync(dir)) fail(top, 'folder is missing');
    for (const f of walk(dir)) {
      const code = readFileSync(f, 'utf8')
        .split('\n')
        .filter((l) => !/^\s*(\/\/|\*)/.test(l))
        .join('\n');
      n += (code.match(/\b(?:it|test)\.fails\(/g) ?? []).length;
    }
  }
  return n;
}

function rosTests(override) {
  if (override !== undefined) {
    if (!Number.isInteger(override) || override < 1)
      fail('--ros-tests', 'needs a positive integer');
    return { passed: override, total: override, files: 'from --ros-tests' };
  }
  let xml;
  try {
    xml = execFileSync(
      'wsl',
      [
        '-d',
        'Ubuntu-24.04',
        '--',
        'bash',
        '-lc',
        'cat ~/.cache/igor/build/*/pytest.xml ~/.cache/igor/build/*/test_results/*/*.xml',
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (e) {
    return fail(
      'ROS 2 tests',
      `could not read the colcon results in WSL (${String(e.message).split('\n')[0]}). Pass --ros-tests N`,
    );
  }
  const suites = [...xml.matchAll(/<testsuite\s[^>]*>/g)].map((m) => m[0]);
  if (suites.length === 0)
    fail('ROS 2 tests', 'no <testsuite> in the colcon results. Pass --ros-tests N');
  const attr = (tag, k) => Number(new RegExp(`\\b${k}="(\\d+)"`).exec(tag)?.[1] ?? NaN);
  let total = 0;
  let bad = 0;
  for (const s of suites) {
    const t = attr(s, 'tests');
    const b = attr(s, 'failures') + attr(s, 'errors') + attr(s, 'skipped');
    if (!Number.isFinite(t) || !Number.isFinite(b)) fail('ROS 2 tests', `unreadable suite ${s}`);
    total += t;
    bad += b;
  }
  return { passed: total - bad, total, files: `${suites.length} suites` };
}

function runs() {
  const heads = read('LOG.md')
    .split('\n')
    .filter((l) => /^#{2,3}\s/.test(l));
  const nums = heads.flatMap((l) => [...l.matchAll(/Kiro run (\d+)/g)].map((m) => Number(m[1])));
  if (nums.length === 0) fail('LOG.md', 'no "Kiro run N" heading');
  return Math.max(...nums);
}

function mutants() {
  const m = /\*\*Totals:\*\*\s*(\d+) mutants across \d+ rules: (\d+) killed by both suites/.exec(
    read('docs/mutation-report.md'),
  );
  if (!m) fail('docs/mutation-report.md', 'no "Totals" line');
  return { total: Number(m[1]), killed: Number(m[2]) };
}

function differential() {
  const dir = 'ros/igor_gate/test/fixtures';
  const files = listDir(dir).filter((e) => e.isFile() && e.name.endsWith('.json'));
  if (files.length === 0) fail(dir, 'no fixture files');
  return files.reduce((n, f) => {
    const j = JSON.parse(read(`${dir}/${f.name}`));
    if (!Array.isArray(j.plans)) fail(`${dir}/${f.name}`, 'no plans array');
    return n + j.plans.length;
  }, 0);
}

function kiroConfig() {
  const specs = listDir('.kiro/specs').filter(
    (e) =>
      e.isDirectory() &&
      e.name !== 'archive' &&
      existsSync(join(REPO, '.kiro/specs', e.name, 'requirements.md')),
  ).length;
  const steering = listDir('.kiro/steering').filter(
    (e) => e.isFile() && e.name.endsWith('.md'),
  ).length;
  const hooks = listDir('.kiro/hooks').filter((e) => e.isFile() && e.name.endsWith('.hook')).length;
  const agents = listDir('.kiro/agents').filter(
    (e) => e.isFile() && e.name.endsWith('.json'),
  ).length;
  const ids = [...read('.kiro/steering/safety-rules.md').matchAll(/^- S(\d+) /gm)].map((m) =>
    Number(m[1]),
  );
  if (ids.length === 0) fail('.kiro/steering/safety-rules.md', 'no "- S<n>" rule lines');
  return {
    specs,
    steering,
    hooks,
    agents,
    rules: `S1-S${Math.max(...ids)}`,
    ruleCount: ids.length,
  };
}

export function gatherStats({ vitestJson, rosTests: rosOverride } = {}) {
  const v = vitest(vitestJson);
  const gaps = knownGaps();
  const ros = rosTests(rosOverride);
  const mut = mutants();
  const cfg = kiroConfig();
  const stats = {
    ...cfg,
    runs: runs(),
    tests: v.passed - gaps,
    knownGaps: gaps,
    property: v.property,
    ros: ros.passed,
    rosTotal: ros.total,
    mutKilled: mut.killed,
    mutTotal: mut.total,
    diff: differential(),
  };
  if (stats.property < 1) fail('vitest', 'no property tests found in the report');
  return { stats, sources: { ros: ros.files } };
}

// ---- narration check --------------------------------------------------------------------------------------
const ONES = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

/** "One thousand and eighty-nine" -> 1089; "a hundred and one" -> 101. NaN if a word is unknown. */
export function wordsToInt(text) {
  let total = 0;
  let cur = 0;
  for (const w of text.toLowerCase().replace(/-/g, ' ').split(/\s+/).filter(Boolean)) {
    if (w === 'and') continue;
    if (w === 'a') {
      cur = cur || 1;
      continue;
    }
    if (w === 'hundred') cur = (cur || 1) * 100;
    else if (w === 'thousand') {
      total += (cur || 1) * 1000;
      cur = 0;
    } else if (w in ONES) cur += ONES[w];
    else if (/^\d+$/.test(w)) cur += Number(w);
    else return NaN;
  }
  return total + cur;
}

/** [{ id, what, said, now }] for every spoken figure that differs from the fresh stats. */
export function narrationMismatches(narration, stats) {
  const checks = [
    ['s8_kiro', 'logged Kiro runs', /over ([\w -]+?) logged runs/i, stats.runs],
    ['s8_kiro', 'unit and component tests', /([\w -]+?) tests pass,/i, stats.tests],
    ['s8_kiro', 'property tests', /plus ([\w -]+?) property tests/i, stats.property],
    ['s8_kiro', 'rule mutants caught', /all ([\w -]+?) rule mutants/i, stats.mutKilled],
    ['s8_kiro', 'differential plans', /all ([\w -]+?) differential plans/i, stats.diff],
  ];
  const out = [];
  for (const [id, what, re, now] of checks) {
    const seg = narration.segments.find((s) => s.id === id);
    if (!seg) {
      out.push({ id, what, said: 'segment missing', now });
      continue;
    }
    const m = re.exec(seg.text);
    const said = m ? wordsToInt(m[1]) : NaN;
    if (!Number.isFinite(said)) out.push({ id, what, said: 'figure not found in the text', now });
    else if (said !== now) out.push({ id, what, said, now });
  }
  return out;
}

export function narrationWarning(narration, stats) {
  const bad = narrationMismatches(narration, stats);
  if (bad.length === 0) return '';
  const lines = bad.map(
    (b) => `  - ${b.id}: ${b.what}: the voice says ${b.said}, the card shows ${b.now}`,
  );
  return [
    'WARNING: the narration does not match the card numbers. Update the segment text in',
    'video/script/narration.json (and CAPTION_FIGURES in video/tools/edit.py), then run',
    'python video/tools/tts.py and python video/tools/stt_check.py:',
    ...lines,
  ].join('\n');
}
