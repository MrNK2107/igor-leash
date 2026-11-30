import { memoryStore } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { fakeClock, fakeStorage } from '../test/fakes';
import { runBudgetStoreContract } from '../test/storeContract';
import { BudgetDO, createStorageBudgetStore, durableBudgetStore } from './budgetDO';

runBudgetStoreContract('memoryStore (skeleton)', (clock) => memoryStore(clock));

runBudgetStoreContract('storage store (direct)', (clock) =>
  createStorageBudgetStore(fakeStorage(), clock),
);

/** The full production path: client store -> HTTP-shaped call -> Durable Object -> storage. */
runBudgetStoreContract('BudgetDO via durableBudgetStore', (clock) => {
  const room = new BudgetDO({ storage: fakeStorage() }, {}, clock);
  return durableBudgetStore({
    fetch: (url, init) => room.fetch(new Request(url, init)),
  });
});

describe('BudgetDO housekeeping', () => {
  it('a sweep runs one queue job per page, so adds are not blocked for the whole scan', async () => {
    const clock = fakeClock();
    const storage = fakeStorage();
    const store = createStorageBudgetStore(storage, clock);
    for (let i = 0; i < 300; i++) await store.add(`k${String(i).padStart(3, '0')}`, 1, 30);
    clock.advance(31_000);

    const events: string[] = [];
    const list = storage.list.bind(storage);
    let lateAdd: Promise<number> | undefined;
    storage.list = async <T>(options?: { startAfter?: string; limit?: number }) => {
      events.push('list');
      if (events.filter((e) => e === 'list').length === 2) {
        lateAdd = store.add('late', 1, 0).then((v) => {
          events.push('add-done');
          return v;
        });
      }
      return list<T>(options);
    };
    expect(await store.sweep()).toBe(false);
    await lateAdd;
    expect(events.filter((e) => e === 'list')).toHaveLength(3);
    // The add queued during page 2 finished before page 3 was listed.
    expect(events.indexOf('add-done')).toBeLessThan(events.lastIndexOf('list'));
    expect([...storage.data.keys()]).toEqual(['late']);
  });

  it('re-checks a key before deleting it: a key refreshed after the listing survives', async () => {
    const clock = fakeClock();
    const storage = fakeStorage();
    const store = createStorageBudgetStore(storage, clock);
    await store.add('victim', 1, 30);
    await store.add('gone', 1, 30);
    clock.advance(31_000);
    const list = storage.list.bind(storage);
    storage.list = async <T>(options?: { startAfter?: string; limit?: number }) => {
      const page = await list<T>(options);
      // Between the listing and the delete, 'victim' is renewed by another writer.
      storage.data.set('victim', { v: 5, exp: clock.now() + 60_000 });
      return page;
    };
    await store.sweep();
    expect([...storage.data.keys()]).toEqual(['victim']);
  });

  it('deletes a key that a rollback brought back to 0, and a read never writes a key', async () => {
    const storage = fakeStorage();
    const store = createStorageBudgetStore(storage, fakeClock());
    expect(await store.add('ip:minute:abc', 1, 60)).toBe(1);
    expect(await store.add('ip:minute:abc', -1, 60)).toBe(0);
    expect(storage.data.has('ip:minute:abc')).toBe(false);
    expect(await store.add('never-written', 0, 60)).toBe(0);
    expect(storage.data.has('never-written')).toBe(false);
    expect(await store.add('ip:minute:abc', 2, 60)).toBe(2); // a later add starts clean
  });

  it('schedules one alarm for expiring keys and the sweep removes only expired keys', async () => {
    const clock = fakeClock();
    const storage = fakeStorage();
    const room = new BudgetDO({ storage }, {}, clock);
    const store = durableBudgetStore({ fetch: (u, i) => room.fetch(new Request(u, i)) });

    await store.add('short', 1, 60);
    await store.add('long', 1, 86_400);
    await store.add('forever', 1, 0);
    expect(storage.alarm).toBe(clock.now() + 10 * 60_000);
    const firstAlarm = storage.alarm;
    await store.add('another', 1, 60);
    expect(storage.alarm).toBe(firstAlarm); // not rescheduled

    clock.advance(11 * 60_000);
    await room.alarm();
    expect([...storage.data.keys()].sort()).toEqual(['forever', 'long']);
    expect(storage.alarm).toBe(clock.now() + 10 * 60_000); // 'long' can still expire
  });

  it('sweeps more keys than one page holds', async () => {
    const clock = fakeClock();
    const storage = fakeStorage();
    const store = createStorageBudgetStore(storage, clock);
    for (let i = 0; i < 300; i++) await store.add(`k${i}`, 1, 30);
    await store.add('keep', 1, 0);
    clock.advance(31_000);
    expect(await store.sweep()).toBe(false);
    expect([...storage.data.keys()]).toEqual(['keep']);
  });

  it('treats unreadable stored values as absent', async () => {
    const storage = fakeStorage();
    storage.data.set('a', 'garbage');
    const store = createStorageBudgetStore(storage, fakeClock());
    expect(await store.add('a', 2, 0)).toBe(2);
  });

  it('rejects malformed requests and unknown paths', async () => {
    const room = new BudgetDO({ storage: fakeStorage() }, {}, fakeClock());
    const post = (path: string, body: string) =>
      room.fetch(new Request(`https://budget.internal${path}`, { method: 'POST', body }));
    expect((await post('/add', 'not json')).status).toBe(400);
    expect((await post('/add', JSON.stringify({ key: '', by: 1, ttlSec: 0 }))).status).toBe(400);
    expect((await post('/add', JSON.stringify({ key: 'a', by: 'x', ttlSec: 0 }))).status).toBe(400);
    expect((await post('/add', 'x'.repeat(5000))).status).toBe(413);
    expect((await post('/other', '{}')).status).toBe(404);
    expect((await room.fetch(new Request('https://budget.internal/add'))).status).toBe(404);
  });

  it('durableBudgetStore throws when the Durable Object fails (the guard then fails closed)', async () => {
    const store = durableBudgetStore({
      fetch: () => Promise.resolve(new Response('{}', { status: 500 })),
    });
    await expect(store.add('a', 1, 0)).rejects.toThrow();
    const odd = durableBudgetStore({
      fetch: () => Promise.resolve(new Response('{"value":"x"}', { status: 200 })),
    });
    await expect(odd.add('a', 1, 0)).rejects.toThrow();
  });
});
