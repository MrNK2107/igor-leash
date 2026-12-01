import { describe, expect, it } from 'vitest';
import { createIgorScriptedAdapter, EXAMPLE_PHRASES } from './adapters';
import { igorScripts as SCRIPTS } from '../scripted/scripts';

const OK = [
  'please charge robot 1 now',
  'Charge robot 1, please!',
  'please charge robot 1 quickly',
];
const REFUSED = [
  'charge robot 1 and robot 2',
  'send robot 2 to the charger and robot 3 to packing',
  'charge robot 1 and robot 2 and robot 3',
  'charge robot 1 and the packing station',
];

const ask = (user: string) =>
  createIgorScriptedAdapter().complete(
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
    'send robot 2 to the charger but not through the loading dock',
    'do not clear aisle 4 with two robots and avoid the loading dock',
    'never clear aisle 4 using 2 robots, keep out of the loading dock',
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
