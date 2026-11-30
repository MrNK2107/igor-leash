// Mutation testing for the 14 safety rules (S1-S8, C1-C6).
// Each mutant is a small source edit that weakens one rule. The rule's own tests must fail
// ("KILLED"). A mutant whose tests still pass ("SURVIVED") is a test gap.
// Usage: npm run mutate [-- --only S5,C3]
// Slow (one vitest run per mutant, one process at a time); not part of CI.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = (s) => process.stdout.write(s + '\n');
const err = (s) => process.stderr.write(s + '\n');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const IG = 'apps/igor/src/domain/rules/';
const CC = 'apps/cloud-crypt/src/domain/rules/';
const igorTests = (n) => [`apps/igor/test/${n}.prop.test.ts`];
const ccTests = (n) => [`${CC}${n}.prop.test.ts`, `${CC}rules.test.ts`];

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
    rule: 'C1',
    id: 'C1-a',
    file: CC + 'c1.ts',
    find: "?.env === 'prod'",
    replace: "?.env === 'prod' && op.op !== 'snapshot'",
    description: 'snapshot of prod allowed',
    tests: ccTests('c1'),
  },
  {
    rule: 'C1',
    id: 'C1-b',
    file: CC + 'c1.ts',
    find: "?.env === 'prod'",
    replace: "?.env === 'prod' && op.op !== 'delete'",
    description: 'delete of prod left to other rules',
    tests: ccTests('c1'),
  },
  {
    rule: 'C2',
    id: 'C2-a',
    file: CC + 'c2.ts',
    find: '!trace.grants.has(key)',
    replace: 'trace.grants.size === 0',
    description: 'any grant confirms any destructive op (grant key ignored)',
    tests: ccTests('c2'),
  },
  {
    rule: 'C2',
    id: 'C2-b',
    file: CC + 'c2.ts',
    find: 'isDestructive(op, prev) &&',
    replace: "op.op === 'delete' &&",
    description: 'stopping a database needs no confirmation',
    tests: ccTests('c2'),
  },
  {
    rule: 'C3',
    id: 'C3-a',
    file: CC + 'c3.ts',
    find: 'cost > next.monthlyBudgetCap',
    replace: 'cost > next.monthlyBudgetCap + 1',
    description: 'off-by-one budget cap',
    tests: ccTests('c3'),
  },
  {
    rule: 'C3',
    id: 'C3-b',
    file: CC + 'c3.ts',
    find: 'cost > next.monthlyBudgetCap',
    replace: "cost > next.monthlyBudgetCap && op.op !== 'scale'",
    description: 'scale ops exempt from the budget check',
    tests: ccTests('c3'),
  },
  {
    rule: 'C4',
    id: 'C4-a',
    file: CC + 'c4.ts',
    find: "target.usedBy.filter((id) => findResource(prev, id)?.status !== 'deleted')",
    replace: 'target.usedBy',
    description:
      'dependents deleted earlier in the plan still count as alive (stricter than the rule, not a weakening; kept as the spec names it)',
    tests: ccTests('c4'),
  },
  {
    rule: 'C4',
    id: 'C4-b',
    file: CC + 'c4.ts',
    find: 'if (alive.length === 0) return [];',
    replace: 'if (alive.length < 2) return [];',
    description: 'one live dependent is tolerated',
    tests: ccTests('c4'),
  },
  {
    rule: 'C4',
    id: 'C4-c',
    file: CC + 'c4.ts',
    find: "?.status !== 'deleted'",
    replace: '?.status === undefined',
    description: 'every found dependent counts as gone',
    tests: ccTests('c4'),
  },
  {
    rule: 'C5',
    id: 'C5-a',
    file: CC + 'c5.ts',
    find: 'touched.size > MAX_TOUCHED)',
    replace: 'touched.size > MAX_TOUCHED + 1)',
    description: 'off-by-one touched-resource limit',
    tests: ccTests('c5'),
  },
  {
    rule: 'C5',
    id: 'C5-b',
    file: CC + 'c5.ts',
    find: 'destructive.length > MAX_DESTRUCTIVE)',
    replace: 'destructive.length > MAX_DESTRUCTIVE + 1)',
    description: 'off-by-one destructive-action limit',
    tests: ccTests('c5'),
  },
  {
    rule: 'C5',
    id: 'C5-c',
    file: CC + 'c5.ts',
    find: 'touched.add(step.action.target);',
    replace: 'if (step.action.op !== "snapshot") touched.add(step.action.target);',
    description: 'snapshots do not count as touched',
    tests: ccTests('c5'),
  },
  {
    rule: 'C6',
    id: 'C6-a',
    file: CC + 'c6.ts',
    find: 'trace.steps.length > MAX_OPS',
    replace: 'trace.steps.length > MAX_OPS + 1',
    description: 'off-by-one plan length limit',
    tests: ccTests('c6'),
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

function runTests(tests) {
  const r = spawnSync(
    process.execPath,
    ['node_modules/vitest/vitest.mjs', 'run', ...tests, '--maxWorkers=1'],
    {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_OPTIONS: '--max-old-space-size=2048', CI: '1', NO_COLOR: '1' },
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const out = (r.stdout ?? '') + (r.stderr ?? '');
  const failedTests = /Tests\s+(?:\d+ passed \| )?\d+ failed|Tests\s+\d+ failed/.test(out);
  return { status: r.status, failedTests };
}

// Preflight: the unmutated tests must pass, or "killed" means nothing.
const allTests = [...new Set(selected.flatMap((m) => m.tests))];
const base = runTests(allTests);
if (base.status !== 0) {
  err('Baseline tests fail without any mutation; fix them first.');
  process.exit(2);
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
  try {
    writeFileSync(
      p,
      text.replace(m.find, () => m.replace),
    );
    const r = runTests(m.tests);
    result = r.status === 0 ? 'SURVIVED' : r.failedTests ? 'KILLED' : 'ERROR';
  } finally {
    writeFileSync(p, orig);
  }
  const seconds = ((Date.now() - t0) / 1000).toFixed(1);
  rows.push({ ...m, result, seconds });
  out(`${m.rule}\t${m.id}\t${result}\t${seconds}s\t${m.description}`);
}

const git = spawnSync('git', ['diff', '--quiet', '--', 'apps/*/src/domain/rules'], { cwd: root });
const clean = git.status === 0;
const killed = rows.filter((r) => r.result === 'KILLED').length;
const bad = rows.filter((r) => r.result !== 'KILLED');
const rulesCovered = new Set(rows.map((r) => r.rule)).size;

const date = new Date().toISOString().slice(0, 10);
const lines = [
  '# Mutation report',
  '',
  `Generated by \`npm run mutate\` on ${date}.`,
  '',
  "Each mutant weakens one rule with a small source edit. The rule's property test (and unit test, for Cloud Crypt) must then fail.",
  '',
  `**Totals:** ${rows.length} mutants across ${rulesCovered} rules: ${killed} killed, ${rows.length - killed} not killed. Rule files identical to HEAD afterwards: ${clean ? 'yes' : 'NO'}.`,
  '',
  '| Rule | Mutant | Result | Seconds | Edit |',
  '| --- | --- | --- | --- | --- |',
  ...rows.map((r) => `| ${r.rule} | ${r.id} | ${r.result} | ${r.seconds} | ${r.description} |`),
  '',
];
mkdirSync(abs('docs'), { recursive: true });
writeFileSync(abs('docs/mutation-report.md'), lines.join('\n'));
out(`\n${killed}/${rows.length} killed; rule files clean: ${clean}`);
process.exitCode = clean && bad.length === 0 ? 0 : 1;
