import { planSchemaFor, type PlanStep } from 'leash';
import { describe, expect, it } from 'vitest';
import { bindStep } from '../src/domain/bind';
import { catalog } from '../src/domain/catalog';
import { classicState as initialWorld } from './fixtures/classic';

const state = initialWorld(1);
const ref = (name: string) => ({ ref: name });
const step = (verb: string, args: PlanStep['args']): PlanStep => ({ verb, args });

describe('catalog', () => {
  const cat = catalog(state);

  it('has exactly the four verbs', () => {
    expect(Object.keys(cat.verbs).sort()).toEqual([
      'avoid',
      'charge',
      'clear_aisle',
      'move_robots',
    ]);
  });

  it('names robots, aisles, zones and places', () => {
    expect(cat.entities['robot']?.map((e) => e.name)).toEqual([
      'robot-1',
      'robot-2',
      'robot-3',
      'robot-4',
    ]);
    expect(cat.entities['aisle']).toHaveLength(6);
    expect(cat.entities['zone']?.map((e) => e.name)).toEqual([
      'loading-dock',
      'forklift-lane',
      'slick-floor',
    ]);
    expect(cat.entities['place']?.map((e) => e.name)).toContain('packing-station');
  });

  it('never leaks coordinates into summaries', () => {
    const text = JSON.stringify(cat);
    expect(text).not.toMatch(/\(\d+, ?\d+\)/);
  });

  it('feeds planSchemaFor: unknown names and coordinates fail to parse', () => {
    const schema = planSchemaFor(cat);
    const good = {
      summary: 's',
      steps: [step('move_robots', { robots: [ref('robot-1')], to: ref('charger-1') })],
    };
    expect(schema.safeParse(good).success).toBe(true);
    const bad = {
      summary: 's',
      steps: [step('move_robots', { robots: [ref('robot-9')], to: ref('charger-1') })],
    };
    expect(schema.safeParse(bad).success).toBe(false);
    const coords = {
      summary: 's',
      steps: [step('move_robots', { robots: [ref('robot-1')], to: { x: 1, y: 2 } as never })],
    };
    expect(schema.safeParse(coords).success).toBe(false);
  });
});

describe('bindStep: resolve violations (spec requirement 5)', () => {
  it('binds a good move_robots step, deduplicating and keeping warehouse order', () => {
    const r = bindStep(
      step('move_robots', {
        robots: [ref('robot-3'), ref('robot-2'), ref('robot-3')],
        to: ref('charger-2'),
      }),
      0,
      state,
    );
    expect(r.ok).toBe(true);
    if (r.ok && r.value.verb === 'move_robots') {
      expect(r.value.robots.map((x) => x.id)).toEqual(['robot-2', 'robot-3']);
      expect(r.value.place.name).toBe('charger-2');
    }
  });

  it('rejects a request for 5 robots when 4 exist', () => {
    const r = bindStep(step('clear_aisle', { aisle: ref('aisle-4'), robots: 5 }), 2, state);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toHaveLength(1);
      expect(r.error[0]).toMatchObject({
        rule: 'resolve',
        step: 2,
        message: 'You asked for 5 robots, but only 4 exist.',
      });
    }
  });

  it('rejects an unknown aisle and lists the known ones', () => {
    const r = bindStep(step('clear_aisle', { aisle: ref('aisle-9'), robots: 2 }), 0, state);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error[0]?.rule).toBe('resolve');
      expect(r.error[0]?.subject).toBe('aisle-9');
      expect(r.error[0]?.message).toContain('There is no aisle called "aisle-9"');
      expect(r.error[0]?.message).toContain('aisle-1');
    }
  });

  it('rejects a move_robots step with no destination', () => {
    const r = bindStep(step('move_robots', { robots: [ref('robot-1')] }), 1, state);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error[0]).toMatchObject({ rule: 'resolve', step: 1, subject: 'to' });
      expect(r.error[0]?.message).toBe('Step 2 (move_robots) is missing "to".');
    }
  });

  it('reports every unknown robot and place at once', () => {
    const r = bindStep(
      step('move_robots', { robots: [ref('robot-7'), ref('robot-8')], to: ref('moon') }),
      0,
      state,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.map((v) => v.subject)).toEqual(['robot-7', 'robot-8', 'moon']);
  });

  it('rejects an empty robot list and a non-ref destination', () => {
    expect(bindStep(step('charge', { robots: [] }), 0, state).ok).toBe(false);
    expect(bindStep(step('move_robots', { robots: [ref('robot-1')], to: 3 }), 0, state).ok).toBe(
      false,
    );
    expect(bindStep(step('charge', { robots: 3 }), 0, state).ok).toBe(false);
  });

  it('rejects non-integer, zero and missing robot counts', () => {
    for (const robots of [0, -1, 1.5, 'two']) {
      expect(bindStep(step('clear_aisle', { aisle: ref('aisle-1'), robots }), 0, state).ok).toBe(
        false,
      );
    }
    expect(bindStep(step('clear_aisle', { aisle: ref('aisle-1') }), 0, state).ok).toBe(false);
    expect(bindStep(step('clear_aisle', { robots: 2 }), 0, state).ok).toBe(false);
  });

  it('rejects an unknown zone in avoid, and an unknown verb', () => {
    expect(bindStep(step('avoid', { zones: [ref('bermuda')] }), 0, state).ok).toBe(false);
    const r = bindStep(step('teleport', {}), 3, state);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error[0]).toMatchObject({ rule: 'resolve', step: 3 });
  });

  it('binds avoid and charge', () => {
    const a = bindStep(step('avoid', { zones: [ref('loading-dock')] }), 0, state);
    expect(a.ok && a.value.verb === 'avoid' && a.value.zones[0]?.kind).toBe('no-go');
    const c = bindStep(step('charge', { robots: [ref('robot-1')] }), 0, state);
    expect(c.ok && c.value.verb === 'charge' && c.value.robots).toHaveLength(1);
  });
});
