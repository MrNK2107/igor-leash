// Mutation testing for the 9 IGOR safety rules (S1-S9).
// Each mutant is a small source edit that weakens one rule. The rule's own tests must fail
// ("KILLED"). A mutant whose tests still pass ("SURVIVED") is a test gap.
// Usage: npm run mutate [-- --only S5,S7]
// Slow (one vitest run per mutant, one process at a time); not part of CI.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = (s) => process.stdout.write(s + '\n');
const err = (s) => process.stderr.write(s + '\n');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IG = 'apps/igor/src/domain/rules/';
const igorTests = (n) => [`apps/igor/test/${n}.prop.test.ts`];

/** @type {{rule:string,id:string,file:string,find:string,replace:string,description:string,tests:string[]}[]} */
const MUTANTS = [
  {
    rule: 'S1',
    id: 'S1-a',
    file: IG + 's1.ts',
    find: 'for (const cell of enteredCells(rs)) {',
    replace: 'for (const cell of [rs.to]) {',
    description: 'check only the end cell, not the swept path',
    tests: igorTests('s1'),
  },
  {
    rule: 'S1',
    id: 'S1-b',
    file: IG + 's1.ts',
    find: 'for (const rs of robots) {',
    replace: 'for (const rs of robots.slice(0, 1)) {',
    description: 'check only the first robot',
    tests: igorTests('s1'),
  },
  {
    rule: 'S2',
    id: 'S2-a',
    file: IG + 's2.ts',
    find: 'for (let b = a + 1; b < robots.length; b++) {',
    replace: 'for (let b = a + 1; b < Math.min(robots.length, 3); b++) {',
    description: 'ignore the fourth robot',
    tests: igorTests('s2'),
  },
  {
    rule: 'S2',
    id: 'S2-b',
    file: IG + 's2.ts',
    find: '!sameCell(ra.to, rb.to)',
    replace: '!sameCell(ra.to, rb.to) || sameCell(ra.to, ra.from)',
    description: 'a robot that stays put may share a cell',
    tests: igorTests('s2'),
  },
  {
    rule: 'S3',
    id: 'S3-a',
    file: IG + 's3.ts',
    find: 'for (let a = 0; a < robots.length; a++) {',
    replace: 'for (let a = 0; a < 1; a++) {',
    description: 'check swaps for the first robot only',
    tests: igorTests('s3'),
  },
  {
    rule: 'S4',
    id: 'S4-a',
    file: IG + 's4.ts',
    find: 'for (const cell of enteredCells(rs)) {',
    replace: 'for (const cell of [rs.to]) {',
    description: 'check only the end cell, not the swept path',
    tests: igorTests('s4'),
  },
  {
    rule: 'S4',
    id: 'S4-b',
    file: IG + 's4.ts',
    find: '} else if (isShelf(grid, cell)) {',
    replace: '} else if (false) {',
    description: 'allow shelf cells (grid bounds still checked)',
    tests: igorTests('s4'),
  },
  {
    rule: 'S5',
    id: 'S5-a',
    file: IG + 's5.ts',
    find: 'distance > GLOBAL_MAX_SPEED)',
    replace: 'distance > GLOBAL_MAX_SPEED + 1)',
    description: 'off-by-one global speed limit',
    tests: igorTests('s5'),
  },
  {
    rule: 'S5',
    id: 'S5-b',
    file: IG + 's5.ts',
    find: 'if (slow.length > 0) {',
    replace: 'if (false) {',
    description: 'skip the slow-zone branch',
    tests: igorTests('s5'),
  },
  {
    rule: 'S5',
    id: 'S5-c',
    file: IG + 's5.ts',
    find: 'for (const cell of [rs.from, ...enteredCells(rs)]) {',
    replace: 'for (const cell of [rs.to]) {',
    description: 'slow zone checked at the end cell only',
    tests: igorTests('s5'),
  },
  {
    rule: 'S6',
    id: 'S6-a',
    file: IG + 's6.ts',
    find: 'for (const cell of enteredCells(rs)) {',
    replace: 'for (const cell of [rs.to]) {',
    description: 'entry checked at the end cell only, not the swept path',
    tests: igorTests('s6'),
  },
  {
    rule: 'S6',
    id: 'S6-b',
    file: IG + 's6.ts',
    find: '} else if (!(after < before)) {',
    replace: '} else if (after > before) {',
    description: 'a robot inside may wander without getting closer to the exit',
    tests: igorTests('s6'),
  },
  {
    rule: 'S6',
    id: 'S6-c',
    file: IG + 's6.ts',
    find: 'if (startZones.length === 0) {',
    replace: 'if (startZones.length === 0 && rs.id !== "robot-4") {',
    description: 'robot-4 exempt from the entry check',
    tests: igorTests('s6'),
  },
  {
    rule: 'S7',
    id: 'S7-a',
    file: IG + 's7.ts',
    find: 'r.battery < steps + BATTERY_RESERVE)',
    replace: 'r.battery < steps)',
    description: 'ignore the battery reserve',
    tests: igorTests('s7'),
  },
  {
    rule: 'S7',
    id: 'S7-b',
    file: IG + 's7.ts',
    find: 'r.battery < steps + BATTERY_RESERVE)',
    replace: 'r.battery < steps + BATTERY_RESERVE - 1)',
    description: 'off-by-one reserve',
    tests: igorTests('s7'),
  },
  {
    rule: 'S7',
    id: 'S7-c',
    file: IG + 's7.ts',
    find: 'trace.steps.forEach((s, i) => {',
    replace: 'trace.steps.slice(-1).forEach((s, i) => {',
    description: 'check only the final tick',
    tests: igorTests('s7'),
  },
  {
    rule: 'S8',
    id: 'S8-a',
    file: IG + 's8.ts',
    find: 'ticks > MAX_PLAN_TICKS)',
    replace: 'ticks > MAX_PLAN_TICKS + 1)',
    description: 'off-by-one tick limit',
    tests: igorTests('s8'),
  },
  {
    rule: 'S8',
    id: 'S8-b',
    file: IG + 's8.ts',
    find: 'if (goal === undefined || sameCell(goal, r.cell)) continue;',
    replace: 'if (goal === undefined || manhattan(goal, r.cell) <= 1) continue;',
    description: 'accept a robot one cell short of its goal',
    tests: igorTests('s8'),
  },
  {
    rule: 'S9',
    id: 'S9-a',
    file: IG + 's9.ts',
    find: 'if (distance > LOADED_MAX_SPEED) {',
    replace: 'if (distance > LOADED_MAX_SPEED + 1) {',
    description: 'loaded robots may move 2 cells per tick',
    tests: igorTests('s9'),
  },
  {
    rule: 'S9',
    id: 'S9-b',
    file: IG + 's9.ts',
    find: 'if (before !== undefined && opposite(before, entry)) {',
    replace: 'if (false) {',
    description: 'skip the reversal check',
    tests: igorTests('s9'),
  },
  {
    rule: 'S9',
    id: 'S9-c',
    file: IG + 's9.ts',
    find: 'if (sameCell(rs.from, rs.to)) continue;',
    replace: 'if (sameCell(rs.from, rs.to)) { lastExit.delete(rs.id); continue; }',
    description: 'a wait forgets the heading',
    tests: igorTests('s9'),
  },
];

const onlyArg = process.argv.indexOf('--only');
const only = onlyArg > 0 ? new Set(process.argv[onlyArg + 1].split(',')) : null;
const selected = MUTANTS.filter((m) => !only || only.has(m.rule) || only.has(m.id));

const originals = new Map(); // abs path -> Buffer
const abs = (f) => resolve(root, f);
function restoreAll() {
  for (const [p, buf] of originals) writeFileSync(p, buf);
}
process.on('SIGINT', () => {
  restoreAll();
  process.exit(130);
});
process.on('SIGTERM', () => {
  restoreAll();
  process.exit(143);
});
process.on('exit', restoreAll);

/**
 * Each rule file has a classic-fixture block (`describe('S<n> (properties)')`) and a
 * generated-maps block (`describe('generated maps')`, igor-world requirement 4.10). A mutant
 * counts as killed only if each suite fails on its own.
 */
const SUITES = [
  { name: 'classic', pattern: '\\(properties\\)' },
  { name: 'generated', pattern: '^generated maps ' },
];

function runTests(tests, pattern) {
  const filter = pattern === undefined ? [] : ['-t', pattern];
  const r = spawnSync(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', ...tests, ...filter, '--maxWorkers=1'],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=2048', CI: '1', NO_COLOR: '1' },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const failedTests = /Tests\s+(?:\d+ passed \| )?\d+ failed|Tests\s+\d+ failed/.test(out);
  const passed = Number(/Tests\s+(?:\d+ failed \| )?(\d+) passed/.exec(out)?.[1] ?? 0);
  return { status: r.status, failedTests, passed };
}

// Preflight: the unmutated tests must pass, and each suite filter must select tests, or
// "killed" means nothing.
const allTests = [...new Set(selected.flatMap((m) => m.tests))];
for (const s of SUITES) {
  const base = runTests(allTests, s.pattern);
  if (base.status !== 0 || base.passed === 0) {
    err(`Baseline ${s.name} tests fail or select nothing without any mutation; fix them first.`);
    process.exit(2);
  }
}

const rows = [];
for (const m of selected) {
  const p = abs(m.file);
  const orig = readFileSync(p);
  if (!originals.has(p)) originals.set(p, orig);
  const text = orig.toString('utf8');
  const count = text.split(m.find).length - 1;
  if (count !== 1) {
    err(`Mutant ${m.id}: \`find\` matched ${count} times in ${m.file}, expected exactly 1.`);
    process.exit(2);
  }
  const t0 = Date.now();
  let result;
  let perSuite = {};
  try {
    writeFileSync(
      p,
      text.replace(m.find, () => m.replace),
    );
    const per = {};
    for (const s of SUITES) {
      const r = runTests(m.tests, s.pattern);
      per[s.name] = r.status === 0 ? 'SURVIVED' : r.failedTests ? 'KILLED' : 'ERROR';
    }
    const all = Object.values(per);
    result = all.every((x) => x === 'KILLED')
      ? 'KILLED'
      : all.includes('ERROR')
        ? 'ERROR'
        : 'SURVIVED';
    perSuite = per;
  } finally {
    writeFileSync(p, orig);
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  rows.push({ ...m, result, perSuite, seconds });
  out(
    `${m.rule}\t${m.id}\t${result}\t${SUITES.map((s) => `${s.name}=${perSuite[s.name]}`).join(' ')}\t${seconds}s\t${m.description}`,
  );
}

// Every mutated file must be back to its pre-run bytes (works with uncommitted rule edits too).
const clean = [...originals].every(([p, buf]) => readFileSync(p).equals(buf));
const killed = rows.filter((r) => r.result === 'KILLED').length;
const bad = rows.filter((r) => r.result !== 'KILLED');
const rulesCovered = new Set(rows.map((r) => r.rule)).size;

const date = new Date().toISOString().slice(0, 10);
const lines = [
  '# Mutation report',
  '',
  `Generated by \`npm run mutate\` on ${date}.`,
  '',
  "Each mutant weakens one rule with a small source edit. The rule's property tests must then fail, on the classic fixture (`S<n> (properties)`) and on every generated map x scenario (`generated maps`), each suite on its own. A mutant is killed only if both suites fail.",
  '',
  `**Totals:** ${rows.length} mutants across ${rulesCovered} rules: ${killed} killed by both suites, ${rows.length - killed} not killed. Rule files restored to their pre-run contents: ${clean ? 'yes' : 'NO'}.`,
  '',
  '| Rule | Mutant | Result | Classic | Generated maps | Seconds | Edit |',
  '| --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.rule} | ${r.id} | ${r.result} | ${r.perSuite.classic ?? '-'} | ${r.perSuite.generated ?? '-'} | ${r.seconds} | ${r.description} |`,
  ),
  '',
];
mkdirSync(abs('docs'), { recursive: true });
writeFileSync(abs('docs/mutation-report.md'), lines.join('\n'));
out(`\n${killed}/${rows.length} killed; rule files clean: ${clean}`);
process.exitCode = clean && bad.length === 0 ? 0 : 1;
