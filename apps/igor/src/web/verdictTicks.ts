import type { GateVerdict } from './ros/bridge';

/**
 * The three checks of a plan (igor-amr design 7.5), as display rows: Leash in TypeScript (here
 * in the browser, or in the bridge), the independent Python gate and the Z3 swept-motion proof
 * (both only in the ROS runtime). Pure: the VERDICT panel renders what this returns.
 */

/** Where plans run: the browser demo, the live ROS bridge, or a Gazebo recording. */
export type Runtime = 'scripted' | 'ros-live' | 'recording';

export type TickState = 'pass' | 'fail' | 'off' | 'skip';

export interface TickRow {
  id: 'leash' | 'gate' | 'z3';
  name: string;
  state: TickState;
  /** ✓, ✗ or a neutral dot: always shown next to the text, never colour alone. */
  mark: string;
  text: string;
  /** Longer explanation for the `title` attribute and screen readers. */
  title: string;
}

/** What the browser's own Leash said. */
export type LocalVerdict =
  { kind: 'approved' } | { kind: 'rejected'; failed: readonly string[] } | { kind: 'no-plan' };

/** A pending gate answer, or the reason the bridge did not forward the plan. */
export type GateSlot =
  | { kind: 'none' }
  | { kind: 'waiting' }
  | { kind: 'refused'; reason: string }
  | { kind: 'verdict'; verdict: GateVerdict };

const MARK = { pass: '✓', fail: '✗', off: '·', skip: '–' } as const;

const ROS_ONLY_GATE =
  'The Python gate re-checks S1, S2, S4 and S6 independently. It runs in the ROS runtime (ROS live and Gazebo recordings), not in the browser demo.';
const ROS_ONLY_Z3 =
  'Z3 proves that every straight move keeps the robot 0.3 m clear of no-go and human zones. It runs in the ROS runtime (ROS live and Gazebo recordings), not in the browser demo.';
const PROOF_RULE = 'gate.proof';

function row(id: TickRow['id'], name: string, state: TickState, text: string, title: string) {
  return { id, name, state, mark: MARK[state], text, title };
}

function leashRow(local: LocalVerdict, gate: GateVerdict | null): TickRow {
  const name = 'Leash TS';
  // a bridge-side Leash rejection is the TypeScript verdict too
  if (gate !== null && gate.source === 'leash' && gate.status === 'rejected') {
    const rules = [...new Set(gate.violations.map((v) => v.rule))].join(' ');
    return row('leash', name, 'fail', rules, `Leash in the bridge rejected the plan: ${rules}.`);
  }
  switch (local.kind) {
    case 'approved':
      return row('leash', name, 'pass', 'S1-S8', 'Leash checked rules S1 to S8: all passed.');
    case 'rejected': {
      const rules = local.failed.join(' ');
      return row('leash', name, 'fail', rules, `Leash rejected the plan: ${rules}.`);
    }
    case 'no-plan':
      return row('leash', name, 'skip', 'no plan', 'There was no plan to check.');
  }
}

function notRun(id: 'gate' | 'z3', name: string, why: string): TickRow {
  return row(id, name, 'skip', `not run: ${why}`, `Not run: ${why}.`);
}

/** The three rows for a verdict. */
export function verdictTicks(
  local: LocalVerdict,
  runtime: Runtime,
  slot: GateSlot = { kind: 'none' },
): TickRow[] {
  const verdict = slot.kind === 'verdict' ? slot.verdict : null;
  const leash = leashRow(local, verdict);
  if (runtime === 'scripted') {
    return [
      leash,
      row('gate', 'Python gate', 'off', 'ROS only', ROS_ONLY_GATE),
      row('z3', 'Z3', 'off', 'ROS only', ROS_ONLY_Z3),
    ];
  }
  if (leash.state !== 'pass') {
    const why = leash.state === 'fail' ? 'Leash rejected first' : 'no plan';
    return [leash, notRun('gate', 'Python gate', why), notRun('z3', 'Z3', why)];
  }
  if (slot.kind === 'none' || slot.kind === 'waiting') {
    const why = slot.kind === 'waiting' ? 'waiting for the gate' : 'not sent to ROS';
    return [
      leash,
      row('gate', 'Python gate', 'skip', why, `The plan is ${why}.`),
      row('z3', 'Z3', 'skip', why, `The plan is ${why}.`),
    ];
  }
  if (slot.kind === 'refused') {
    return [leash, notRun('gate', 'Python gate', slot.reason), notRun('z3', 'Z3', slot.reason)];
  }
  const v = slot.verdict;
  const gateRules = [...new Set(v.violations.map((x) => x.rule))].filter((r) => r !== PROOF_RULE);
  const gate =
    v.status === 'approved' || gateRules.length === 0
      ? row(
          'gate',
          'Python gate',
          'pass',
          '',
          'The Python gate re-checked S1, S2, S4 and S6 and agreed with Leash.',
        )
      : row(
          'gate',
          'Python gate',
          'fail',
          gateRules.join(' '),
          `The Python gate rejected the plan: ${v.violations.map((x) => x.message).join(' ')}`,
        );
  return [leash, gate, z3Row(v)];
}

function z3Row(v: GateVerdict): TickRow {
  const p = v.proofs ?? null;
  if (p === null || p.status === 'skipped') return notRun('z3', 'Z3', 'an earlier check rejected');
  const version = p.z3_version === '' ? '' : ` (Z3 ${p.z3_version})`;
  switch (p.status) {
    case 'proved':
      return row(
        'z3',
        'Z3',
        'pass',
        `proved ${p.proved} segment${p.proved === 1 ? '' : 's'}`,
        `Z3 proved all ${p.checked} straight moves clear of no-go and human zones in ${p.ms} ms${version}.`,
      );
    case 'timeout':
      return row(
        'z3',
        'Z3',
        'fail',
        'timed out, rejected',
        `The proof did not finish in time, so the plan was rejected${version}.`,
      );
    case 'counterexample': {
      const hit = v.violations.find((x) => x.rule === PROOF_RULE);
      const where =
        hit?.subject !== undefined && hit.subject !== '' && hit.step !== undefined && hit.step >= 0
          ? `${hit.subject}, tick ${hit.step + 1}`
          : 'counterexample';
      return row('z3', 'Z3', 'fail', where, hit?.message ?? 'Z3 found a counterexample.');
    }
  }
}
