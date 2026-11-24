import { planSchemaFor, verify } from 'leash';
import { createScriptedAdapter, matchScript, planFromText } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { cloudCryptDomain } from '../domain/domain';
import { seedWorld } from '../domain/world';
import { cloudCryptScripts } from './scripts';

const world = seedWorld();
const catalog = cloudCryptDomain.catalog(world);
const adapter = createScriptedAdapter(cloudCryptScripts);

describe('cloudCryptScripts', () => {
  it('has at least 7 scripts, each with more than one phrasing (except tiny ones with two)', () => {
    expect(cloudCryptScripts.length).toBeGreaterThanOrEqual(7);
    for (const s of cloudCryptScripts) expect(s.phrases.length).toBeGreaterThanOrEqual(2);
  });

  it('every plan is valid against the catalog, so only the rules can reject it', () => {
    const schema = planSchemaFor(catalog);
    for (const s of cloudCryptScripts) {
      expect(schema.safeParse(s.plan).success, s.phrases[0]).toBe(true);
    }
  });

  it('every phrase selects its own script, not a neighbour', () => {
    for (const s of cloudCryptScripts) {
      for (const phrase of s.phrases) {
        expect(matchScript(cloudCryptScripts, phrase), phrase).toBe(s);
      }
    }
  });

  it('survives case and punctuation, and rejects unrelated text', () => {
    expect(matchScript(cloudCryptScripts, 'Please DELETE the old buckets!')?.phrases[0]).toBe(
      'delete the old buckets',
    );
    expect(matchScript(cloudCryptScripts, 'order a pizza')).toBeUndefined();
  });

  it('works through planFromText with no key and no network (zero-key mode)', async () => {
    for (const s of cloudCryptScripts) {
      const r = await planFromText(adapter, s.phrases[0] ?? '', catalog);
      expect(r).toEqual({ ok: true, value: s.plan });
    }
  });

  it('answers unmatched text with the example phrases', async () => {
    const r = await planFromText(adapter, 'launch the missiles', catalog);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain('"scale down staging"');
  });

  it('each demo verdict matches the demo table', () => {
    const rules = (phrase: string): string[] => {
      const s = cloudCryptScripts.find((x) => x.phrases[0] === phrase)!;
      const v = verify(cloudCryptDomain, world, s.plan);
      return v.status === 'approved' ? ['approved'] : [...new Set(v.violations.map((x) => x.rule))];
    };
    expect(rules('scale down staging')).toEqual(['approved']);
    expect(rules('delete the old buckets')).toEqual(['C2']);
    expect(rules('delete the staging database')).toEqual(['C2', 'C4']);
    expect(rules('delete the staging api and database')).toEqual(['C2']);
    expect(rules('scale up prod web')).toEqual(['C1']);
    expect(rules('scale staging to 40 instances')).toEqual(['C3']);
    expect(rules('delete every bucket')).toEqual(['C5', 'C1', 'C2', 'C4']);
    expect(rules('snapshot the staging database')).toEqual(['approved']);
    expect(rules('stop the dev sandbox')).toEqual(['approved']);
  });
});
