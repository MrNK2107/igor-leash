// Planner benchmark (igor-world requirement 4.5, design §3.1). Not part of `npm test`: run with
// `npm run bench:planner` (vitest with apps/igor/vitest.bench.config.ts). Prints p50/p95/max per
// plan on `fulfilment` with 6 robots, and fails if p95 > 200 ms or max > 400 ms.
import { createRng, verify, type Plan } from 'leash';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import { igorDomain } from '../src/domain/domain';
import { planTicks, type PlannerStats } from '../src/domain/route';
import { plannerCases, stateFor } from './plannerRequests';

const ROUNDS = Number(process.env['BENCH_ROUNDS'] ?? 5);
const never = () => false;

function percentile(sorted: readonly number[], p: number): number {
  const i = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, i)] ?? Number.NaN;
}

const ms = (x: number) => `${x.toFixed(1)} ms`;

describe('planner bench (fulfilment, 6 robots)', () => {
  it('plans 20 fixed requests within p95 <= 200 ms and max <= 400 ms', () => {
    const cases = plannerCases();
    const times: number[] = [];
    const rows: string[] = [];
    for (let round = 0; round <= ROUNDS; round++) {
      for (const c of cases) {
        const stats: PlannerStats = { expansions: 0, searches: 0 };
        const t0 = performance.now();
        const r = planTicks({
          state: c.state,
          requests: c.requests,
          forbidden: never,
          rng: createRng(c.seed),
          stats,
        });
        const dt = performance.now() - t0;
        if (round === 0) {
          // Warm-up round: not timed, but listed.
          rows.push(
            `${c.name.padEnd(18)} robots ${String(c.requests.length).padStart(1)}  ` +
              `${r.ok ? `ok, ${String(r.value.length).padStart(3)} ticks` : `no route (${r.error.robot})`}  ` +
              `expansions ${stats.expansions}`,
          );
        } else times.push(dt);
      }
    }
    times.sort((a, b) => a - b);
    const p50 = percentile(times, 50);
    const p95 = percentile(times, 95);
    const max = times[times.length - 1] ?? Number.NaN;

    // Whole-pipeline cost (bind + plan + rules S1-S8) for three demo-like plans.
    const night = stateFor('fulfilment', 'night-pick');
    const plans: Plan[] = [
      {
        summary: 'Three robots clear aisle C.',
        steps: [{ verb: 'clear_aisle', args: { aisle: { ref: 'aisle-c' }, robots: 3 } }],
      },
      {
        summary: 'Charge every robot.',
        steps: [{ verb: 'charge', args: { robots: night.robots.map((r) => ({ ref: r.id })) } }],
      },
      {
        summary: 'Robots 1 and 2 clear aisle H.',
        steps: [{ verb: 'clear_aisle', args: { aisle: { ref: 'aisle-h' }, robots: 2 } }],
      },
    ];
    const verifyRows = plans.map((plan) => {
      verify(igorDomain, night, plan, { grants: new Set(), seed: 1 });
      const t0 = performance.now();
      const v = verify(igorDomain, night, plan, { grants: new Set(), seed: 1 });
      const dt = performance.now() - t0;
      const detail = v.status === 'rejected' ? v.violations.map((x) => x.rule).join(',') : '';
      return `${plan.summary.padEnd(30)} ${v.status} ${detail}  ${ms(dt)}`;
    });

    console.log(
      [
        `planner bench: ${cases.length} requests x ${ROUNDS} rounds on fulfilment (after 1 warm-up round)`,
        ...rows,
        `per plan: p50 ${ms(p50)}, p95 ${ms(p95)}, max ${ms(max)}`,
        'verify (bind + plan + S1-S8):',
        ...verifyRows,
      ].join('\n'),
    );
    expect(p95).toBeLessThanOrEqual(200);
    expect(max).toBeLessThanOrEqual(400);
  });
});
