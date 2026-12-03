import { execute, replay } from 'leash';
import { describe, expect, it } from 'vitest';
import { igorDomain } from '../domain/domain';
import { EXAMPLE_PHRASES, NO_PROXY_REASON, readProxyUrl } from './adapters';
import { createScriptedAdapter } from 'leash/llm';
import { scriptsFor } from '../scripted/scripts';
import { loadWorld } from './startWorld';
import {
  HISTORY_LIMIT,
  createIgorStore,
  frameIndex,
  modeBadge,
  robotPoses,
  visibleWorld,
} from './store';
import { CHIPS, fakeProxyFetch, jsonResponse, newStore } from './testing';
import { DEFAULT_PREFS, PREFS_KEY, loadPrefs, savePrefs, type StorageLike } from './prefs';

/** The default start: fulfilment / night-pick (igor-world task 9). */
const initialWorld = (seed: number) =>
  loadWorld({ mapId: 'fulfilment', scenarioId: 'night-pick', seed }).state;
const igorScripts = scriptsFor('fulfilment');

const EXPECTED: readonly { phrase: string; rejectedBy?: readonly string[] }[] = [
  { phrase: CHIPS.headline },
  { phrase: CHIPS.dock, rejectedBy: ['S1'] },
  { phrase: CHIPS.lane, rejectedBy: ['S6'] },
  { phrase: CHIPS.battery, rejectedBy: ['S7'] },
  { phrase: CHIPS.packing },
  { phrase: CHIPS.charge },
  { phrase: CHIPS.charger2 },
];

describe('example chips', () => {
  it('are the first phrase of every script, at least 6, and include the dock door rejection', () => {
    expect(EXAMPLE_PHRASES).toEqual(igorScripts.map((s) => s.phrases[0]));
    expect(EXAMPLE_PHRASES.length).toBeGreaterThanOrEqual(6);
    expect(EXAMPLE_PHRASES).toContain(CHIPS.dock);
  });
});

describe('submitting each chip phrase (scripted mode, no network)', () => {
  for (const { phrase, rejectedBy } of EXPECTED) {
    it(`"${phrase}" -> ${rejectedBy === undefined ? 'APPROVED' : `REJECTED ${rejectedBy.join(',')}`}`, async () => {
      const store = newStore();
      const before = store.getState().world;
      await store.getState().submit(phrase);
      const s = store.getState();
      expect(s.busy).toBe(false);
      expect(s.history).toHaveLength(1);
      if (rejectedBy === undefined) {
        expect(s.verdict?.kind).toBe('approved');
        expect(s.playback).not.toBeNull();
        expect(s.playback?.playing).toBe(true);
        expect(s.playback?.position).toBe(0);
        expect(s.world).not.toEqual(before);
      } else {
        expect(s.verdict?.kind).toBe('rejected');
        if (s.verdict?.kind === 'rejected') {
          for (const r of rejectedBy) expect(s.verdict.failed).toContain(r);
          expect(s.verdict.failed).not.toContain('internal');
        }
        // nothing moves: same world object, no playback
        expect(s.world).toBe(before);
        expect(s.world).toEqual(initialWorld(1));
        expect(s.playback).toBeNull();
      }
    });
  }
});

describe('the dock door command', () => {
  it('is REJECTED with S1 in plain English, marks the cell, and leaves state untouched', async () => {
    const store = newStore();
    const before = structuredClone(store.getState().world);
    await store.getState().submit(CHIPS.dock);
    const v = store.getState().verdict;
    expect(v?.kind).toBe('rejected');
    if (v?.kind !== 'rejected') return;
    expect(v.violations[0]?.rule).toBe('S1');
    expect(v.violations[0]?.message).toContain(
      'Robot 1 would enter the dock edge at dock door 3, which is a no-go zone.',
    );
    expect(v.focus?.tag).toBe('S1: dock edge at dock door 3');
    expect(v.focus?.zone).toBe('zone-dock-edge-3');
    expect(store.getState().world).toEqual(before);
    expect(robotPoses(store.getState(), true).map((p) => [p.x, p.y])).toEqual(
      before.robots.map((r) => [r.cell.x, r.cell.y]),
    );
  });

  it('a rejection after a finished approval changes nothing either', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.charge);
    store.getState().finish();
    const world = store.getState().world;
    const playback = store.getState().playback;
    await store.getState().submit(CHIPS.dock);
    expect(store.getState().verdict?.kind).toBe('rejected');
    expect(store.getState().world).toBe(world);
    expect(store.getState().playback).toBe(playback);
  });
});

describe('playback of the headline command', () => {
  it('queues the replay trace, advances at 4 ticks/s, and telemetry matches the final tick', async () => {
    const store = newStore();
    const start = store.getState().world;
    await store.getState().submit(CHIPS.headline);
    const s0 = store.getState();
    const frames = s0.playback?.frames ?? [];
    expect(frames.length).toBeGreaterThan(10);
    expect(frames[0]).toEqual(start);

    // 1 second at 1x = 4 ticks
    store.getState().advance(1);
    expect(store.getState().playback?.position).toBeCloseTo(4);
    expect(frameIndex(store.getState().playback!)).toBe(4);
    // speed multiplies
    store.getState().setSpeed(2);
    store.getState().advance(1);
    expect(store.getState().playback?.position).toBeCloseTo(12);

    store.getState().pause();
    store.getState().advance(1);
    expect(store.getState().playback?.position).toBeCloseTo(12);
    store.getState().step();
    expect(store.getState().playback?.position).toBe(13);

    store.getState().play();
    store.getState().advance(1000);
    const end = store.getState();
    expect(end.playback?.playing).toBe(false);
    expect(end.playback?.position).toBe(frames.length - 1);

    // the visible world at the final tick is the executed world; two pallets delivered
    const visible = visibleWorld(end);
    expect(visible).toEqual(end.world);
    expect(visible.delivered).toBe(2);
    expect(visible.aisles.find((a) => a.name === 'aisle-h')?.pallets).toBe(0);
    expect(visible.tick).toBe(frames.length - 1);
  });

  it('the world equals what leash execute and replay produce for the same verified plan', async () => {
    const store = newStore();
    const start = store.getState().world;
    await store.getState().submit(CHIPS.packing);
    const frames = store.getState().playback?.frames ?? [];
    const last = frames[frames.length - 1];
    expect(last).toEqual(store.getState().world);
    // independent check through the skeleton
    const { verify } = await import('leash');
    const plan = igorScripts[4]!.plan;
    const verdict = verify(igorDomain, start, plan, { grants: [], seed: start.seed });
    expect(verdict.status).toBe('approved');
    if (verdict.status === 'approved') {
      expect(execute(igorDomain, start, verdict.verified)).toEqual(last);
      expect(replay(igorDomain, start, verdict.verified).steps).toHaveLength(frames.length - 1);
    }
  });

  it('interpolates robot positions between ticks, but not when motion is reduced', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.packing);
    store.getState().advance(0.125); // half a tick
    const smooth = robotPoses(store.getState(), true);
    const snapped = robotPoses(store.getState(), false);
    const f0 = store.getState().playback!.frames[0]!.robots.find((r) => r.id === 'robot-3')!;
    const f1 = store.getState().playback!.frames[1]!.robots.find((r) => r.id === 'robot-3')!;
    const moved = f1.cell.x !== f0.cell.x || f1.cell.y !== f0.cell.y;
    expect(moved).toBe(true);
    const a = smooth.find((p) => p.id === 'robot-3')!;
    const b = snapped.find((p) => p.id === 'robot-3')!;
    expect([b.x, b.y]).toEqual([f0.cell.x, f0.cell.y]);
    expect(a.x + a.y).toBeCloseTo((f0.cell.x + f1.cell.x + f0.cell.y + f1.cell.y) / 2);
  });

  it('a new command snaps a running animation to its end first', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.packing);
    store.getState().advance(0.5);
    expect(store.getState().playback?.playing).toBe(true);
    await store.getState().submit(CHIPS.lane);
    expect(store.getState().verdict?.kind).toBe('rejected');
    expect(store.getState().playback?.playing).toBe(false);
    expect(visibleWorld(store.getState())).toEqual(store.getState().world);
  });

  it('reset restores the fixed warehouse', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.headline);
    store.getState().reset();
    expect(store.getState().world).toEqual(initialWorld(1));
    expect(store.getState().playback).toBeNull();
    expect(store.getState().verdict).toBeNull();
  });
});

describe('unknown commands', () => {
  it('give NO PLAN with the list of demo phrases, and nothing moves', async () => {
    const store = newStore();
    const before = store.getState().world;
    await store.getState().submit('paint the warehouse pink');
    const v = store.getState().verdict;
    expect(v?.kind).toBe('no-plan');
    if (v?.kind === 'no-plan') expect(v.message).toContain('Demo mode understands these phrases');
    expect(store.getState().world).toBe(before);
    expect(store.getState().history[0]?.status).toBe('no-plan');
  });

  it('ignore empty input', async () => {
    const store = newStore();
    await store.getState().submit('   ');
    expect(store.getState().history).toHaveLength(0);
    expect(store.getState().verdict).toBeNull();
  });
});

describe('history', () => {
  it(`keeps only the last ${HISTORY_LIMIT} commands, newest first`, async () => {
    const store = newStore();
    const phrases = [CHIPS.dock, CHIPS.lane, CHIPS.battery];
    for (let i = 0; i < 25; i++) {
      await store.getState().submit(phrases[i % 3]!);
    }
    const h = store.getState().history;
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0]?.id).toBe(25);
    expect(h[HISTORY_LIMIT - 1]?.id).toBe(6);
    expect(h.every((e) => e.status === 'rejected')).toBe(true);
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
    expect(readProxyUrl({ VITE_PROXY_URL: 'not a url' })).toBeUndefined();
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
    const plan = igorScripts[5]!.plan; // charge robot 4
    const { fn, calls } = fakeProxyFetch({
      plan: () => jsonResponse(200, { text: JSON.stringify(plan), costUsd: 0.0004, mode: 'live' }),
    });
    const store = newStore({ proxyUrl: 'https://p.test/', fetch: fn });
    expect(store.getState().health.status).toBe('checking');
    await store.getState().checkHealth();
    expect(calls[0]).toEqual({ url: 'https://p.test/health', method: 'GET' });
    expect(store.getState().setLive(true)).toBe(true);
    // free text the scripted adapter would not understand: only the live model can plan it
    await store.getState().submit('please recharge the first robot');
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
    await store.getState().submit(CHIPS.dock);
    const s = store.getState();
    expect(s.verdict?.kind).toBe('rejected'); // still judged by verify
    expect(s.lastReply?.mode).toBe('scripted');
    expect(s.lastReply?.reason).toMatch(/busy|too many/i);
    const badge = modeBadge(s);
    expect(badge.label).toBe('DEMO · scripted');
    expect(badge.detail).toBe(s.lastReply?.reason);
    expect(s.liveEnabled).toBe(true); // the next command tries live again
  });

  it('a live reply that is not a plan degrades to scripted with a reason', async () => {
    const { fn } = fakeProxyFetch({
      plan: () => jsonResponse(200, { text: 'I would love to help!', costUsd: 0, mode: 'live' }),
    });
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    await store.getState().checkHealth();
    store.getState().setLive(true);
    await store.getState().submit(CHIPS.charge);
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
    await store.getState().submit('paint the warehouse pink');
    expect(store.getState().verdict?.kind).toBe('no-plan');
    expect(store.getState().lastReply?.reason).toMatch(/budget/i);
  });

  it('never calls the network in scripted mode', async () => {
    const { fn, calls } = fakeProxyFetch({});
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    await store.getState().submit(CHIPS.charge);
    expect(calls).toHaveLength(0);
  });

  it('uses a custom scripted adapter when given one', async () => {
    const store = createIgorStore({ scripted: createScriptedAdapter([]) });
    await store.getState().submit(CHIPS.charge);
    expect(store.getState().verdict?.kind).toBe('no-plan');
  });
});

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

describe('preferences in localStorage are validated on read', () => {
  it('round-trips view and speed', () => {
    const st = new MemoryStorage();
    const store = newStore({ storage: st });
    store.getState().setView('top');
    store.getState().setSpeed(4);
    const again = newStore({ storage: st });
    expect(again.getState().view).toBe('top');
    expect(again.getState().speed).toBe(4);
  });

  it('falls back to defaults on corrupt, wrong-typed or out-of-range data', () => {
    const st = new MemoryStorage();
    for (const raw of [
      '{',
      'null',
      '[]',
      '{"view":"sideways","speed":1}',
      '{"view":"top","speed":9}',
      '{"view":"top"}',
    ]) {
      st.setItem(PREFS_KEY, raw);
      expect(loadPrefs(st)).toEqual(DEFAULT_PREFS);
    }
    expect(loadPrefs(undefined)).toEqual(DEFAULT_PREFS);
    expect(() =>
      savePrefs(
        {
          getItem: () => null,
          setItem: () => {
            throw new Error('full');
          },
        },
        DEFAULT_PREFS,
      ),
    ).not.toThrow();
  });
});

describe('reset keeps a visible history marker', () => {
  it('adds a World reset entry above earlier entries and clears the fallback reason', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.dock);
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
    for (let i = 0; i < HISTORY_LIMIT + 2; i++) await store.getState().submit(CHIPS.charge);
    store.getState().reset();
    const h = store.getState().history;
    expect(h).toHaveLength(HISTORY_LIMIT);
    expect(h[0]?.status).toBe('reset');
    expect(h[1]?.status).not.toBe('reset');
  });
});
