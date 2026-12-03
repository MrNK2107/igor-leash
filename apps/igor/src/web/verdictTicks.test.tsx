// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { StoreProvider } from './context';
import { createBridgeClient, gateVerdictSchema, type BridgeFetch } from './ros/bridge';
import type { VerdictView } from './store';
import { CHIPS, newStore } from './testing';
import { TickCards } from './ui/VerdictTicks';
import { VerdictPanel } from './ui/VerdictPanel';
import type { GateSlot, Runtime } from './verdictTicks';

vi.mock('./scene/Scene', () => ({ default: () => <div data-testid="scene-stub" /> }));

afterEach(cleanup);

const approved: VerdictView = {
  kind: 'approved',
  command: 'Clear aisle H',
  summary: 'x',
  ticks: 42,
  steps: [],
};

/** A recorded gate reply (the shape `POST /plan` returns and `/igor/ui/events` carries). */
const RECORDED_APPROVED = gateVerdictSchema.parse({
  status: 'approved',
  source: 'gate',
  planId: '3f9a1c2e7b5d4a60',
  violations: [],
  proofs: { status: 'proved', checked: 42, proved: 42, ms: 318, z3_version: '4.13.4' },
  ticks: 21,
});
const RECORDED_PROOF_REJECTION = gateVerdictSchema.parse({
  status: 'rejected',
  source: 'gate',
  plan_id: '9b1d0c7e55aa0f12',
  violations: [
    {
      rule: 'gate.proof',
      message:
        "Robot 2's straight move at tick 5 would pass within 0.3 m of the dock edge at dock door 3, a no-go zone.",
      step: 4,
      subject: 'robot-2',
    },
  ],
  proofs: { status: 'counterexample', checked: 12, proved: 11, ms: 96, z3_version: '4.13.4' },
});

function ticks(verdict: VerdictView, runtime: Runtime, gate: GateSlot) {
  render(<TickCards verdict={verdict} runtime={runtime} gate={gate} />);
  const items = screen.getAllByRole('listitem');
  return items.map((li) => (li.textContent ?? '').replace(/\s+/g, ' '));
}

describe('three-tick verdict card', () => {
  it('scripted mode: Leash TS ticks, the gate and Z3 read ROS only with an explanation', () => {
    const t = ticks(approved, 'scripted', { kind: 'none' });
    expect(t[0]).toContain('Leash TS ✓');
    expect(t[1]).toContain('Python gate · ROS only');
    expect(t[2]).toContain('Z3 · ROS only');
    const items = screen.getAllByRole('listitem');
    expect(items[1]?.getAttribute('title')).toMatch(/runs in the ROS runtime/);
    expect(items[2]?.getAttribute('title')).toMatch(/Z3 proves/);
  });

  it('a recorded approved verdict: Python gate ✓ and Z3 ✓ proved 42 segments', () => {
    const t = ticks(approved, 'recording', { kind: 'verdict', verdict: RECORDED_APPROVED });
    expect(t[0]).toContain('Leash TS ✓');
    expect(t[1]).toContain('Python gate ✓');
    expect(t[2]).toContain('Z3 ✓ proved 42 segments');
    expect(screen.getAllByRole('listitem')[2]?.getAttribute('title')).toContain('318 ms');
  });

  it('S9: the browser Leash ticks S1-S9; a recording made before S9 says S9 was not checked', () => {
    expect(ticks(approved, 'scripted', { kind: 'none' })[0]).toContain('S1-S9');
    cleanup();
    const old = ticks(approved, 'recording', { kind: 'verdict', verdict: RECORDED_APPROVED })[0];
    expect(old).toContain('S1-S8');
    expect(old).toContain('S9 not checked (recorded before S9)');
    expect(old).not.toContain('S1-S9');
    cleanup();
    const withS9 = gateVerdictSchema.parse({
      ...RECORDED_APPROVED,
      rules: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9'],
    });
    const now = ticks(approved, 'recording', { kind: 'verdict', verdict: withS9 })[0];
    expect(now).toContain('S1-S9');
    expect(now).not.toContain('not checked');
  });

  it('a gate.proof rejection: Z3 ✗ with the robot and tick; the cell checks had passed', () => {
    const t = ticks(approved, 'ros-live', { kind: 'verdict', verdict: RECORDED_PROOF_REJECTION });
    expect(t[1]).toContain('Python gate ✓');
    expect(t[2]).toContain('Z3 ✗ robot-2, tick 5');
  });

  it('timeouts, skipped proofs, gate rejections, refusals and local rejections all have words', () => {
    const timeout = gateVerdictSchema.parse({
      ...RECORDED_PROOF_REJECTION,
      proofs: { status: 'timeout', checked: 3, proved: 2, ms: 200, z3_version: '4.13.4' },
    });
    expect(ticks(approved, 'ros-live', { kind: 'verdict', verdict: timeout })[2]).toContain(
      'Z3 ✗ timed out, rejected',
    );
    cleanup();
    const gateNo = gateVerdictSchema.parse({
      status: 'rejected',
      source: 'gate',
      violations: [{ rule: 'gate.world', message: 'World mismatch.', step: -1, subject: '' }],
      proofs: { status: 'skipped', checked: 0, proved: 0, ms: 0, z3_version: '4.13.4' },
    });
    const g = ticks(approved, 'ros-live', { kind: 'verdict', verdict: gateNo });
    expect(g[1]).toContain('Python gate ✗ gate.world');
    expect(g[2]).toContain('Z3 – not run: an earlier check rejected');
    cleanup();
    const r = ticks(approved, 'ros-live', { kind: 'refused', reason: 'A plan is still running.' });
    expect(r[1]).toContain('not run: A plan is still running.');
    cleanup();
    const rejected: VerdictView = {
      kind: 'rejected',
      command: 'x',
      summary: 'x',
      violations: [{ rule: 'S1', message: 'no' }],
      failed: ['S1'],
      focus: null,
    };
    const l = ticks(rejected, 'ros-live', { kind: 'none' });
    expect(l[0]).toContain('Leash TS ✗ S1');
    expect(l[1]).toContain('not run: Leash rejected first');
    // every row carries a mark and a word, never colour alone
    for (const li of screen.getAllByRole('listitem')) {
      expect(li.querySelector('.tick-mark')?.textContent).toMatch(/[✓✗·–]/);
      expect(li.querySelector('.sr-only')?.textContent?.trim().length).toBeGreaterThan(5);
    }
  });

  it('sits in the VERDICT panel after a scripted run, with no serious axe violation', async () => {
    const store = newStore();
    const { container } = render(
      <StoreProvider store={store}>
        <VerdictPanel />
      </StoreProvider>,
    );
    await store.getState().submit(CHIPS.dock);
    const panel = await screen.findByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(panel.textContent).toContain('REJECTED'));
    const list = screen.getByRole('list', { name: 'Three independent checks' });
    expect(list.textContent).toContain('Leash TS ✗ S1');
    expect(list.textContent).toContain('Python gate · ROS only');
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(
      results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical'),
    ).toEqual([]);
  });
});

// ---------- ROS live: bridge client and the browser E-STOP (igor-amr task 18, browser part) ----------

interface Call {
  url: string;
  method: string;
  body: unknown;
}

function fakeBridge(opts: { engaged?: boolean; offline?: boolean } = {}) {
  const calls: Call[] = [];
  let engaged = opts.engaged ?? false;
  let reason = engaged ? 'bumper' : '';
  const reply = (status: number, body: unknown) =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      json: () => Promise.resolve(body),
    });
  const fn: BridgeFetch = vi.fn((url: string, init) => {
    const body: unknown = init.body === undefined ? undefined : JSON.parse(init.body);
    calls.push({ url, method: init.method, body });
    if (opts.offline === true) return Promise.reject(new TypeError('Failed to fetch'));
    const path = url.replace('http://127.0.0.1:8787', '');
    if (path === '/state') {
      return reply(200, {
        map: 'fulfilment',
        scenario: 'night-pick',
        seed: 1,
        connected: true,
        estop: { engaged, reason, source: engaged ? 'leash-bridge' : '' },
        robots: [],
      });
    }
    if (path === '/estop') {
      engaged = true;
      reason = (body as { reason?: string }).reason ?? 'E-STOP pressed in the console';
      return reply(200, { status: 'engaged', reason });
    }
    if (path === '/reset') {
      const b = body as { target?: string; reason?: string };
      if (b.reason === undefined || b.reason === '')
        return reply(400, {
          status: 'refused',
          reason: 'The reset is not valid: reason Required.',
        });
      engaged = false;
      return reply(202, { status: 'sent', target: b.target, seq: 1 });
    }
    if (path === '/plan') {
      return reply(200, { ...RECORDED_APPROVED });
    }
    return reply(404, { status: 'refused', reason: 'Not found.' });
  });
  return { fn, calls };
}

describe('bridge client', () => {
  it('parses every response with zod and turns failures into reasons', async () => {
    const ok = createBridgeClient(fakeBridge().fn);
    const s = await ok.state();
    expect(s.ok && s.value.estop.engaged).toBe(false);
    expect(await ok.reset('')).toEqual({
      ok: false,
      reason: 'The reset is not valid: reason Required.',
    });
    const off = createBridgeClient(fakeBridge({ offline: true }).fn);
    expect(await off.estop()).toEqual({
      ok: false,
      reason: 'The leash-bridge is not reachable on 127.0.0.1:8787.',
    });
    const odd = createBridgeClient(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ status: 'engaged' }),
      }),
    );
    expect(await odd.estop()).toEqual({
      ok: false,
      reason: 'The bridge sent an unexpected answer (200).',
    });
  });
});

describe('browser E-STOP', () => {
  it('is absent outside ROS live mode, where the pill says local only', () => {
    render(<App store={newStore()} speech={null} />);
    expect(screen.queryByRole('button', { name: 'E-STOP' })).toBeNull();
    expect(screen.getByTestId('ros-pill').textContent).toBe('ROS · local only');
  });

  it('in ROS live mode: E-STOP posts /estop at once, release needs a reason and posts /reset', async () => {
    const { fn, calls } = fakeBridge();
    const store = newStore({ bridge: createBridgeClient(fn) });
    const { container } = render(<App store={store} speech={null} />);
    const estop = await screen.findByRole('button', { name: 'E-STOP' });
    expect(screen.getByTestId('ros-pill').textContent).toBe('ROS · live');
    expect(store.getState().runtime).toBe('ros-live');
    await userEvent.click(estop);
    await screen.findByText('E-STOP ENGAGED');
    expect(calls.find((c) => c.url.endsWith('/estop'))).toMatchObject({
      method: 'POST',
      body: { reason: 'E-STOP pressed in the console' },
    });
    await noSerious(container);

    await userEvent.click(screen.getByRole('button', { name: 'Reset e-stop' }));
    const release = screen.getByRole('button', { name: 'Release' }) as HTMLButtonElement;
    expect(release.disabled).toBe(true);
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Reason for releasing the e-stop' }),
      'Aisle checked, clear',
    );
    await userEvent.click(release);
    await screen.findByRole('button', { name: 'E-STOP' });
    expect(calls.find((c) => c.url.endsWith('/reset'))).toMatchObject({
      method: 'POST',
      body: { target: 'fleet', reason: 'Aisle checked, clear' },
    });
  });

  it('forwards an approved plan to the gate and shows its ticks', async () => {
    const { fn, calls } = fakeBridge();
    const store = newStore({ bridge: createBridgeClient(fn) });
    await store.getState().checkRos();
    await store.getState().submit(CHIPS.charge);
    await waitFor(() => expect(store.getState().gate.kind).toBe('verdict'));
    const plan = calls.find((c) => c.url.endsWith('/plan'));
    expect(plan?.body).toMatchObject({ map: 'fulfilment', scenario: 'night-pick', seed: 1 });
    render(
      <StoreProvider store={store}>
        <VerdictPanel />
      </StoreProvider>,
    );
    const list = screen.getByRole('list', { name: 'Three independent checks' });
    expect(list.textContent).toContain('Z3 ✓ proved 42 segments');
  });

  it('says so when the bridge is offline', async () => {
    const store = newStore({ bridge: createBridgeClient(fakeBridge({ offline: true }).fn) });
    render(<App store={store} speech={null} />);
    await waitFor(() =>
      expect(screen.getByTestId('ros-pill').textContent).toBe('ROS · bridge offline'),
    );
    expect(screen.queryByRole('button', { name: 'E-STOP' })).toBeNull();
    expect(store.getState().runtime).toBe('scripted');
  });
});

async function noSerious(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
}
