import { describe, expect, it } from 'vitest';
import { planSchemaFor, type Catalog } from './plan';
import { err, ok } from './result';

const catalog: Catalog = {
  verbs: {
    move: {
      description: 'move robots',
      args: {
        robots: { kind: 'ref', entity: 'robot', many: true },
        to: { kind: 'ref', entity: 'place' },
      },
    },
    speed: {
      description: 'set speed',
      args: {
        level: { kind: 'int', min: 1, max: 3 },
        mode: { kind: 'enum', values: ['slow', 'fast'] },
      },
    },
    nothing: { description: 'no-op', args: {} },
  },
  entities: {
    robot: [
      { name: 'robot-1', summary: 'one' },
      { name: 'robot-2', summary: 'two' },
    ],
    place: [{ name: 'dock', summary: 'loading dock' }],
  },
};
const schema = planSchemaFor(catalog);
const plan = (steps: unknown[]) => ({ summary: 's', steps });

describe('Result helpers', () => {
  it('builds ok and err', () => {
    expect(ok(1)).toEqual({ ok: true, value: 1 });
    expect(err('x')).toEqual({ ok: false, error: 'x' });
  });
});

describe('planSchemaFor', () => {
  it('accepts a valid plan', () => {
    const p = plan([
      {
        verb: 'move',
        args: { robots: [{ ref: 'robot-1' }, { ref: 'robot-2' }], to: { ref: 'dock' } },
      },
      { verb: 'speed', args: { level: 2, mode: 'slow' } },
      { verb: 'nothing', args: {} },
    ]);
    expect(schema.safeParse(p).success).toBe(true);
  });

  it('rejects an unknown verb', () => {
    expect(schema.safeParse(plan([{ verb: 'explode', args: {} }])).success).toBe(false);
  });

  it('rejects an unknown name', () => {
    const p = plan([{ verb: 'move', args: { robots: [{ ref: 'robot-9' }], to: { ref: 'dock' } } }]);
    expect(schema.safeParse(p).success).toBe(false);
  });

  it('rejects an unknown enum value and out-of-range ints', () => {
    expect(
      schema.safeParse(plan([{ verb: 'speed', args: { level: 2, mode: 'warp' } }])).success,
    ).toBe(false);
    expect(
      schema.safeParse(plan([{ verb: 'speed', args: { level: 4, mode: 'slow' } }])).success,
    ).toBe(false);
    expect(
      schema.safeParse(plan([{ verb: 'speed', args: { level: 1.5, mode: 'slow' } }])).success,
    ).toBe(false);
  });

  it('rejects coordinates and bare strings/numbers in a ref position', () => {
    for (const to of [{ x: 3, y: 4 }, 'dock', 7, { ref: 'dock', x: 1 }, { ref: 3 }, null]) {
      const p = plan([{ verb: 'move', args: { robots: [{ ref: 'robot-1' }], to } }]);
      expect(schema.safeParse(p).success).toBe(false);
    }
  });

  it('rejects extra keys on the plan, step and args; rejects missing args', () => {
    expect(schema.safeParse({ ...plan([]), x: 1 }).success).toBe(false);
    expect(schema.safeParse(plan([{ verb: 'nothing', args: {}, id: 4 }])).success).toBe(false);
    expect(schema.safeParse(plan([{ verb: 'nothing', args: { y: 1 } }])).success).toBe(false);
    expect(schema.safeParse(plan([{ verb: 'speed', args: { level: 1 } }])).success).toBe(false);
  });

  it('rejects an empty ref list and non-object plans', () => {
    const p = plan([{ verb: 'move', args: { robots: [], to: { ref: 'dock' } } }]);
    expect(schema.safeParse(p).success).toBe(false);
    for (const bad of [null, undefined, 3, 'plan', []])
      expect(schema.safeParse(bad).success).toBe(false);
  });

  it('handles an empty catalog: only the empty plan parses', () => {
    const empty = planSchemaFor({ verbs: {}, entities: {} });
    expect(empty.safeParse(plan([])).success).toBe(true);
    expect(empty.safeParse(plan([{ verb: 'move', args: {} }])).success).toBe(false);
  });

  it('treats an entity with no names as unreferenceable', () => {
    const c: Catalog = {
      verbs: { go: { description: 'g', args: { t: { kind: 'ref', entity: 'ghost' } } } },
      entities: {},
    };
    expect(
      planSchemaFor(c).safeParse(plan([{ verb: 'go', args: { t: { ref: 'a' } } }])).success,
    ).toBe(false);
  });
});
