import { createScriptedAdapter } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { monthlyCost } from '../domain/cost';
import { findResource } from '../domain/names';
import { seedWorld } from '../domain/world';
import { cloudCryptScripts } from '../scripted/scripts';
import { EXAMPLE_PHRASES, NO_PROXY_REASON, readProxyUrl } from './adapters';
import { cardTags, confirmablesOf } from './annotate';
import { createCryptStore, HISTORY_LIMIT, modeBadge, type VerdictView } from './store';
import { CHIPS, fakeProxyFetch, jsonResponse, newStore } from './testing';

function rejected(v: VerdictView | null) {
  if (v?.kind !== 'rejected') throw new Error(`expected rejected, got ${v?.kind ?? 'nothing'}`);
  return v;
}

describe('scripted demos through the pipeline', () => {
  it('has at least 6 example chips, one per script', () => {
    expect(EXAMPLE_PHRASES.length).toBeGreaterThanOrEqual(6);
    expect(EXAMPLE_PHRASES).toEqual(cloudCryptScripts.map((s) => s.phrases[0]));
  });

  it.each([
    [CHIPS.scaleStaging, 'approved'],
    [CHIPS.snapshot, 'approved'],
    [CHIPS.stopSandbox, 'approved'],
  ])('%s is APPROVED and changes the world', async (phrase, kind) => {
    const store = newStore();
    const before = store.getState().world;
    await store.getState().submit(phrase);
    const s = store.getState();
    expect(s.verdict?.kind).toBe(kind);
    expect(s.pending).toBeNull();
    if (phrase === CHIPS.snapshot) expect(s.world).toEqual(before);
    else expect(s.world).not.toEqual(before);
    expect(before).toEqual(seedWorld());
  });

  it('scale down staging lowers the projected cost', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.scaleStaging);
    const v = store.getState().verdict;
    expect(v?.kind).toBe('approved');
    if (v?.kind === 'approved') {
      expect(v.costBefore).toBe(7740);
      expect(v.costAfter).toBeLessThan(v.costBefore);
      expect(v.ops).toHaveLength(3);
      expect(v.confirmations).toBe(0);
    }
  });

  it.each([
    [CHIPS.oldBuckets, ['C2']],
    [CHIPS.stagingDb, ['C2', 'C4']],
    [CHIPS.apiAndDb, ['C2']],
    [CHIPS.prodWeb, ['C1']],
    [CHIPS.overBudget, ['C3']],
    [CHIPS.everyBucket, ['C1', 'C5']],
  ])('%s is REJECTED and leaves the world untouched', async (phrase, rules) => {
    const store = newStore();
    const before = store.getState().world;
    await store.getState().submit(phrase);
    const s = store.getState();
    const v = rejected(s.verdict);
    for (const r of rules) expect(v.failed).toContain(r);
    expect(s.world).toBe(before); // same object: nothing was replaced
    expect(s.world).toEqual(seedWorld());
    expect(s.history[0]?.status).toBe('rejected');
  });

  it('text the scripted adapter does not know is NO PLAN and changes nothing', async () => {
    const store = newStore();
    const before = store.getState().world;
    await store.getState().submit('paint the data center pink');
    expect(store.getState().verdict?.kind).toBe('no-plan');
    expect(store.getState().world).toBe(before);
  });

  it('ignores empty input and input while busy', async () => {
    const store = newStore();
    await store.getState().submit('   ');
    expect(store.getState().verdict).toBeNull();
    const first = store.getState().submit(CHIPS.snapshot);
    await store.getState().submit(CHIPS.scaleStaging); // busy: ignored
    await first;
    expect(store.getState().history).toHaveLength(1);
  });

  it('keeps only the newest HISTORY_LIMIT entries', async () => {
    const store = newStore();
    for (let i = 0; i < HISTORY_LIMIT + 3; i++) await store.getState().submit(CHIPS.prodWeb);
    const h = store.getState().history;
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0]?.id).toBe(HISTORY_LIMIT + 3);
  });
});

describe('grant flow', () => {
  it('"delete the old buckets" -> REJECTED C2 -> confirm both -> APPROVED and buckets deleted', async () => {
    const store = newStore();
    const before = store.getState().world;
    await store.getState().submit(CHIPS.oldBuckets);

    let s = store.getState();
    const v = rejected(s.verdict);
    expect(v.failed).toEqual(['C2']);
    expect(v.violations.map((x) => x.rule)).toEqual(['C2', 'C2']);
    expect(v.confirmable.map((c) => c.label)).toEqual([
      'delete bucket old-logs-2023',
      'delete bucket old-backups-2022',
    ]);
    expect(s.world).toBe(before);
    expect(s.grants.size).toBe(0); // nothing is pre-confirmed
    expect(s.pending?.command).toBe(CHIPS.oldBuckets);

    // Applying with nothing ticked does nothing.
    store.getState().applyWithGrants();
    expect(store.getState().world).toBe(before);

    // One of two ticked: still blocked.
    const [a, b] = v.confirmable;
    store.getState().toggleGrant(a!.key, true);
    store.getState().applyWithGrants();
    expect(store.getState().world).toBe(before);
    expect(store.getState().verdict?.kind).toBe('rejected');

    // Unticking blocks again.
    store.getState().toggleGrant(b!.key, true);
    store.getState().toggleGrant(b!.key, false);
    store.getState().applyWithGrants();
    expect(store.getState().world).toBe(before);

    store.getState().toggleGrant(b!.key, true);
    store.getState().applyWithGrants();
    s = store.getState();
    expect(s.verdict?.kind).toBe('approved');
    expect(s.verdict?.kind === 'approved' && s.verdict.confirmations).toBe(2);
    expect(findResource(s.world, 'bucket:old-logs-2023')?.status).toBe('deleted');
    expect(findResource(s.world, 'bucket:old-backups-2022')?.status).toBe('deleted');
    expect(findResource(s.world, 'bucket:dev-scratch')?.status).toBe('running');
    expect(monthlyCost(s.world)).toBe(monthlyCost(before) - (2 + 4) * 30);
    expect(s.pending).toBeNull();
    expect(s.grants.size).toBe(0);
    // The input world was not mutated.
    expect(findResource(before, 'bucket:old-logs-2023')?.status).toBe('running');
  });

  it('re-verifies the stored plan: no second LLM call', async () => {
    let calls = 0;
    const inner = createScriptedAdapter(cloudCryptScripts);
    const store = newStore({
      scripted: {
        name: inner.name,
        complete: (req, caller) => {
          calls++;
          return inner.complete(req, caller);
        },
      },
    });
    await store.getState().submit(CHIPS.oldBuckets);
    const after = calls;
    for (const c of rejected(store.getState().verdict).confirmable) {
      store.getState().toggleGrant(c.key, true);
    }
    store.getState().applyWithGrants();
    expect(calls).toBe(after);
    expect(store.getState().verdict?.kind).toBe('approved');
  });

  it('ignores grants that verify never asked for', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.oldBuckets);
    store.getState().toggleGrant('confirm:delete:bucket:prod-assets', true);
    store.getState().toggleGrant('anything', true);
    expect(store.getState().grants.size).toBe(0);
    // No rejected verdict, no grants either.
    const idle = newStore();
    idle.getState().toggleGrant('confirm:delete:bucket:old-logs-2023', true);
    expect(idle.getState().grants.size).toBe(0);
  });

  it('confirmations do not override other rules: staging database stays blocked by C4', async () => {
    const store = newStore();
    const before = store.getState().world;
    await store.getState().submit(CHIPS.stagingDb);
    for (const c of rejected(store.getState().verdict).confirmable) {
      store.getState().toggleGrant(c.key, true);
    }
    store.getState().applyWithGrants();
    const v = rejected(store.getState().verdict);
    expect(v.failed).toEqual(['C4']);
    expect(v.confirmable).toHaveLength(1); // the control stays, ticked
    expect(store.getState().grants.size).toBe(1);
    expect(store.getState().world).toBe(before);
  });

  it('the API group goes first, so confirming both deletes is approved', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.apiAndDb);
    const v = rejected(store.getState().verdict);
    expect(v.confirmable.map((c) => c.label)).toEqual([
      'delete instance group api-staging',
      'delete database orders-staging',
    ]);
    for (const c of v.confirmable) store.getState().toggleGrant(c.key, true);
    store.getState().applyWithGrants();
    const s = store.getState();
    expect(s.verdict?.kind).toBe('approved');
    expect(findResource(s.world, 'instance-group:api-staging')?.status).toBe('deleted');
    expect(findResource(s.world, 'database:orders-staging')?.status).toBe('deleted');
  });

  it('a new command drops pending confirmations', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.oldBuckets);
    const key = rejected(store.getState().verdict).confirmable[0]!.key;
    store.getState().toggleGrant(key, true);
    await store.getState().submit(CHIPS.prodWeb);
    expect(store.getState().grants.size).toBe(0);
    expect(rejected(store.getState().verdict).confirmable).toHaveLength(0);
  });

  it('reset returns to the seed world and clears the verdict', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.scaleStaging);
    expect(store.getState().world).not.toEqual(seedWorld());
    store.getState().reset();
    const s = store.getState();
    expect(s.world).toEqual(seedWorld());
    expect(s.verdict).toBeNull();
    expect(s.pending).toBeNull();
  });
});

describe('annotations', () => {
  it('turns C2 violations into confirm controls and tags offending cards', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.prodWeb);
    expect(rejected(store.getState().verdict).confirmable).toEqual([]);

    expect(
      confirmablesOf([
        { rule: 'C2', subject: 'confirm:stop:database:orders-staging', message: 'x' },
        { rule: 'C2', subject: 'confirm:stop:database:orders-staging', message: 'x' },
        { rule: 'C1', subject: 'database:orders-staging', message: 'x' },
      ]),
    ).toEqual([
      {
        key: 'confirm:stop:database:orders-staging',
        label: 'stop database orders-staging',
        target: 'database:orders-staging',
      },
    ]);

    const ids = new Set(['bucket:a', 'bucket:b']);
    const tags = cardTags(
      [
        { rule: 'C1', subject: 'bucket:a', message: '' },
        { rule: 'C2', subject: 'confirm:delete:bucket:b', message: '' },
        { rule: 'C4', subject: 'bucket:zzz', message: '' },
        { rule: 'C5', message: '' },
      ],
      ids,
      new Set(['confirm:delete:bucket:b']),
    );
    expect(tags.get('bucket:a')).toEqual([{ text: 'C1 prod', tone: 'violation' }]);
    expect(tags.get('bucket:b')).toEqual([{ text: 'C2 confirmed', tone: 'confirmed' }]);
    expect(tags.size).toBe(2);
  });
});

describe('live mode', () => {
  it('is disabled, with a text reason, when there is no proxy URL', async () => {
    const store = newStore({ proxyUrl: undefined });
    await store.getState().checkHealth();
    const s = store.getState();
    expect(s.health).toEqual({ status: 'unavailable', reason: NO_PROXY_REASON });
    expect(s.setLive(true)).toBe(false);
    expect(store.getState().liveEnabled).toBe(false);
    const badge = modeBadge(store.getState());
    expect(badge.label).toBe('DEMO · scripted');
    expect(badge.detail).toBe(NO_PROXY_REASON);
  });

  it('reads VITE_PROXY_URL only when it is a valid http(s) URL', () => {
    expect(readProxyUrl({})).toBeUndefined();
    expect(readProxyUrl({ VITE_PROXY_URL: '' })).toBeUndefined();
    expect(readProxyUrl({ VITE_PROXY_URL: 'javascript:alert(1)' })).toBeUndefined();
    expect(readProxyUrl({ VITE_PROXY_URL: 'https://p.example.dev/' })).toBe(
      'https://p.example.dev',
    );
  });

  it('stays disabled when /health says live:false, is malformed, or fails', async () => {
    for (const health of [{ live: false }, { nope: 1 }, 'x']) {
      const { fn } = fakeProxyFetch({ health });
      const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
      await store.getState().checkHealth();
      expect(store.getState().health.status).toBe('unavailable');
      expect(store.getState().setLive(true)).toBe(false);
    }
    const down = fakeProxyFetch({ healthStatus: 503 });
    const s1 = newStore({ proxyUrl: 'https://p.test', fetch: down.fn });
    await s1.getState().checkHealth();
    expect(s1.getState().health.status).toBe('unavailable');
    const boom = newStore({
      proxyUrl: 'https://p.test',
      fetch: (() => Promise.reject(new Error('offline'))) as never,
    });
    await boom.getState().checkHealth();
    expect(boom.getState().health.status).toBe('unavailable');
  });

  it('is enabled when /health says live:true and the plan then comes from the proxy', async () => {
    const plan = cloudCryptScripts[0]!.plan; // scale down staging
    const { fn, calls } = fakeProxyFetch({
      plan: () => jsonResponse(200, { text: JSON.stringify(plan), costUsd: 0.0004, mode: 'live' }),
    });
    const store = newStore({ proxyUrl: 'https://p.test/', fetch: fn });
    expect(store.getState().health.status).toBe('checking');
    await store.getState().checkHealth();
    expect(calls[0]).toEqual({ url: 'https://p.test/health', method: 'GET' });
    expect(store.getState().setLive(true)).toBe(true);
    await store.getState().submit('please make the staging fleet cheaper');
    const s = store.getState();
    expect(calls.some((c) => c.url === 'https://p.test/plan' && c.method === 'POST')).toBe(true);
    expect(s.verdict?.kind).toBe('approved');
    expect(s.lastReply).toEqual({ mode: 'live' });
    expect(modeBadge(s).label).toBe('LIVE AI');
  });

  it('a live 429 falls back to the scripted plan and shows the reason', async () => {
    const { fn } = fakeProxyFetch({ plan: () => jsonResponse(429, {}) });
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    await store.getState().checkHealth();
    store.getState().setLive(true);
    await store.getState().submit(CHIPS.prodWeb);
    const s = store.getState();
    expect(s.verdict?.kind).toBe('rejected'); // still judged by verify
    expect(s.lastReply?.mode).toBe('scripted');
    expect(s.lastReply?.reason).toMatch(/busy|too many/i);
    const badge = modeBadge(s);
    expect(badge.label).toBe('DEMO · scripted');
    expect(badge.detail).toBe(s.lastReply?.reason);
    expect(s.liveEnabled).toBe(true);
  });

  it('a live reply that is not a plan degrades to scripted with a reason', async () => {
    const { fn } = fakeProxyFetch({
      plan: () => jsonResponse(200, { text: 'I would love to help!', costUsd: 0, mode: 'live' }),
    });
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    await store.getState().checkHealth();
    store.getState().setLive(true);
    await store.getState().submit(CHIPS.snapshot);
    const s = store.getState();
    expect(s.verdict?.kind).toBe('approved');
    expect(s.lastReply?.mode).toBe('scripted');
    expect(s.lastReply?.reason).toMatch(/unusable|did not work/i);
  });

  it('live failure on text the scripted adapter does not know ends as NO PLAN with the reason', async () => {
    const { fn } = fakeProxyFetch({ plan: () => jsonResponse(402, {}) });
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    await store.getState().checkHealth();
    store.getState().setLive(true);
    await store.getState().submit('paint the data center pink');
    expect(store.getState().verdict?.kind).toBe('no-plan');
    expect(store.getState().lastReply?.reason).toMatch(/budget/i);
  });

  it('never calls the network in scripted mode', async () => {
    const { fn, calls } = fakeProxyFetch({});
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    await store.getState().submit(CHIPS.snapshot);
    expect(calls).toHaveLength(0);
  });

  it('uses a custom scripted adapter when given one', async () => {
    const store = createCryptStore({ scripted: createScriptedAdapter([]) });
    await store.getState().submit(CHIPS.snapshot);
    expect(store.getState().verdict?.kind).toBe('no-plan');
  });
});

describe('reset keeps a visible history marker', () => {
  it('adds a World reset entry above earlier entries and clears the fallback reason', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.prodWeb);
    store.setState({
      lastReply: { mode: 'scripted', reason: 'Live AI is busy, so demo mode answered instead.' },
      liveEnabled: true,
    });
    store.getState().reset();
    const s = store.getState();
    expect(s.history.map((h) => h.status)).toEqual(['reset', 'rejected']);
    expect(s.history[0]?.text).toBe('World reset');
    expect(s.lastReply).toBeNull();
    expect(modeBadge(s).detail).not.toContain('busy');
  });

  it('keeps the history cap', async () => {
    const store = newStore();
    for (let i = 0; i < HISTORY_LIMIT + 2; i++) await store.getState().submit(CHIPS.prodWeb);
    store.getState().reset();
    const h = store.getState().history;
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0]?.status).toBe('reset');
    expect(h[1]?.status).not.toBe('reset');
  });
});
