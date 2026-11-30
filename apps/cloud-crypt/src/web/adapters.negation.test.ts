import { describe, expect, it } from 'vitest';
import { createCloudCryptScriptedAdapter, EXAMPLE_PHRASES } from './adapters';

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
