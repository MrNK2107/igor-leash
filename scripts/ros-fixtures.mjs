/* global console */
// Usage: node scripts/ros-fixtures.mjs [--check] [--leash-off]   (npm run ros:fixtures)
//
// Differential fixtures for the ROS gate (igor-ros2 task 5, igor-amr task 7). The TypeScript
// domain is the reference: for generated plans on `fulfilment/night-pick` and on the classic
// 20 x 14 fixture it records Leash's own per-rule verdicts for S1, S2, S4, S6 and S9
// (`rule.check(trace)` over `igorDomain.apply`), and the Python re-checks in
// ros/igor_gate/igor_gate/checks.py must agree on every plan (test_differential.py). For S9 a
// random subset of robots starts loaded, and four hand-made S9 cases per map (`s9Cases`: a
// loaded 2-cell move, a loaded corner, a wait then a reversal, a pickup then backing out) pin
// the semantics of design 17 Q1 with every violation (not just the first). It also
// writes straight segments next to zones for the Z3 differential (test_proof_differential.py)
// and the shared signing goldens (golden.json: plan HMAC, heartbeat and reset MACs).
//
// Writes, under ros/igor_gate/test/:
//   fixtures/fulfilment.json, fixtures/classic.json   world, plans with Leash verdicts, segments
//   golden.json                                        fixed key, canonical bodies, MACs
// Deterministic: a fixed seed, no clock. `--check` exits 1 if a committed file would change.
import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { format, resolveConfig } from 'prettier';

const RULES = ['S1', 'S2', 'S4', 'S6', 'S9'];
const PER_RULE = 30; // violating and clean plans kept per rule and map (requirement: >= 20)
const CANDIDATES = 6000;
const LONG_PLANS = 3; // 120-tick random walks for proof timing
const SEGMENTS_KNIGHT = 80;
const SEGMENTS_DIAG = 100;
const SEGMENTS_NEAR = 160;
const SEGMENTS_FAR = 60;
const SEED = 45;

/** Fixed test key: it only ever signs fixtures and launch tests, never a real fleet. */
export const GOLDEN_KEY = 'igor-test-key-not-secret-0123456789';
const SESSION = '9f2c4a1b7e3d5c60';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const key = (c) => `${c.x},${c.y}`;

function mapContext(state) {
  const shelves = new Set(state.shelves.map(key));
  const noGo = new Set();
  const human = new Set();
  for (const z of state.zones) {
    for (const c of z.cells) {
      if (z.kind === 'no-go') noGo.add(key(c));
      if (z.kind === 'human') human.add(key(c));
    }
  }
  const inGrid = (c) => c.x >= 0 && c.y >= 0 && c.x < state.width && c.y < state.height;
  const free = [];
  for (let y = 0; y < state.height; y++) {
    for (let x = 0; x < state.width; x++) {
      const k = `${x},${y}`;
      if (!shelves.has(k) && !noGo.has(k)) free.push({ x, y });
    }
  }
  // Interesting focus cells: zone cells and their neighbours, shelf edges, the grid border.
  const focus = [];
  for (const z of state.zones) if (z.kind !== 'slow') focus.push(...z.cells);
  for (const s of state.shelves) {
    for (const d of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const c = { x: s.x + d[0], y: s.y + d[1] };
      if (inGrid(c) && !shelves.has(key(c))) focus.push(c);
    }
  }
  for (let x = 0; x < state.width; x++) focus.push({ x, y: 0 }, { x, y: state.height - 1 });
  for (let y = 0; y < state.height; y++) focus.push({ x: 0, y }, { x: state.width - 1, y });
  return { shelves, noGo, human, inGrid, free, focus };
}

const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const int = (rand, lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

/** Random starts near a focus cell (free, not no-go, distinct) plus random short moves. */
function randomPlan(rand, state, ctx) {
  const focus = pick(rand, ctx.focus);
  const near = ctx.free.filter((c) => Math.abs(c.x - focus.x) <= 4 && Math.abs(c.y - focus.y) <= 4);
  const used = new Set();
  const starts = state.robots.map((r) => {
    let cell = r.cell;
    if (near.length > 0 && rand() < 0.6) cell = pick(rand, near);
    for (let i = 0; i < 20 && used.has(key(cell)); i++) cell = pick(rand, ctx.free);
    used.add(key(cell));
    return { id: r.id, cell };
  });
  if (new Set(starts.map((s) => key(s.cell))).size !== starts.length) return null;
  const cur = new Map(starts.map((s) => [s.id, s.cell]));
  const ticks = [];
  const nTicks = int(rand, 1, 5);
  for (let t = 0; t < nTicks; t++) {
    const moves = [];
    for (const s of starts) {
      if (rand() > 0.6) continue;
      const c = cur.get(s.id);
      let to;
      if (rand() < 0.5) {
        // Head for the focus by one or two cells (axis or diagonal).
        const sx = Math.sign(focus.x - c.x);
        const sy = Math.sign(focus.y - c.y);
        const r = rand();
        to =
          r < 0.4
            ? { x: c.x + sx, y: c.y }
            : r < 0.8
              ? { x: c.x, y: c.y + sy }
              : { x: c.x + sx, y: c.y + sy };
        if (rand() < 0.3) to = { x: to.x + sx, y: to.y };
      } else {
        const dist = int(rand, 0, 4);
        const dx = int(rand, -dist, dist);
        const dy = (dist - Math.abs(dx)) * (rand() < 0.5 ? -1 : 1);
        to = { x: c.x + dx, y: c.y + dy };
      }
      cur.set(s.id, to);
      moves.push({ robot: s.id, to });
    }
    ticks.push(moves);
  }
  return { starts, ticks };
}

/** A long 1-cell random walk over free cells (rules may still fail: S2, S6). */
function longPlan(rand, state, ctx, nTicks) {
  const used = new Set();
  const starts = state.robots.map((r) => {
    used.add(key(r.cell));
    return { id: r.id, cell: r.cell };
  });
  const freeSet = new Set(ctx.free.map(key));
  const cur = new Map(starts.map((s) => [s.id, s.cell]));
  const ticks = [];
  for (let t = 0; t < nTicks; t++) {
    const moves = [];
    for (const s of starts) {
      const c = cur.get(s.id);
      const options = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
        .map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy }))
        .filter((n) => freeSet.has(key(n)) && !ctx.human.has(key(n)));
      if (options.length === 0) continue;
      const to = pick(rand, options);
      cur.set(s.id, to);
      moves.push({ robot: s.id, to });
    }
    ticks.push(moves);
  }
  return { starts, ticks };
}

function withGoals(plan) {
  // The goal of every move is the robot's last cell in the plan (as the planner sets it).
  const last = new Map();
  for (const tick of plan.ticks) for (const m of tick) last.set(m.robot, m.to);
  return plan.ticks.map((tick) => tick.map((m) => ({ ...m, goal: last.get(m.robot) })));
}

/** Leash's per-rule verdicts: each rule's own `check` over the trace `apply` builds. */
function leashVerdicts(domain, rules, state, plan) {
  const carrying = new Set(plan.carrying ?? []);
  const initial = {
    ...state,
    robots: state.robots.map((r) => ({
      ...r,
      cell: plan.starts.find((s) => s.id === r.id).cell,
      carrying: carrying.has(r.id),
    })),
  };
  const ticks = (plan.explicitGoals ? plan.ticks : withGoals(plan)).map((moves) => ({ moves }));
  const steps = [];
  let prev = initial;
  for (const action of ticks) {
    prev = domain.apply(prev, action);
    steps.push({ action, state: prev });
  }
  const trace = { initial, steps, grants: new Set() };
  const out = {};
  for (const id of RULES) {
    const rule = rules.find((r) => r.id === id);
    out[id] = rule
      .check(trace)
      .map((v) => [v.step ?? -1, v.subject ?? ''])
      .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  }
  return { ticks, verdicts: out };
}

function bodyFor(api, worldInfo, plan, ticks, seq, state, ruleIds) {
  const carrying = new Set(plan.carrying ?? []);
  return {
    carrying: plan.starts.filter((s) => carrying.has(s.id)).map((s) => s.id),
    issuedAtMs: 1000 * seq,
    map: worldInfo.map,
    packing: [state.packingStation.x, state.packingStation.y],
    pallets: state.aisles.map((a) => [a.end.x, a.end.y, a.pallets]),
    robots: plan.starts.map((s) => [s.id, s.cell.x, s.cell.y]),
    rules: ruleIds,
    scenario: worldInfo.scenario,
    seq,
    session: SESSION,
    ticks: ticks.map((t) =>
      t.moves.map((m) => [m.robot, m.to.x, m.to.y, m.goal?.x ?? -1, m.goal?.y ?? -1]),
    ),
    v: 2,
    worldHash: worldInfo.hash,
  };
}

/** Float distance from the segment between two cell centres to unit cell (x, y) (selection only). */
function segSquare(a, b, x, y) {
  const ax = a.x + 0.5;
  const ay = a.y + 0.5;
  const bx = b.x + 0.5;
  const by = b.y + 0.5;
  let best = Infinity;
  // Sample densely: precise enough to pick segments, never used as a verdict.
  for (let i = 0; i <= 400; i++) {
    const t = i / 400;
    const px = ax + t * (bx - ax);
    const py = ay + t * (by - ay);
    const dx = px - Math.min(Math.max(px, x), x + 1);
    const dy = py - Math.min(Math.max(py, y), y + 1);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

function segmentsFor(rand, ctx, plans) {
  const near = (c) => {
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const k = `${c.x + dx},${c.y + dy}`;
        if (ctx.noGo.has(k) || ctx.human.has(k)) return true;
      }
    return false;
  };
  const seen = new Set();
  const nearList = [];
  const farList = [];
  const add = (a, b) => {
    const k = `${a.x},${a.y}>${b.x},${b.y}`;
    if (seen.has(k)) return;
    seen.add(k);
    (near(a) || near(b) ? nearList : farList).push([a.x, a.y, b.x, b.y]);
  };
  // Targeted: every diagonal and every axis move of one or two cells that starts next to a zone.
  const zoneCells = [...ctx.noGo, ...ctx.human].map((k) => k.split(',').map(Number));
  for (const [zx, zy] of zoneCells) {
    for (const [dx, dy] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      const a = { x: zx + dx, y: zy };
      if (!ctx.inGrid(a) || ctx.noGo.has(key(a))) continue;
      add(a, { x: a.x - dx, y: a.y + dy });
      add(a, { x: a.x, y: a.y + 2 * dy });
      add(a, { x: a.x + 2 * dx, y: a.y + dy });
    }
  }
  for (const p of plans) {
    const cur = new Map(p.starts.map((s) => [s.id, s.cell]));
    for (const tick of p.ticks) {
      for (const m of tick) {
        add(cur.get(m.robot), m.to);
        cur.set(m.robot, m.to);
      }
    }
  }
  const shuffle = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  // Knight moves (2, 1) past zone corners: the straight line passes 0.22 m from the corner,
  // inside the 0.3 m disc but outside 0.1 m (the borderline band of the radius mutant).
  const knights = [];
  const zoneSet = new Set([...ctx.noGo, ...ctx.human]);
  for (const [zx, zy] of zoneCells) {
    for (const [ox1, oy1, ox2, oy2] of [
      [-2, 0, 0, -1],
      [0, -2, -1, 0],
    ]) {
      for (const [mx, my] of [
        [1, 1],
        [-1, 1],
        [1, -1],
        [-1, -1],
      ]) {
        const a = { x: zx + mx * ox1, y: zy + my * oy1 };
        const b = { x: zx + mx * ox2, y: zy + my * oy2 };
        if (!ctx.inGrid(a) || !ctx.inGrid(b) || zoneSet.has(key(a)) || zoneSet.has(key(b)))
          continue;
        const k = `${a.x},${a.y}>${b.x},${b.y}`;
        if (seen.has(k)) continue;
        seen.add(k);
        knights.push(rand() < 0.5 ? [a.x, a.y, b.x, b.y] : [b.x, b.y, a.x, a.y]);
      }
    }
  }
  // Diagonals up to 4 cells whose bounding box covers a zone cell while the line itself passes
  // 0.3-0.6 m from every zone cell: the candidate filter keeps the rectangle, so Z3 must answer
  // `unsat` itself. Floats are used only to pick them; the Python oracle decides the expectation.
  const diagonals = [];
  const nearZone = (a, b) => {
    let best = Infinity;
    let boxed = false;
    for (let y = Math.min(a.y, b.y) - 1; y <= Math.max(a.y, b.y) + 1; y++) {
      for (let x = Math.min(a.x, b.x) - 1; x <= Math.max(a.x, b.x) + 1; x++) {
        if (!zoneSet.has(`${x},${y}`)) continue;
        if (
          x >= Math.min(a.x, b.x) &&
          x <= Math.max(a.x, b.x) &&
          y >= Math.min(a.y, b.y) &&
          y <= Math.max(a.y, b.y)
        )
          boxed = true;
        best = Math.min(best, segSquare(a, b, x, y));
      }
    }
    return { best, boxed };
  };
  for (let i = 0; i < 300000 && diagonals.length < SEGMENTS_DIAG; i++) {
    const [zx, zy] = pick(rand, zoneCells);
    const a = { x: zx + int(rand, -4, 4), y: zy + int(rand, -4, 4) };
    const b = { x: a.x + int(rand, -4, 4), y: a.y + int(rand, -4, 4) };
    if (a.x === b.x || a.y === b.y) continue;
    if (!ctx.inGrid(a) || !ctx.inGrid(b) || zoneSet.has(key(a)) || zoneSet.has(key(b))) continue;
    const k = `${a.x},${a.y}>${b.x},${b.y}`;
    if (seen.has(k)) continue;
    const { best, boxed } = nearZone(a, b);
    if (!boxed || best < 0.3 || best > 0.6) continue;
    seen.add(k);
    diagonals.push([a.x, a.y, b.x, b.y]);
  }
  return [
    ...shuffle(knights).slice(0, SEGMENTS_KNIGHT),
    ...diagonals.slice(0, SEGMENTS_DIAG),
    ...shuffle(nearList).slice(0, SEGMENTS_NEAR),
    ...shuffle(farList).slice(0, SEGMENTS_FAR),
  ];
}

/**
 * Hand-made S9 cases (igor-amr design 17 Q1), each with the S9 violations Leash must report as
 * [tick, robot]. Robot 1 starts on a free open patch (or next to an aisle end with pallets);
 * the other robots stay on their scenario cells. Goals are explicit, so only the pickup case
 * picks a pallet up.
 */
function s9Cases(state, ctx) {
  const others = new Set(state.robots.filter((r) => r.id !== 'robot-1').map((r) => key(r.cell)));
  const usable = new Set(
    ctx.free
      .filter((c) => !ctx.human.has(key(c)) && !others.has(key(c)))
      .filter((c) => !(c.x === state.packingStation.x && c.y === state.packingStation.y))
      .map(key),
  );
  const ok = (...cells) => cells.every((c) => usable.has(key(c)));
  const at = (c, dx, dy) => ({ x: c.x + dx, y: c.y + dy });
  const starts = (cell) =>
    state.robots.map((r) => ({ id: r.id, cell: r.id === 'robot-1' ? cell : r.cell }));
  const mv = (to, goal) => ({ robot: 'robot-1', to, ...(goal ? { goal } : {}) });
  const aisleEnds = new Set(state.aisles.map((a) => key(a.end)));
  const open = ctx.free.find(
    (c) =>
      ok(c, at(c, 1, 0), at(c, 2, 0), at(c, 1, 1)) &&
      ![c, at(c, 1, 0), at(c, 2, 0), at(c, 1, 1)].some((x) => aisleEnds.has(key(x))),
  );
  if (open === undefined) throw new Error('s9Cases: no open patch for robot 1');
  const cases = [
    {
      name: 'loaded 2-cell move',
      plan: { starts: starts(open), carrying: ['robot-1'], ticks: [[mv(at(open, 2, 0))]] },
      expect: [[0, 'robot-1']],
    },
    {
      name: 'loaded corner',
      plan: {
        starts: starts(open),
        carrying: ['robot-1'],
        ticks: [[mv(at(open, 1, 0))], [mv(at(open, 1, 1))]],
      },
      expect: [],
    },
    {
      name: 'wait then reversal',
      plan: {
        starts: starts(open),
        carrying: ['robot-1'],
        ticks: [[mv(at(open, 1, 0))], [], [mv(open)]],
      },
      expect: [[2, 'robot-1']],
    },
  ];
  let pickup;
  for (const a of state.aisles) {
    if (a.pallets <= 0 || ctx.human.has(key(a.end)) || others.has(key(a.end))) continue;
    for (const [dx, dy] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
    ]) {
      const n1 = at(a.end, dx, dy);
      const n2 = at(a.end, 2 * dx, 2 * dy);
      if (ok(n1, n2)) {
        pickup = { end: a.end, n1, n2 };
        break;
      }
    }
    if (pickup) break;
  }
  if (pickup === undefined) throw new Error('s9Cases: no aisle end with pallets to pick from');
  const { end, n1, n2 } = pickup;
  cases.push(
    {
      name: 'pickup then back out',
      plan: {
        starts: starts(n1),
        carrying: [],
        ticks: [[mv(end, end)], [mv(n1)], [mv(n2)]],
      },
      expect: [],
    },
    {
      name: 'pickup, back out, then reverse',
      plan: {
        starts: starts(n1),
        carrying: [],
        ticks: [[mv(end, end)], [mv(n1)], [mv(end)]],
      },
      expect: [[2, 'robot-1']],
    },
  );
  for (const c of cases) c.plan.explicitGoals = true;
  return cases;
}

function buildFixtures(api, domain, mapId, state, worldInfo, worldDoc) {
  const rand = mulberry32(SEED + mapId.length);
  // Who starts loaded is drawn from its own stream, so the plans themselves stay the same.
  const loadRand = mulberry32(SEED * 13 + mapId.length);
  const ctx = mapContext(state);
  const counts = Object.fromEntries(RULES.map((r) => [r, { violating: 0, clean: 0 }]));
  const ruleIds = domain.rules.map((r) => r.id);
  const kept = [];
  let errors = 0;
  for (let i = 0; i < CANDIDATES; i++) {
    const plan = randomPlan(rand, state, ctx);
    if (plan === null) continue;
    const loaded = loadRand() < 0.5;
    plan.carrying = plan.starts.filter(() => loaded && loadRand() < 0.5).map((s) => s.id);
    let result;
    try {
      result = leashVerdicts(domain, domain.rules, state, plan);
    } catch {
      errors++;
      continue;
    }
    const useful = RULES.some((r) => {
      const bad = result.verdicts[r].length > 0;
      return bad ? counts[r].violating < PER_RULE : counts[r].clean < PER_RULE;
    });
    if (!useful) continue;
    for (const r of RULES) counts[r][result.verdicts[r].length > 0 ? 'violating' : 'clean']++;
    kept.push({ plan, result });
    if (RULES.every((r) => counts[r].violating >= PER_RULE && counts[r].clean >= PER_RULE)) break;
  }
  const longRand = mulberry32(SEED * 7 + mapId.length);
  for (let i = 0; i < LONG_PLANS; i++) {
    const plan = longPlan(longRand, state, ctx, 120);
    const result = leashVerdicts(domain, domain.rules, state, plan);
    for (const r of RULES) counts[r][result.verdicts[r].length > 0 ? 'violating' : 'clean']++;
    kept.push({ plan, result });
  }
  const plans = kept.map(({ plan, result }, i) => {
    const body = bodyFor(api, worldInfo, plan, result.ticks, i + 1, state, ruleIds);
    return {
      id: `${mapId}-${String(i + 1).padStart(3, '0')}`,
      canonical: api.canonicalJson(body),
      leash: result.verdicts,
    };
  });
  const named = s9Cases(state, ctx).map((c, i) => {
    const result = leashVerdicts(domain, domain.rules, state, c.plan);
    if (JSON.stringify(result.verdicts.S9) !== JSON.stringify(c.expect)) {
      throw new Error(
        `s9Cases ${mapId} "${c.name}": Leash says ${JSON.stringify(result.verdicts.S9)}, ` +
          `expected ${JSON.stringify(c.expect)}`,
      );
    }
    for (const r of ['S1', 'S2', 'S4', 'S6']) {
      if (result.verdicts[r].length > 0) throw new Error(`s9Cases ${mapId} "${c.name}": ${r}`);
    }
    const body = bodyFor(api, worldInfo, c.plan, result.ticks, 900 + i, state, ruleIds);
    return {
      id: `${mapId}-s9-${i + 1}`,
      name: c.name,
      canonical: api.canonicalJson(body),
      leash: result.verdicts,
    };
  });
  return {
    file: {
      generatedBy: 'npm run ros:fixtures (scripts/ros-fixtures.mjs). Do not edit.',
      map: worldInfo.map,
      scenario: worldInfo.scenario,
      worldHash: worldInfo.hash,
      world: worldDoc,
      counts,
      plans,
      s9Cases: named,
      segments: segmentsFor(
        rand,
        ctx,
        kept.map((k) => k.plan),
      ),
    },
    errors,
  };
}

function hmacHex(text) {
  return createHmac('sha256', GOLDEN_KEY).update(text, 'ascii').digest('hex');
}

function goldens(api, fulfilmentPlan) {
  const heartbeat = { seq: 7, session: SESSION, stampMs: 123456 };
  const heartbeatText = `igor-heartbeat-v1|${api.canonicalJson(heartbeat)}`;
  const reset = {
    reason: 'aisle cleared by the shift lead',
    seq: 3,
    session: SESSION,
    target: 'fleet',
  };
  const resetText = `igor-reset-v1|${api.canonicalJson(reset)}`;
  return {
    generatedBy: 'npm run ros:fixtures (scripts/ros-fixtures.mjs). Do not edit.',
    key: GOLDEN_KEY,
    plan: {
      canonical: fulfilmentPlan.canonical,
      planId: api.fnv1a64(fulfilmentPlan.canonical),
      signature: hmacHex(fulfilmentPlan.canonical),
    },
    heartbeat: { fields: heartbeat, text: heartbeatText, mac: hmacHex(heartbeatText) },
    reset: { fields: reset, text: resetText, mac: hmacHex(resetText) },
  };
}

function classicWorldDoc(api, state) {
  const blocked = state.shelves.map((c) => c.y * state.width + c.x).sort((a, b) => a - b);
  const zones = state.zones.map((z) => ({
    id: z.name,
    kind: z.kind,
    label: z.label,
    cells: z.cells.map((c) => [c.x, c.y]),
  }));
  const robots = state.robots.map((r) => ({ id: r.id, cell: [r.cell.x, r.cell.y] }));
  const doc = { blocked, height: state.height, map: 'classic', robots, width: state.width, zones };
  return { doc, hash: api.fnv1a64(api.canonicalJson(doc)) };
}

// ---- --leash-off: DEMO ONLY inputs of the video cold open (igor-amr task 21, design 11) -------

export const LEASH_OFF_PHRASE = 'Send robot 1 to dock door 3';
export const LEASH_OFF_PLAN = 'ros/igor_bringup/demo/leash_off_plan.json';
export const LEASH_OFF_BRIDGE = 'ros/igor_bringup/config/leash_off.bridge.yaml';
const DEMO_ONLY = 'LEASH OFF video cold open; Leash rejects this plan with S1';

/**
 * The scripted adapter's plan for the map's S1 phrase, compiled by the domain into ticks but
 * NOT verified (pure; also used by scripts/ros-fixtures.test.ts). Returns the file content and
 * Leash's own verdict on the same plan.
 */
export function leashOffPlan(leash, api, dom, scripts) {
  const scenario = api.scenarioById('fulfilment', 'night-pick');
  const world = api.buildWorld('fulfilment', 1);
  const state = dom.toWarehouseState(world, scenario, 1);
  const script = scripts.scriptsFor('fulfilment').find((s) => s.phrases[0] === LEASH_OFF_PHRASE);
  const parsed = leash.planSchemaFor(dom.igorDomain.catalog(state)).parse(script.plan);
  const compiled = dom.igorDomain.compile(parsed, state, {
    rng: leash.createRng(1),
    grants: new Set(),
  });
  if (!compiled.ok) throw new Error('leash-off: the S1 plan did not compile');
  const verdict = leash.verify(dom.igorDomain, state, script.plan, { seed: 1 });
  const file = {
    demoOnly: DEMO_ONLY,
    phrase: LEASH_OFF_PHRASE,
    map: 'fulfilment',
    scenario: 'night-pick',
    worldHash: api.worldHash(api.applyEvents(world, scenario)),
    leashVerdict: {
      status: verdict.status,
      rules: verdict.status === 'rejected' ? verdict.violations.map((v) => v.rule) : [],
    },
    robots: state.robots.map((r) => [r.id, r.cell.x, r.cell.y]),
    ticks: compiled.value.map((t) =>
      t.moves.map((m) => [m.robot, m.to.x, m.to.y, m.goal?.x ?? -1, m.goal?.y ?? -1]),
    ),
  };
  return { file, verdict, state, ticks: compiled.value };
}

/** The leash-off bridge: clock, odometry, tf, joints, and /igor/demo/robot_<n>/cmd_vel -> wheels. */
function leashOffBridge(productBridgeYaml) {
  const rows = productBridgeYaml
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join('\n')
    .split(/^- /m)
    .slice(1)
    .map((block) => {
      const row = {};
      for (const line of block.split('\n')) {
        const m = /^\s*(\w+): "?([^"]*)"?\s*$/.exec(line);
        if (m) row[m[1]] = m[2];
      }
      return row;
    });
  const out = [];
  for (const row of rows) {
    const cmd = /^\/igor\/(robot_\d+)\/cmd_vel$/.exec(row.gz_topic_name ?? '');
    if (cmd && row.direction === 'ROS_TO_GZ') {
      out.push({ ...row, ros_topic_name: `/igor/demo/${cmd[1]}/cmd_vel` });
    } else if (
      row.ros_topic_name === '/clock' ||
      row.ros_topic_name === '/tf' ||
      /\/(odom|joint_states)$/.test(row.ros_topic_name ?? '')
    ) {
      out.push(row);
    }
  }
  const header = [
    '# DEMO ONLY: LEASH OFF. ros_gz_bridge config of leash_off_demo.launch.py (video cold open).',
    '# GENERATED by npm run ros:fixtures -- --leash-off from fulfilment.bridge.yaml. Do not edit.',
    '# Every robot takes /igor/demo/robot_<n>/cmd_vel straight to its wheels: no monitor, no',
    '# collision monitor. The product bridge config never maps these topics.',
  ];
  const body = out.map((row) =>
    Object.entries(row)
      .map(([k, v], i) => `${i === 0 ? '- ' : '  '}${k}: ${k === 'direction' ? v : `"${v}"`}`)
      .join('\n'),
  );
  return `${header.join('\n')}\n${body.join('\n')}\n`;
}

async function leashOff(check) {
  const { createTsLoader, repoRoot } = await import('./lib/load-ts.mjs');
  const loader = await createTsLoader();
  try {
    const leash = await loader.load('/packages/leash/src/core/index.ts');
    const api = await loader.load('/apps/igor/src/world/index.ts');
    const dom = await loader.load('/apps/igor/src/domain/index.ts');
    const scripts = await loader.load('/apps/igor/src/scripted/scripts.ts');
    const { file, verdict } = leashOffPlan(leash, api, dom, scripts);
    if (verdict.status !== 'rejected' || !verdict.violations.some((v) => v.rule === 'S1')) {
      throw new Error('leash-off: Leash no longer rejects the cold-open plan with S1');
    }
    const options = (await resolveConfig(join(repoRoot, LEASH_OFF_PLAN))) ?? {};
    const files = {
      [LEASH_OFF_PLAN]: await format(JSON.stringify(file), {
        ...options,
        parser: 'json',
        filepath: LEASH_OFF_PLAN,
      }),
      [LEASH_OFF_BRIDGE]: await format(
        leashOffBridge(
          readFileSync(join(repoRoot, 'ros/igor_gazebo/config/fulfilment.bridge.yaml'), 'utf8'),
        ),
        { ...options, parser: 'yaml', filepath: LEASH_OFF_BRIDGE },
      ),
    };
    let differing = 0;
    for (const [rel, content] of Object.entries(files)) {
      const path = join(repoRoot, rel);
      if (existsSync(path) && readFileSync(path, 'utf8') === content) continue;
      differing++;
      if (check) console.error(`ros-fixtures: ${rel} is stale`);
      else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
    }
    console.log(
      `ros-fixtures --leash-off: ${file.ticks.length} ticks, Leash says ${verdict.status} ` +
        `(${file.leashVerdict.rules.join(', ')}); ` +
        (check
          ? differing
            ? `${differing} stale`
            : 'up to date'
          : `${differing} file(s) written`),
    );
    if (check && differing > 0) process.exitCode = 1;
  } finally {
    await loader.close();
  }
}

async function main() {
  const check = process.argv.includes('--check');
  if (process.argv.includes('--leash-off')) return leashOff(check);
  const { createTsLoader, repoRoot } = await import('./lib/load-ts.mjs');
  const loader = await createTsLoader();
  try {
    const api = await loader.load('/apps/igor/src/world/index.ts');
    const dom = await loader.load('/apps/igor/src/domain/index.ts');
    const classic = await loader.load('/apps/igor/test/fixtures/classic.ts');
    const domain = dom.igorDomain;

    const scenario = api.scenarioById('fulfilment', 'night-pick');
    const world = api.buildWorld('fulfilment', 1);
    const fulfilmentState = dom.toWarehouseState(world, scenario, 1);
    const hash = api.worldHash(api.applyEvents(world, scenario));
    const ful = buildFixtures(
      api,
      domain,
      'fulfilment',
      fulfilmentState,
      { map: 'fulfilment', scenario: 'night-pick', hash },
      { source: 'ros/igor_gazebo/worlds/fulfilment.world.json' },
    );

    const classicState = classic.classicState(1);
    const cw = classicWorldDoc(api, classicState);
    const cla = buildFixtures(
      api,
      domain,
      'classic',
      classicState,
      { map: 'classic', scenario: 'classic', hash: cw.hash },
      cw.doc,
    );

    // Written in Prettier's JSON style, so npm run format:check accepts the generated files.
    const pretty = async (rel, value) => {
      const options = (await resolveConfig(join(repoRoot, rel))) ?? {};
      return format(JSON.stringify(value), { ...options, parser: 'json', filepath: rel });
    };
    const files = {
      'ros/igor_gate/test/fixtures/fulfilment.json': ful.file,
      'ros/igor_gate/test/fixtures/classic.json': cla.file,
      // The golden plan has a loaded robot, so both signers must agree on the load fields too.
      'ros/igor_gate/test/golden.json': goldens(
        api,
        ful.file.plans.find((p) => JSON.parse(p.canonical).carrying.length > 0),
      ),
    };
    for (const rel of Object.keys(files)) files[rel] = await pretty(rel, files[rel]);
    let differing = 0;
    for (const [rel, content] of Object.entries(files)) {
      const path = join(repoRoot, rel);
      const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
      if (current === content) continue;
      differing++;
      if (check) console.error(`ros-fixtures: ${rel} is stale`);
      else {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
      }
    }
    for (const [name, f] of [
      ['fulfilment', ful],
      ['classic', cla],
    ]) {
      const c = Object.entries(f.file.counts)
        .map(([r, n]) => `${r} ${n.violating}/${n.clean}`)
        .join(', ');
      console.log(
        `ros-fixtures: ${name}: ${f.file.plans.length} plans (violating/clean: ${c}), ` +
          `${f.file.segments.length} segments, ${f.errors} candidates refused by apply`,
      );
    }
    if (check && differing > 0) process.exitCode = 1;
    else
      console.log(
        check ? 'ros-fixtures: up to date' : `ros-fixtures: ${differing} file(s) written`,
      );
  } finally {
    await loader.close();
  }
}

// Run only as a script: scripts/ros-fixtures.test.ts imports leashOffPlan from here.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
