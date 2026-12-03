import { describe, expect, it } from 'vitest';
import { countTasks, deriveTasks, openPallets, statusAt, type Task } from './tasks';
import { CHIPS, newStore } from './testing';

async function approved(phrase: string) {
  const store = newStore();
  await store.getState().submit(phrase);
  const p = store.getState().playback;
  if (p === null || p.ticks === undefined) throw new Error('the plan was not approved');
  return { store, frames: p.frames, ticks: p.ticks };
}

describe('deriveTasks: clear aisle H with two robots', () => {
  it('gives each robot pick/deliver pairs and a return, in plan order', async () => {
    const { frames, ticks } = await approved(CHIPS.headline);
    const tasks = deriveTasks(frames, ticks);
    expect(frames.length - 1).toBe(ticks.length);
    const robots = [...new Set(tasks.map((t) => t.robot))];
    expect(robots).toHaveLength(2);
    // aisle H holds two pallets: 2 robots x (pick, deliver, return)
    expect(tasks.map((t) => t.kind).sort()).toEqual([
      'deliver',
      'deliver',
      'pick',
      'pick',
      'return',
      'return',
    ]);
    for (const robot of robots) {
      const mine = tasks.filter((t) => t.robot === robot);
      const kinds = mine.map((t) => t.kind);
      const pairs = (kinds.length - 1) / 2;
      expect(Number.isInteger(pairs) && pairs >= 1).toBe(true);
      expect(kinds).toEqual([
        ...Array.from({ length: pairs }, () => ['pick', 'deliver']).flat(),
        'return',
      ]);
      expect(mine[0]?.title).toMatch(/^Pick up a pallet at aisle H$/);
      expect(mine[1]?.title).toBe('Deliver the pallet to the packing station');
      expect(mine[kinds.length - 1]?.title).toMatch(/^Return to /);
    }
    // legs of one robot follow each other
    for (const robot of robots) {
      const mine = tasks.filter((t) => t.robot === robot);
      mine.forEach((t, i) => {
        expect(t.readyTick).toBe(i === 0 ? 0 : mine[i - 1]?.endTick);
        expect(t.endTick).toBeGreaterThanOrEqual(t.startTick);
      });
    }
  });

  it('flips status at the tick the robot reaches the goal', async () => {
    const { frames, ticks } = await approved(CHIPS.headline);
    const tasks = deriveTasks(frames, ticks);
    const robot = tasks[0]?.robot ?? '';
    const mine = tasks.filter((t) => t.robot === robot);
    const [pick, deliver] = mine as [Task, Task];
    expect(statusAt(pick, 0)).toBe('active');
    expect(statusAt(deliver, 0)).toBe('queued');
    expect(statusAt(pick, pick.endTick - 1)).toBe('active');
    expect(statusAt(pick, pick.endTick)).toBe('done');
    expect(statusAt(deliver, pick.endTick)).toBe('active');
    expect(statusAt(deliver, deliver.endTick)).toBe('done');
    // the robot really holds the pallet on the pick's end tick and not before
    expect(frames[pick.endTick - 1]?.robots.find((r) => r.id === robot)?.carrying).toBe(false);
    expect(frames[pick.endTick]?.robots.find((r) => r.id === robot)?.carrying).toBe(true);
    expect(frames[deliver.endTick]?.robots.find((r) => r.id === robot)?.carrying).toBe(false);
    const last = frames.length - 1;
    expect(countTasks(tasks, last)).toEqual({ queued: 0, active: 0, done: tasks.length });
    const start = countTasks(tasks, 0);
    expect(start.done).toBe(0);
    expect(start.active).toBe(2);
  });

  it('counts pallets still open per aisle as playback delivers them', async () => {
    const { frames } = await approved(CHIPS.headline);
    const first = frames[0];
    const last = frames[frames.length - 1];
    if (first === undefined || last === undefined) throw new Error('no frames');
    const before = openPallets(first);
    const after = openPallets(last);
    expect(before.find((a) => a.label === 'aisle H')?.pallets ?? 0).toBeGreaterThan(0);
    expect(after.find((a) => a.label === 'aisle H')).toBeUndefined();
    expect(before.every((a) => a.pallets > 0)).toBe(true);
  });
});

describe('deriveTasks: other plans', () => {
  it('a move to a place is one "go" task; charging is one "charge" task', async () => {
    const dock = await approved(CHIPS.packing);
    const go = deriveTasks(dock.frames, dock.ticks);
    expect(go.map((t) => t.kind)).toEqual(['go']);
    expect(go[0]?.title).toMatch(/^Go to /);
    const charge = await approved(CHIPS.charge);
    const c = deriveTasks(charge.frames, charge.ticks);
    expect(c.map((t) => t.kind)).toEqual(['charge']);
    expect(c[0]?.title).toMatch(/^Charge at charger \d$/);
  });

  it('no ticks, no tasks', () => {
    expect(deriveTasks([], [])).toEqual([]);
  });
});
