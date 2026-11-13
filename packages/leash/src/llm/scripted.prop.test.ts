import * as fc from 'fast-check';
import { describe, it } from 'vitest';
import { expect } from 'vitest';
import { createScriptedAdapter, type Script } from './scripted';

const scripts: Script[] = [
  { phrases: ['add five to the counter'], plan: { summary: 'a', steps: [] } },
  { phrases: ['reset the main counter', 'zero the counter'], plan: { summary: 'b', steps: [] } },
  { phrases: ['stop'], plan: { summary: 'c', steps: [] } },
];
const text = fc.oneof(
  fc.string({ maxLength: 60 }),
  fc.constantFrom(
    'add five to the counter',
    'ZERO the counter!',
    'stop',
    'stop it',
    'reset the main counter',
  ),
  fc
    .array(fc.constantFrom('add', 'five', 'the', 'counter', 'reset', 'main', 'zero', 'stop', '!'), {
      maxLength: 8,
    })
    .map((w) => w.join(' ')),
);

describe('scripted adapter properties', () => {
  it('same input, same output (deterministic), and it never throws', async () => {
    let answered = 0;
    let unmatched = 0;
    await fc.assert(
      fc.asyncProperty(text, fc.string({ maxLength: 8 }), async (t, client) => {
        const a = createScriptedAdapter(scripts);
        const b = createScriptedAdapter(scripts);
        const req = { system: 's', user: t, maxOutputTokens: 10 };
        const r1 = await a.complete(req, { clientId: client });
        const r2 = await b.complete(req, { clientId: 'someone else' });
        const r3 = await a.complete(req, { clientId: client });
        expect(r2).toEqual(r1);
        expect(r3).toEqual(r1);
        if (r1.ok) {
          answered++;
          expect(r1.value.mode).toBe('scripted');
          expect(r1.value.costUsd).toBe(0);
        } else {
          unmatched++;
          expect(r1.error.kind).toBe('bad_output');
        }
      }),
      { numRuns: 300, seed: 20261113 },
    );
    expect(answered).toBeGreaterThan(30);
    expect(unmatched).toBeGreaterThan(30);
  });

  it('every script phrase matches itself, however it is cased or punctuated', async () => {
    const phrases = scripts.flatMap((s) => s.phrases.map((p) => [p, s] as const));
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...phrases),
        fc.boolean(),
        async ([phrase, script], shout) => {
          const user = shout ? `${phrase.toUpperCase()}!!!` : `  ${phrase}.  `;
          const r = await createScriptedAdapter(scripts).complete(
            { system: 's', user, maxOutputTokens: 10 },
            { clientId: 'c' },
          );
          expect(r.ok && r.value.text).toBe(JSON.stringify(script.plan));
        },
      ),
      { numRuns: 100 },
    );
  });
});
