import { verify, type Plan } from 'leash';
import { createScriptedAdapter, planFromText } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { catalog } from '../src/domain/catalog';
import { igorDomain } from '../src/domain/domain';
import { initialWorld } from '../src/domain/world';
import { igorScripts } from '../src/scripted/scripts';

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
