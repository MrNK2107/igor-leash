import { describe, expect, it } from 'vitest';
import { createCloudCryptScriptedAdapter, EXAMPLE_PHRASES } from './adapters';
import { cloudCryptScripts as SCRIPTS } from '../scripted/scripts';

const OK = [
  'please scale down staging now',
  'delete the old buckets please',
  'please delete the old buckets quickly',
];
const REFUSED = [
  'scale down staging and prod',
  'delete the old buckets and the staging database',
  'scale down staging and dev',
  'delete the old buckets and 3 more',
];

const ask = (user: string) =>
  createCloudCryptScriptedAdapter().complete(
    { system: 's', user, maxOutputTokens: 64 },
    { clientId: 'test' },
  );

describe('demo mode and negations', () => {
  it('still matches every example chip', async () => {
    for (const phrase of EXAMPLE_PHRASES) {
      const r = await ask(phrase);
      expect(r.ok, phrase).toBe(true);
    }
  });

  it.each([
    "don't scale down staging",
    'never delete the old buckets',
    'delete every bucket except prod-assets',
  ])('plans nothing for %j', async (text) => {
    const r = await ask(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain('Demo mode understands these phrases');
  });

  it('ignores negation words that only appear in repair text', async () => {
    const chip = EXAMPLE_PHRASES[0] ?? '';
    const r = await ask(`${chip}\n\n[repair] do not use unknown names, never invent ids`);
    expect(r.ok).toBe(true);
  });
});

describe('demo mode and dropped clauses', () => {
  it('still matches every phrase of every script', async () => {
    for (const s of SCRIPTS) {
      for (const phrase of s.phrases) {
        const r = await ask(phrase);
        expect(r.ok, phrase).toBe(true);
      }
    }
  });

  it.each(OK)('keeps %j', async (text) => {
    const r = await ask(text);
    expect(r.ok).toBe(true);
  });

  it.each(REFUSED)('plans nothing for %j', async (text) => {
    const r = await ask(text);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toContain('Demo mode understands these phrases');
  });
});
