import { describe, expect, it } from 'vitest';
import { counterCatalog } from '../../test/fixtures/counter';
import { planFromText } from './planFromText';
import { createScriptedAdapter, matchScript, normalize, type Script } from './scripted';

const addFive: Script = {
  phrases: ['add five to the counter', 'bump the counter by 5'],
  plan: { summary: 'add five', steps: [{ verb: 'add', args: { amount: 5 } }] },
};
const resetMain: Script = {
  phrases: ['reset the main counter'],
  plan: { summary: 'reset', steps: [{ verb: 'reset', args: { who: { ref: 'main' } } }] },
};
const scripts = [addFive, resetMain];
const req = (user: string) => ({ system: 'sys', user, maxOutputTokens: 100 });
const caller = { clientId: 'c' };

describe('normalize', () => {
  it('lowercases, strips punctuation and collapses spaces', () => {
    expect(normalize('  Send ROBOT-2,  to the Dock!! ')).toBe('send robot 2 to the dock');
    expect(normalize('???')).toBe('');
  });
});

describe('createScriptedAdapter', () => {
  it('answers canned plans with no cost and mode scripted', async () => {
    const a = createScriptedAdapter(scripts);
    const r = await a.complete(req('Add five to the counter.'), caller);
    expect(r).toEqual({
      ok: true,
      value: { text: JSON.stringify(addFive.plan), costUsd: 0, mode: 'scripted' },
    });
  });

  it.each([
    'add five to the counter',
    'ADD FIVE TO THE COUNTER!!!',
    'please, add five to the counter',
    'the counter: add five to it',
    'Bump the counter by 5',
    '  bump   the counter   by 5  ',
  ])('understands the phrasing %j', async (text) => {
    const r = await createScriptedAdapter(scripts).complete(req(text), caller);
    expect(r.ok && r.value.text).toBe(JSON.stringify(addFive.plan));
  });

  it('works end to end through planFromText with the catalog schema', async () => {
    const r = await planFromText(
      createScriptedAdapter(scripts),
      'reset the main counter',
      counterCatalog,
    );
    expect(r).toEqual({ ok: true, value: resetMain.plan });
  });

  it('does not confuse near misses (a different number is a different request)', async () => {
    const lookalike: Script = { phrases: ['add 5 to the counter'], plan: addFive.plan };
    expect(matchScript([lookalike], 'add 6 to the counter')).toBeUndefined();
    expect(matchScript([lookalike], 'add 5 to the counter')).toBe(lookalike);
  });

  it('does not match when the phrase is buried in lots of unrelated words', () => {
    expect(
      matchScript(
        [resetMain],
        'reset the main counter and also tell me a long story about dragons and castles and kings',
      ),
    ).toBeUndefined();
  });

  it('prefers the tighter match, then script order', () => {
    const wide: Script = { phrases: ['reset counter'], plan: { summary: 'wide', steps: [] } };
    const tight: Script = {
      phrases: ['reset the main counter'],
      plan: { summary: 'tight', steps: [] },
    };
    expect(matchScript([wide, tight], 'reset the main counter')).toBe(tight);
    const twin: Script = {
      phrases: ['reset the main counter'],
      plan: { summary: 'twin', steps: [] },
    };
    expect(matchScript([tight, twin], 'reset the main counter')).toBe(tight);
  });

  it('unmatched text gets a bad_output listing the example phrases', async () => {
    const r = await createScriptedAdapter(scripts).complete(req('delete everything'), caller);
    expect(r).toMatchObject({ ok: false, error: { kind: 'bad_output' } });
    if (!r.ok) {
      expect(r.error.message).toContain('"add five to the counter"');
      expect(r.error.message).toContain('"reset the main counter"');
      expect(r.error.message).not.toContain('bump');
    }
  });

  it('empty input and empty script lists never match or throw', async () => {
    expect((await createScriptedAdapter(scripts).complete(req('  !! '), caller)).ok).toBe(false);
    expect((await createScriptedAdapter([]).complete(req('hi'), caller)).ok).toBe(false);
  });

  it('ignores the repair suffix when matching', async () => {
    const user = 'reset the main counter\n\n[repair] Your previous reply was rejected: whatever';
    const r = await createScriptedAdapter(scripts).complete(req(user), caller);
    expect(r.ok).toBe(true);
  });
});
