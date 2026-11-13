import { describe, expect, it } from 'vitest';
import { counterCatalog } from '../../test/fixtures/counter';
import { errReply, fakeAdapter, okReply } from '../../test/fixtures/llmFakes';
import { extractJson, planFromText } from './planFromText';
import { buildSystemPrompt } from './prompt';

const goodPlan = { summary: 'add five', steps: [{ verb: 'add', args: { amount: 5 } }] };
const good = okReply(JSON.stringify(goodPlan));

describe('planFromText', () => {
  it('sends the catalog (names and summaries) and the user text, nothing else', async () => {
    const a = fakeAdapter([good]);
    const r = await planFromText(a, 'add five please', counterCatalog, { clientId: 'c1' });
    expect(r).toEqual({ ok: true, value: goodPlan });
    expect(a.calls).toHaveLength(1);
    const { req, clientId } = a.calls[0]!;
    expect(clientId).toBe('c1');
    expect(req.user).toBe('add five please');
    expect(req.system).toBe(buildSystemPrompt(counterCatalog));
    for (const needle of [
      'add',
      'reset',
      'main',
      'the main counter',
      'spare',
      'integer from 0 to 40',
    ]) {
      expect(req.system).toContain(needle);
    }
    expect(req.system).toMatch(/never output coordinates/i);
    expect(req.maxOutputTokens).toBe(512);
  });

  it('extracts the JSON object from fences and surrounding chatter', async () => {
    const text = `Sure! Here you go:\n\`\`\`json\n${JSON.stringify(goodPlan)}\n\`\`\`\nAnything else?`;
    const r = await planFromText(fakeAdapter([okReply(text)]), 'x', counterCatalog);
    expect(r.ok).toBe(true);
  });

  it('repairs once: the second request carries the validation error', async () => {
    const bad = okReply(
      JSON.stringify({ summary: 's', steps: [{ verb: 'add', args: { amount: 999 } }] }),
    );
    const a = fakeAdapter([bad, good]);
    const r = await planFromText(a, 'add lots', counterCatalog);
    expect(r).toEqual({ ok: true, value: goodPlan });
    expect(a.calls).toHaveLength(2);
    expect(a.calls[1]!.req.user.startsWith('add lots')).toBe(true);
    expect(a.calls[1]!.req.user).toMatch(/rejected/);
    expect(a.calls[1]!.req.user).toContain('amount');
  });

  it('returns bad_output after the repair also fails', async () => {
    const a = fakeAdapter([okReply('not json at all')]);
    const r = await planFromText(a, 'x', counterCatalog);
    expect(r).toMatchObject({ ok: false, error: { kind: 'bad_output' } });
    expect(a.calls).toHaveLength(2);
  });

  it('does not repair when maxRepairs is 0', async () => {
    const a = fakeAdapter([okReply('nope')]);
    const r = await planFromText(a, 'x', counterCatalog, { maxRepairs: 0 });
    expect(r).toMatchObject({ ok: false, error: { kind: 'bad_output' } });
    expect(a.calls).toHaveLength(1);
  });

  it.each([
    [
      'an unknown name',
      { summary: 's', steps: [{ verb: 'reset', args: { who: { ref: 'ghost' } } }] },
    ],
    [
      'coordinates instead of a name',
      { summary: 's', steps: [{ verb: 'reset', args: { who: { x: 1, y: 2 } } }] },
    ],
    ['an unknown verb', { summary: 's', steps: [{ verb: 'launch', args: {} }] }],
  ])('rejects %s', async (_label, plan) => {
    const r = await planFromText(
      fakeAdapter([okReply(JSON.stringify(plan))]),
      'x',
      counterCatalog,
      {
        maxRepairs: 0,
      },
    );
    expect(r).toMatchObject({ ok: false, error: { kind: 'bad_output' } });
  });

  it('refuses oversize input before any adapter call', async () => {
    const a = fakeAdapter([good]);
    const r = await planFromText(a, 'x'.repeat(281), counterCatalog);
    expect(r).toMatchObject({ ok: false, error: { kind: 'input_too_long' } });
    expect(a.calls).toHaveLength(0);
    const edge = await planFromText(a, 'x'.repeat(280), counterCatalog);
    expect(edge.ok).toBe(true);
    const custom = await planFromText(a, 'x'.repeat(11), counterCatalog, { maxInputChars: 10 });
    expect(custom).toMatchObject({ ok: false, error: { kind: 'input_too_long' } });
  });

  it('passes adapter errors through without repairing', async () => {
    const a = fakeAdapter([errReply('rate_limited', 30)]);
    const r = await planFromText(a, 'x', counterCatalog);
    expect(r).toEqual({
      ok: false,
      error: { kind: 'rate_limited', message: 'fake rate_limited', retryAfterSec: 30 },
    });
    expect(a.calls).toHaveLength(1);
  });

  it('turns a throwing adapter into an unavailable error', async () => {
    const a = {
      name: 'boom',
      complete: () => {
        throw new Error('network down with secret-token');
      },
    };
    const r = await planFromText(a, 'x', counterCatalog);
    expect(r).toMatchObject({ ok: false, error: { kind: 'unavailable' } });
    expect(JSON.stringify(r)).not.toContain('secret-token');
  });
});

describe('extractJson', () => {
  it('handles braces inside strings and nested objects', () => {
    expect(extractJson('pre {"a": "}{", "b": {"c": 1}} post')).toEqual({
      ok: true,
      value: { a: '}{', b: { c: 1 } },
    });
  });
  it('reports problems', () => {
    expect(extractJson('no braces').ok).toBe(false);
    expect(extractJson('{"a": 1').ok).toBe(false);
    expect(extractJson('{a: 1}').ok).toBe(false);
  });
});
