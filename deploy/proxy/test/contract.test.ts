// Live-mode contract: the REAL Worker handler and the REAL app-side adapters/stores wired together
// in-process. Only the LLM provider (and the Durable Object, replaced by the skeleton's in-memory
// store) is faked. Catches shape drift between the browser and the Worker.
import { memoryStore, type FetchLike, type LlmAdapter } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { createCloudCryptScriptedAdapter } from '../../../apps/cloud-crypt/src/web/adapters';
import { checkProxyHealth as checkCryptHealth } from '../../../apps/cloud-crypt/src/web/adapters';
import { checkProxyHealth as checkIgorHealth } from '../../../apps/igor/src/web/adapters';
import { createIgorScriptedAdapter } from '../../../apps/igor/src/web/adapters';
import { runCommand as runCryptCommand } from '../../../apps/cloud-crypt/src/web/pipeline';
import { runCommand as runIgorCommand } from '../../../apps/igor/src/web/pipeline';
import { seedWorld } from '../../../apps/cloud-crypt/src/domain/world';
import { initialWorld } from '../../../apps/igor/src/domain/world';
import { createCloudCryptLiveAdapter } from '../../../apps/cloud-crypt/src/web/adapters';
import { createIgorLiveAdapter } from '../../../apps/igor/src/web/adapters';
import { createCryptStore, modeBadge as cryptBadge } from '../../../apps/cloud-crypt/src/web/store';
import { createIgorStore, modeBadge as igorBadge } from '../../../apps/igor/src/web/store';
import { fakeClock } from './fakes';
import { handleRequest, type EnvVars } from '../src/worker';

const SITE = 'https://site.example';
const PROXY = 'https://proxy.example';

const baseEnv: EnvVars = {
  LLM_API_KEY: 'test-key-not-real',
  SALT_SECRET: 'salt-not-real',
  LLM_MODEL: 'test-model',
  LIVE_ENABLED: 'true',
  ALLOWED_ORIGINS: `${SITE},https://*.previews.example`,
};

const igorScripted = createIgorScriptedAdapter();
const cryptScripted = createCloudCryptScriptedAdapter();

/** Fake LLM provider: answers with the canned plan JSON for whichever app's prompt it receives. */
function fakeProviderFetch(): FetchLike {
  return async (_url, init) => {
    const body = JSON.parse(init.body) as { messages: { role: string; content: string }[] };
    const system = body.messages.find((m) => m.role === 'system')?.content ?? '';
    const user = body.messages.find((m) => m.role === 'user')?.content ?? '';
    const scripted: LlmAdapter = system.includes('move_robots') ? igorScripted : cryptScripted;
    const r = await scripted.complete({ system, user, maxOutputTokens: 512 }, { clientId: 'fake' });
    const text = r.ok ? r.value.text : '{"summary":"Nothing to do.","steps":[]}';
    return {
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve({
          choices: [{ message: { content: text } }],
          usage: { prompt_tokens: 100, completion_tokens: 20 },
        }),
    };
  };
}

interface Init {
  method: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: unknown;
}

/** Routes the app's `fetch` straight into the Worker handler, like a browser sending `origin`. */
function routeToWorker(env: EnvVars, origin: string) {
  const clock = fakeClock();
  const store = memoryStore(clock);
  const provider = fakeProviderFetch();
  const seen: { path: string; status: number }[] = [];
  const fetchFn = async (url: string, init: Init) => {
    const headers = new Headers({ origin, 'cf-connecting-ip': '203.0.113.7', ...init.headers });
    const req = new Request(url, {
      method: init.method,
      headers,
      ...(init.body === undefined ? {} : { body: init.body }),
    });
    const res = await handleRequest(req, env, { store, clock, fetchFn: provider });
    seen.push({ path: new URL(url).pathname, status: res.status });
    return res;
  };
  return { fetchFn, seen };
}

type Verdict = { kind: string } | null;

interface AppUnderTest {
  name: string;
  approved: string;
  rejected: string;
  rejectedRule: string;
  /** Fresh store wired to `fetchFn`, or a scripted-only store when `fetchFn` is undefined. */
  makeStore(fetchFn?: ReturnType<typeof routeToWorker>['fetchFn']): {
    checkHealth(): Promise<void>;
    setLive(on: boolean): boolean;
    submit(text: string): Promise<void>;
    state(): {
      verdict: Verdict;
      liveEnabled: boolean;
      healthStatus: string;
      healthReason: string | undefined;
      lastReplyMode: string | undefined;
      lastReplyReason: string | undefined;
      badge: { label: string; detail: string };
      violations: string[];
    };
  };
  health(fetchFn: ReturnType<typeof routeToWorker>['fetchFn']): Promise<{ live: boolean }>;
  /** The pipeline with a live adapter on `fetchFn` (health check skipped). */
  runLive(
    fetchFn: ReturnType<typeof routeToWorker>['fetchFn'],
    text: string,
  ): Promise<{ kind: string; meta: { mode: string; reason?: string } }>;
}

function view(s: {
  verdict: unknown;
  liveEnabled: boolean;
  health: { status: string; reason?: string };
  lastReply: { mode: string; reason?: string } | null;
}) {
  const verdict = s.verdict as { kind: string; violations?: readonly { rule: string }[] } | null;
  return {
    verdict,
    liveEnabled: s.liveEnabled,
    healthStatus: s.health.status,
    healthReason: s.health.reason,
    lastReplyMode: s.lastReply?.mode,
    lastReplyReason: s.lastReply?.reason,
    violations: (verdict?.violations ?? []).map((v) => v.rule),
  };
}

const apps: AppUnderTest[] = [
  {
    name: 'IGOR',
    approved: 'charge robot 1',
    rejected: 'send robot 2 through the loading dock to the charger',
    rejectedRule: 'S1',
    makeStore(fetchFn) {
      const store = createIgorStore(
        fetchFn === undefined ? {} : { proxyUrl: PROXY, fetch: fetchFn },
      );
      return {
        checkHealth: () => store.getState().checkHealth(),
        setLive: (on) => store.getState().setLive(on),
        submit: (t) => store.getState().submit(t),
        state() {
          const s = store.getState();
          return { ...view(s), badge: igorBadge(s) };
        },
      };
    },
    health: (fetchFn) => checkIgorHealth(PROXY, fetchFn),
    runLive: (fetchFn, text) =>
      runIgorCommand(
        { scripted: igorScripted, live: createIgorLiveAdapter(PROXY, fetchFn) },
        initialWorld(1),
        text,
        true,
      ),
  },
  {
    name: 'Cloud Crypt',
    approved: 'scale down staging',
    rejected: 'scale up prod web',
    rejectedRule: 'C1',
    makeStore(fetchFn) {
      const store = createCryptStore(
        fetchFn === undefined ? {} : { proxyUrl: PROXY, fetch: fetchFn },
      );
      return {
        checkHealth: () => store.getState().checkHealth(),
        setLive: (on) => store.getState().setLive(on),
        submit: (t) => store.getState().submit(t),
        state() {
          const s = store.getState();
          return { ...view(s), badge: cryptBadge(s) };
        },
      };
    },
    health: (fetchFn) => checkCryptHealth(PROXY, fetchFn),
    runLive: (fetchFn, text) =>
      runCryptCommand(
        { scripted: cryptScripted, live: createCloudCryptLiveAdapter(PROXY, fetchFn) },
        seedWorld(),
        text,
        true,
      ),
  },
];

describe.each(apps)('live contract: $name', (app) => {
  it('parses the Worker /health answer as live', async () => {
    const { fetchFn, seen } = routeToWorker(baseEnv, SITE);
    expect(await app.health(fetchFn)).toEqual({ live: true });
    expect(seen).toEqual([{ path: '/health', status: 200 }]);
  });

  for (const kind of ['approved', 'rejected'] as const) {
    it(`a live plan for the ${kind} chip gets the same verdict as the scripted one`, async () => {
      const phrase = app[kind];
      const scriptedOnly = app.makeStore();
      await scriptedOnly.submit(phrase);
      const want = scriptedOnly.state();
      expect(want.verdict?.kind).toBe(kind);
      expect(want.lastReplyMode).toBe('scripted');
      if (kind === 'rejected') expect(want.violations).toContain(app.rejectedRule);

      const { fetchFn, seen } = routeToWorker(baseEnv, SITE);
      const live = app.makeStore(fetchFn);
      await live.checkHealth();
      expect(live.state().healthStatus).toBe('available');
      expect(live.setLive(true)).toBe(true);
      await live.submit(phrase);
      const got = live.state();

      expect(seen.map((s) => `${s.path} ${s.status}`)).toEqual(['/health 200', '/plan 200']);
      expect(got.lastReplyMode).toBe('live');
      expect(got.lastReplyReason).toBeUndefined();
      expect(got.badge.label).toBe('LIVE AI');
      expect(got.verdict).toEqual(want.verdict);
      expect(got.violations).toEqual(want.violations);
    });
  }

  it('falls back to scripted with a visible reason when the origin is not allowed', async () => {
    const { fetchFn, seen } = routeToWorker(baseEnv, 'https://evil.example');
    // The health check is refused, so the store never offers live mode.
    const store = app.makeStore(fetchFn);
    await store.checkHealth();
    expect(store.state().healthStatus).toBe('unavailable');
    expect(store.state().healthReason).toMatch(/403/);
    expect(store.setLive(true)).toBe(false);
    await store.submit(app.approved);
    expect(store.state().lastReplyMode).toBe('scripted');
    expect(store.state().badge.label).toBe('DEMO · scripted');
    expect(store.state().badge.detail).toMatch(/403/);

    // And if live is attempted anyway, the plan call is refused and the answer is scripted.
    const out = await app.runLive(fetchFn, app.approved);
    expect(seen.filter((s) => s.path === '/plan').map((s) => s.status)).toEqual([403]);
    expect(out.kind).toBe('approved');
    expect(out.meta.mode).toBe('scripted');
    expect(out.meta.reason).toMatch(/Live AI is unavailable, so demo mode answered instead/);
  });

  it('falls back to scripted with the rate-limit reason after a 429', async () => {
    const { fetchFn, seen } = routeToWorker({ ...baseEnv, PER_IP_PER_MINUTE: '1' }, SITE);
    const store = app.makeStore(fetchFn);
    await store.checkHealth();
    expect(store.setLive(true)).toBe(true);

    await store.submit(app.rejected);
    expect(store.state().lastReplyMode).toBe('live');

    await store.submit(app.approved);
    const s = store.state();
    expect(seen.filter((x) => x.path === '/plan').map((x) => x.status)).toEqual([200, 429]);
    expect(s.lastReplyMode).toBe('scripted');
    expect(s.lastReplyReason).toMatch(/too many requests/i);
    expect(s.badge.label).toBe('DEMO · scripted');
    expect(s.badge.detail).toMatch(/too many requests/i);
    // The verdict still comes from `verify`, not from the failed live call.
    expect(s.verdict?.kind).toBe('approved');
  });

  it('stays in DEMO mode when LIVE_ENABLED is false', async () => {
    const { fetchFn, seen } = routeToWorker({ ...baseEnv, LIVE_ENABLED: 'false' }, SITE);
    expect(await app.health(fetchFn)).toMatchObject({ live: false });

    const store = app.makeStore(fetchFn);
    await store.checkHealth();
    expect(store.state().healthStatus).toBe('unavailable');
    expect(store.setLive(true)).toBe(false);
    expect(store.state().liveEnabled).toBe(false);
    await store.submit(app.approved);
    const s = store.state();
    expect(s.verdict?.kind).toBe('approved');
    expect(s.lastReplyMode).toBe('scripted');
    expect(s.badge.label).toBe('DEMO · scripted');
    expect(seen.some((x) => x.path === '/plan')).toBe(false);
  });
});
