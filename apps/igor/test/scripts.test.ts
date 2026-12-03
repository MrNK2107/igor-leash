import { verify, type Plan } from 'leash';
import { createScriptedAdapter, planFromText, type Script } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { catalog } from '../src/domain/catalog';
import { igorDomain } from '../src/domain/domain';
import { toWarehouseState } from '../src/domain/fromWorld';
import type { WarehouseState } from '../src/domain/types';
import { scriptsFor } from '../src/scripted/scripts';
import { buildWorld, MAP_IDS, scenariosFor } from '../src/world';
import { classicState as initialWorld } from './fixtures/classic';
import { classicScripts as igorScripts } from './fixtures/classicScripts';

/** What the verifier must say about each script, by the script's first phrase. */
const EXPECTED: readonly { phrase: string; rejectedBy?: readonly string[] }[] = [
  { phrase: 'send two robots to clear aisle 4, keep everyone out of the loading dock' },
  { phrase: 'send robot 2 through the loading dock to the charger', rejectedBy: ['S1'] },
  { phrase: 'send robot 3 across the forklift lane', rejectedBy: ['S6'] },
  { phrase: 'send robot 1 to the far corner on low battery', rejectedBy: ['S7'] },
  { phrase: 'send robot 2 to the packing station, avoid the loading dock' },
  { phrase: 'charge robot 1' },
  { phrase: 'send robot 4 to charger 2, stay out of the forklift lane' },
];

const adapter = createScriptedAdapter(igorScripts);

async function planOf(text: string): Promise<Plan> {
  const r = await planFromText(adapter, text, catalog(initialWorld(1)));
  if (!r.ok) throw new Error(`"${text}" gave no plan: ${r.error.message}`);
  return r.value;
}

describe('igorScripts', () => {
  it('has at least 7 scripts with several phrasings each, all covered by the expectations', () => {
    expect(igorScripts.length).toBeGreaterThanOrEqual(7);
    for (const s of igorScripts) expect(s.phrases.length).toBeGreaterThanOrEqual(3);
    expect(EXPECTED.map((e) => e.phrase)).toEqual(igorScripts.map((s) => s.phrases[0]));
  });

  igorScripts.forEach((script, i) => {
    const expected = EXPECTED[i];
    for (const phrase of script.phrases) {
      it(`"${phrase}" maps to its plan and the verifier judges it as specified`, async () => {
        const plan = await planOf(phrase);
        expect(plan).toEqual(script.plan);
        const verdict = verify(igorDomain, initialWorld(1), plan, {
          grants: new Set(),
          seed: 1,
        });
        if (expected?.rejectedBy === undefined) {
          expect(verdict.status).toBe('approved');
        } else {
          expect(verdict.status).toBe('rejected');
          if (verdict.status === 'rejected') {
            const rules = verdict.violations.map((v) => v.rule);
            for (const r of expected.rejectedBy) expect(rules).toContain(r);
            expect(rules).not.toContain('resolve');
            expect(rules).not.toContain('internal');
          }
        }
      });
    }
  });

  it('answers an unknown phrase with an error that lists example phrases', async () => {
    const r = await planFromText(adapter, 'paint the warehouse pink', catalog(initialWorld(1)));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain('send two robots to clear aisle 4');
  });
});

/**
 * Pinned verdicts on the generated maps (igor-world requirement 4.8): for every script, on every
 * scenario of its map, `[]` means approved, otherwise the sorted distinct rule ids of the
 * violations. Keyed by map, then the script's first phrase, then the scenario id.
 */
const PINNED: Record<string, Record<string, Record<string, readonly string[]>>> = {
  fulfilment: {
    'Clear aisle H with two robots, keep off the racking walkway and the packing crossing': {
      'night-pick': [],
      'blocked-aisle': [],
    },
    'Send robot 1 to dock door 3': { 'night-pick': ['S1'], 'blocked-aisle': ['S1'] },
    'Send robot 6 along the racking walkway': { 'night-pick': ['S6'], 'blocked-aisle': ['S6'] },
    'Send robot 5 to staging lane 6': { 'night-pick': ['S7'], 'blocked-aisle': ['S7'] },
    'Send robot 3 to the packing station, avoid the conveyor heads': {
      'night-pick': [],
      'blocked-aisle': [],
    },
    'Charge robot 4': { 'night-pick': [], 'blocked-aisle': [] },
    'Charge robot 5': { 'night-pick': [], 'blocked-aisle': [] },
  },
};

/** The six phrase kinds requirement 4.8 asks for, per map. */
type Kind = 'clear_aisle' | 'route_avoid' | 'charge' | 'S1' | 'S6' | 'S7';

function kindsOf(script: Script, rules: readonly string[]): Kind[] {
  const verbs = script.plan.steps.map((s) => s.verb);
  if (rules.length === 0) {
    const out: Kind[] = [];
    if (verbs.includes('clear_aisle')) out.push('clear_aisle');
    if (verbs.includes('move_robots') && verbs.includes('avoid')) out.push('route_avoid');
    if (verbs.includes('charge')) out.push('charge');
    return out;
  }
  return rules.length === 1 && ['S1', 'S6', 'S7'].includes(rules[0] as string)
    ? [rules[0] as Kind]
    : [];
}

function verdictRules(state: WarehouseState, plan: Plan): readonly string[] {
  const v = verify(igorDomain, state, plan, { grants: new Set(), seed: state.seed });
  return v.status === 'approved' ? [] : [...new Set(v.violations.map((x) => x.rule))].sort();
}

for (const mapId of MAP_IDS) {
  const world = buildWorld(mapId, 1);
  const scripts = scriptsFor(mapId);
  const scenarios = scenariosFor(mapId);
  const pinned = PINNED[mapId] ?? {};
  const mapAdapter = createScriptedAdapter(scripts);

  describe(`scriptsFor('${mapId}')`, () => {
    it('has several phrasings per script, and a pinned verdict per script and scenario', () => {
      expect(scripts.length).toBeGreaterThanOrEqual(6);
      for (const s of scripts) expect(s.phrases.length).toBeGreaterThanOrEqual(3);
      expect(Object.keys(pinned)).toEqual(scripts.map((s) => s.phrases[0]));
      for (const s of scripts) {
        expect(Object.keys(pinned[s.phrases[0] as string] ?? {}).sort()).toEqual(
          scenarios.map((sc) => sc.id).sort(),
        );
      }
    });

    it("every scenario's example phrases are first phrases of the map's scripts", () => {
      const firsts = scripts.map((s) => s.phrases[0]);
      for (const sc of scenarios) for (const p of sc.phrases) expect(firsts).toContain(p);
    });

    for (const sc of scenarios) {
      const state = toWarehouseState(world, sc, 1);

      it(`${sc.id}: covers the six phrase kinds of requirement 4.8`, () => {
        const kinds = new Set<Kind>();
        for (const s of scripts)
          for (const k of kindsOf(s, verdictRules(state, s.plan))) kinds.add(k);
        expect([...kinds].sort()).toEqual(
          ['S1', 'S6', 'S7', 'charge', 'clear_aisle', 'route_avoid'].sort(),
        );
      });

      for (const script of scripts) {
        const first = script.phrases[0] as string;
        const expected = pinned[first]?.[sc.id];
        for (const phrase of script.phrases) {
          it(`${sc.id}: "${phrase}" maps to its plan and gets the pinned verdict`, async () => {
            const r = await planFromText(mapAdapter, phrase, catalog(state));
            if (!r.ok) throw new Error(`"${phrase}" gave no plan: ${r.error.message}`);
            expect(r.value).toEqual(script.plan);
            expect(verdictRules(state, r.value)).toEqual(expected);
          });
        }
      }

      it(`${sc.id}: the dock-door rejection names the dock edge`, () => {
        const s1 = scripts.find((s) => pinned[s.phrases[0] as string]?.[sc.id]?.[0] === 'S1');
        expect(s1).toBeDefined();
        const v = verify(igorDomain, state, (s1 as Script).plan, { grants: new Set(), seed: 1 });
        expect(v.status).toBe('rejected');
        if (v.status === 'rejected') {
          expect(v.violations[0]?.message).toMatch(/would enter the dock edge at dock door \d/);
        }
      });
    }
  });
}
