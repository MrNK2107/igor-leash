// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { statusAt } from './replay/player';
import { replaySchema, type Replay } from './replay/replaySchema';
import { createBridgeClient, type BridgeFetch } from './ros/bridge';
import { UI_TOPICS, type SocketLike } from './ros/rosbridge';
import { RECORDING_DAMAGED, RECORDING_LOAD_FAILED, type IgorStore } from './store';
import { newStore } from './testing';
import { foxgloveUrl } from './ui/Recording';

vi.mock('./scene/Scene', () => ({ default: () => <div data-testid="scene-stub" /> }));
afterEach(cleanup);

const SITE = JSON.parse(
  readFileSync('apps/igor/public/replay/fulfilment-night-pick.replay.json', 'utf8'),
) as Replay;

/** The site recording plus a gate verdict with its Z3 summary half way through. */
function withVerdict(status: 'approved' | 'rejected' = 'approved'): Replay {
  const mid = SITE.frames[Math.floor(SITE.frames.length / 2)]?.t ?? SITE.startMs;
  return replaySchema.parse({
    ...SITE,
    events: [
      {
        t: mid,
        kind: 'verdict',
        plan_id: '3f9a1c2e7b5d4a60',
        status,
        source: 'gate',
        violations:
          status === 'approved'
            ? []
            : [
                {
                  rule: 'gate.proof',
                  message:
                    "Robot 2's straight move at tick 5 would pass within 0.3 m of the dock edge.",
                  step: 4,
                  subject: 'robot-2',
                },
              ],
        proofs: {
          status: status === 'approved' ? 'proved' : 'counterexample',
          checked: 42,
          proved: status === 'approved' ? 42 : 41,
          ms: 318,
          z3_version: '4.15.4',
        },
      },
    ],
  });
}

const recordingStore = (replay: unknown = SITE) =>
  newStore({ loadReplay: () => Promise.resolve(structuredClone(replay)) });

async function openRecording(store: IgorStore) {
  await act(async () => {
    await store.getState().setMode('recording');
  });
}

describe('Gazebo recording mode (store)', () => {
  it('loads the recording, checks its world hash and plays it', async () => {
    const store = recordingStore();
    await store.getState().setMode('recording');
    const s = store.getState();
    expect(s.mode).toBe('recording');
    expect(s.runtime).toBe('recording');
    expect(s.recording.status).toBe('ready');
    if (s.recording.status !== 'ready') return;
    expect(s.recording.playing).toBe(true);
    expect(s.recording.position).toBe(SITE.startMs);
    expect([s.mapId, s.scenarioId, s.seed]).toEqual([SITE.map, SITE.scenario, SITE.seed]);
  });

  it('plays with the normal controls: advance at speed, pause, step, restart, finish, scrub', async () => {
    const store = recordingStore();
    await store.getState().setMode('recording');
    const pos = () => {
      const r = store.getState().recording;
      return r.status === 'ready' ? r.position : NaN;
    };
    store.getState().setSpeed(2);
    store.getState().advance(0.25);
    expect(pos()).toBe(SITE.startMs + 500);
    store.getState().pause();
    store.getState().advance(1);
    expect(pos()).toBe(SITE.startMs + 500);
    store.getState().step();
    expect(pos()).toBe(SITE.frames.find((f) => f.t > SITE.startMs + 500)?.t);
    store.getState().seek(-1e9);
    expect(pos()).toBe(SITE.startMs);
    store.getState().seek(1e12);
    expect(pos()).toBe(SITE.endMs);
    store.getState().play();
    expect(pos()).toBe(SITE.startMs);
    store.getState().finish();
    expect(pos()).toBe(SITE.endMs);
    store.getState().reset();
    expect(pos()).toBe(SITE.startMs);
    store.getState().advance(1e6);
    const r = store.getState().recording;
    expect(r.status === 'ready' && !r.playing && r.position === SITE.endMs).toBe(true);
  });

  it('refuses a recording of another warehouse with the two hashes in plain words', async () => {
    const store = recordingStore({ ...SITE, worldHash: '0000000000000000' });
    await store.getState().setMode('recording');
    const r = store.getState().recording;
    expect(r.status).toBe('refused');
    if (r.status !== 'refused') return;
    expect(r.reason).toMatch(
      /different warehouse \(world hash 0000000000000000; the warehouse here is [0-9a-f]{16}\), so it is not replayed\./,
    );
  });

  it('refuses a damaged file, a missing file and an unknown map', async () => {
    const damaged = recordingStore({ ...SITE, frames: 'nope' });
    await damaged.getState().setMode('recording');
    expect(damaged.getState().recording).toEqual({ status: 'refused', reason: RECORDING_DAMAGED });
    const missing = newStore({ loadReplay: () => Promise.reject(new Error('404')) });
    await missing.getState().setMode('recording');
    expect(missing.getState().recording).toEqual({
      status: 'refused',
      reason: RECORDING_LOAD_FAILED,
    });
    const none = newStore();
    await none.getState().setMode('recording');
    expect(none.getState().recording).toEqual({ status: 'refused', reason: RECORDING_LOAD_FAILED });
    const moon = recordingStore({ ...SITE, map: 'moon-base' });
    await moon.getState().setMode('recording');
    const m = moon.getState().recording;
    expect(m.status === 'refused' && m.reason).toMatch(/moon-base/);
  });

  it('takes no commands while replaying and goes back to scripted cleanly', async () => {
    const store = recordingStore();
    await store.getState().setMode('recording');
    await store.getState().submit('Charge robot 4');
    expect(store.getState().verdict).toBeNull();
    await store.getState().setMode('scripted');
    const s = store.getState();
    expect([s.mode, s.runtime, s.recording.status]).toEqual(['scripted', 'scripted', 'off']);
    await store.getState().submit('Charge robot 4');
    expect(store.getState().verdict?.kind).toBe('approved');
  });

  it('a slow load that lands after the judge went back to scripted is ignored', async () => {
    let resolve: (v: unknown) => void = () => {};
    const store = newStore({ loadReplay: () => new Promise((r) => (resolve = r)) });
    const pending = store.getState().setMode('recording');
    await store.getState().setMode('scripted');
    resolve(structuredClone(SITE));
    await pending;
    expect(store.getState().mode).toBe('scripted');
    expect(store.getState().recording.status).toBe('off');
  });
});

describe('Gazebo recording mode (console)', () => {
  it('is one click from the top bar, with the badge, timeline and Foxglove link', async () => {
    const store = recordingStore();
    render(<App store={store} speech={null} />);
    const user = userEvent.setup();
    const sw = screen.getByRole('group', { name: 'Console mode' });
    expect(within(sw).getByRole('button', { name: 'Scripted' })).toHaveProperty(
      'ariaPressed',
      'true',
    );
    await user.click(within(sw).getByRole('button', { name: 'Gazebo recording' }));
    await waitFor(() =>
      expect(screen.getByTestId('mode-badge').textContent).toBe(
        `RECORDING · Gazebo ${SITE.recordedAt.slice(0, 10)}`,
      ),
    );
    expect(screen.queryByRole('switch', { name: /Live AI/ })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Tell the robots what to do' })).toBeNull();
    const link = screen.getByRole('link', { name: 'Open in Foxglove' });
    expect(link.getAttribute('rel')).toBe('noopener');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('href')).toMatch(
      /^https:\/\/app\.foxglove\.dev\/\?ds=remote-file&ds\.url=http%3A%2F%2F.+%2Freplay%2Ffulfilment-night-pick\.mcap$/,
    );
    expect(screen.getByText(/may ask you to sign in/)).toBeTruthy();
    const range = screen.getByRole('slider', { name: 'Recording position' });
    expect(range.getAttribute('min')).toBe(String(SITE.startMs));
    expect(range.getAttribute('max')).toBe(String(SITE.endMs));
    // the map and scenario are the recording's: changing them needs Scripted first
    expect(screen.getByRole('combobox', { name: 'Map' })).toHaveProperty('disabled', true);
  });

  it('plays with Play / Pause / Step and the readout in sim seconds', async () => {
    const store = recordingStore();
    render(<App store={store} speech={null} />);
    await openRecording(store);
    const user = userEvent.setup();
    const playback = screen.getByRole('group', { name: 'Playback' });
    await user.click(within(playback).getByRole('button', { name: /Pause/ }));
    act(() => store.getState().seek(SITE.startMs));
    await user.click(within(playback).getByRole('button', { name: 'Step one tick' }));
    const secs = ((SITE.frames[1]?.t ?? 0) - SITE.startMs) / 1000;
    expect(screen.getByLabelText('Playback position').textContent).toBe(
      `t ${secs.toFixed(1)}/${((SITE.endMs - SITE.startMs) / 1000).toFixed(1)} s`,
    );
    expect(screen.getByTestId('telemetry-state').textContent).toBe('PAUSED');
  });

  it('fills the Python gate and Z3 ticks from the recorded Verdict.proofs', async () => {
    const replay = withVerdict('approved');
    const store = recordingStore(replay);
    render(<App store={store} speech={null} />);
    await openRecording(store);
    const verdict = screen.getByRole('region', { name: 'Verdict' });
    expect(
      within(verdict).getByText('No plan had been checked yet at this point of the recording.'),
    ).toBeTruthy();
    const at = replay.events.find((e) => e.kind === 'verdict')?.t ?? 0;
    act(() => store.getState().seek(at));
    await waitFor(() => expect(within(verdict).getByText('APPROVED')).toBeTruthy());
    const ticks = within(verdict).getByRole('list', { name: 'Three independent checks' });
    expect(ticks.querySelector('[data-tick="leash"]')?.className).toContain('tick-pass');
    expect(ticks.querySelector('[data-tick="gate"]')?.className).toContain('tick-pass');
    const z3 = ticks.querySelector('[data-tick="z3"]');
    expect(z3?.className).toContain('tick-pass');
    expect(z3?.textContent).toContain('proved 42 segments');
    expect(z3?.getAttribute('title')).toContain('318 ms (Z3 4.15.4)');
    expect(within(verdict).getByText(/plan 3f9a1c2e · recorded at/)).toBeTruthy();
  });

  it('shows a recorded Z3 counterexample as a rejection with the robot and tick', async () => {
    const replay = withVerdict('rejected');
    const store = recordingStore(replay);
    render(<App store={store} speech={null} />);
    await openRecording(store);
    act(() => store.getState().seek(replay.endMs));
    const verdict = screen.getByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(within(verdict).getByText('REJECTED')).toBeTruthy());
    const z3 = verdict.querySelector('[data-tick="z3"]');
    expect(z3?.className).toContain('tick-fail');
    expect(z3?.textContent).toContain('robot-2, tick 5');
    expect(
      within(verdict).getByText('Nothing moved: the plan never reached the executor.'),
    ).toBeTruthy();
  });

  it('lists the recorded runtime violations and the fleet as Gazebo reported it', async () => {
    const store = recordingStore();
    render(<App store={store} speech={null} />);
    await openRecording(store);
    act(() => store.getState().seek(SITE.endMs));
    const verdict = screen.getByRole('region', { name: 'Verdict' });
    const v = statusAt(SITE.events, SITE.endMs).violations[0];
    expect(v).toBeDefined();
    if (v !== undefined) {
      await waitFor(() =>
        expect(within(verdict).getAllByText(v.message, { exact: false }).length).toBeGreaterThan(0),
      );
    }
    // the end of the run shows the last gate verdict in the recording, whatever its status
    const lastGate = SITE.events
      .flatMap((e) => (e.kind === 'verdict' && e.source === 'gate' ? [e] : []))
      .at(-1);
    if (lastGate === undefined) throw new Error('recording has no gate verdict');
    await waitFor(() =>
      expect(within(verdict).getByText(lastGate.status.toUpperCase())).toBeTruthy(),
    );
    expect(verdict.querySelector('[data-tick="gate"]')?.className).toContain(
      lastGate.status === 'approved' ? 'tick-pass' : 'tick-fail',
    );
    const fleet = screen.getByRole('region', { name: 'Fleet' });
    const last = SITE.frames[SITE.frames.length - 1];
    const r1 = last?.r.find((x) => x[0] === 'robot-1');
    expect(within(fleet).getAllByText(`${r1?.[10]}%`).length).toBeGreaterThan(0);
  });

  it('shows the leashed-teleop rejection and its gate tick just after it was recorded', async () => {
    const teleop = SITE.events.find(
      (e) => e.kind === 'verdict' && e.violations.some((v) => v.rule === 'gate.teleop'),
    );
    if (teleop === undefined) throw new Error('recording has no gate.teleop verdict to check');
    const store = recordingStore();
    render(<App store={store} speech={null} />);
    await openRecording(store);
    const at = teleop.t + 1;
    expect(statusAt(SITE.events, at).verdict?.t).toBe(teleop.t);
    act(() => store.getState().seek(at));
    const verdict = screen.getByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(within(verdict).getByText('REJECTED')).toBeTruthy());
    expect(verdict.querySelector('[data-tick="gate"]')?.className).toContain('tick-fail');
  });

  it('refuses on screen with the reason and a way back', async () => {
    const store = recordingStore({ ...SITE, worldHash: '0000000000000000' });
    render(<App store={store} speech={null} />);
    await openRecording(store);
    expect(screen.getByTestId('recording-refused').textContent).toMatch(/different warehouse/);
    expect(screen.getByTestId('mode-badge').textContent).toBe('RECORDING · not replayed');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Back to scripted' }));
    expect(store.getState().mode).toBe('scripted');
  });

  it('has no serious accessibility violations', async () => {
    const store = recordingStore(withVerdict('approved'));
    const { container } = render(<App store={store} speech={null} />);
    await openRecording(store);
    act(() =>
      store.getState().seek(store.getState().recording.status === 'ready' ? SITE.endMs : 0),
    );
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    const serious = results.violations.filter(
      (v) => v.impact === 'serious' || v.impact === 'critical',
    );
    expect(serious.map((v) => `${v.id}: ${v.nodes[0]?.html ?? ''}`)).toEqual([]);
  });

  it('builds the Foxglove link from the page address', () => {
    expect(foxgloveUrl('https://leash.example.dev/igor/?mode=recording')).toBe(
      'https://app.foxglove.dev/?ds=remote-file&ds.url=https%3A%2F%2Fleash.example.dev%2Figor%2Freplay%2Ffulfilment-night-pick.mcap',
    );
  });
});

// ---------- ROS live mode (igor-ros2 task 15), all against fakes ----------

class FakeSocket implements SocketLike {
  sent: string[] = [];
  onopen: ((ev: unknown) => void) | null = null;
  onclose: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  send(d: string) {
    this.sent.push(d);
  }
  close() {}
}

function liveStore(gateHash: string | 'own') {
  const sockets: FakeSocket[] = [];
  const bridgeFetch: BridgeFetch = (url) =>
    Promise.resolve({
      ok: true,
      status: 200,
      json: () =>
        Promise.resolve(
          url.endsWith('/state')
            ? {
                map: 'fulfilment',
                scenario: 'night-pick',
                seed: 1,
                connected: true,
                estop: { engaged: false, reason: '' },
              }
            : {
                status: 'approved',
                source: 'gate',
                violations: [],
                proofs: { status: 'proved', checked: 3, proved: 3, ms: 9, z3_version: '4.15.4' },
              },
        ),
    });
  const store = newStore({
    bridge: createBridgeClient(bridgeFetch),
    rosbridge: {
      socket: () => {
        const s = new FakeSocket();
        sockets.push(s);
        return s;
      },
      timers: { setTimeout: () => 0, clearTimeout: () => {} },
    },
  });
  const own = store.getState().rosLive.ownHash;
  const send = (topic: string, data: string) =>
    act(() => {
      for (const s of sockets)
        s.onmessage?.({ data: JSON.stringify({ op: 'publish', topic, msg: { data } }) });
    });
  const open = () =>
    act(() => {
      for (const s of sockets) s.onopen?.({});
    });
  return { store, sockets, send, open, hash: gateHash === 'own' ? own : gateHash };
}

const liveFrame = JSON.stringify({
  t: 5000,
  r: [['robot-1', 50500, -14500, 0, 800, 0, 0, 0, 'green', 'band_2', 77, 'following']],
});

describe('ROS live mode', () => {
  it('streams odometry, verdicts and violations over rosbridge, counting drops', async () => {
    const h = liveStore('own');
    render(<App store={h.store} speech={null} />);
    await waitFor(() => expect(h.sockets.length).toBeGreaterThan(0));
    h.open();
    h.send(UI_TOPICS.worldHash, h.hash);
    h.send(UI_TOPICS.frame, liveFrame);
    h.send(UI_TOPICS.frame, '{"t":"soon"}');
    h.send(
      UI_TOPICS.events,
      JSON.stringify({
        t: 5100,
        kind: 'violation',
        rule: 'monitor.bumper',
        message: 'Robot 1 touched something and stopped.',
        step: -1,
        subject: 'robot-1',
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('ros-pill').textContent).toBe('ROS · live fulfilment'),
    );
    expect(screen.getByTestId('ros-counts').textContent).toContain('3 messages, 1 dropped');
    const fleet = screen.getByRole('region', { name: 'Fleet' });
    expect(within(fleet).getByText('77%')).toBeTruthy();
    expect(within(fleet).getByText('following its approved path')).toBeTruthy();
    expect(screen.getByText('Robot 1 touched something and stopped.')).toBeTruthy();
    // only subscriptions on /igor/ui/** went out: the browser never publishes to ROS
    const ops = h.sockets.flatMap((s) =>
      s.sent.map((x) => JSON.parse(x) as { op: string; topic: string }),
    );
    expect(ops.every((o) => o.op === 'subscribe' && o.topic.startsWith('/igor/ui/'))).toBe(true);
  });

  it('turns sending off on a world-hash mismatch, with the reason in text', async () => {
    const h = liveStore('0000000000000000');
    render(<App store={h.store} speech={null} />);
    await waitFor(() => expect(h.sockets.length).toBeGreaterThan(0));
    h.open();
    h.send(UI_TOPICS.worldHash, h.hash);
    h.send(UI_TOPICS.frame, liveFrame);
    await waitFor(() =>
      expect(screen.getByTestId('ros-pill').textContent).toBe('ROS · hash mismatch'),
    );
    const user = userEvent.setup();
    await user.type(
      screen.getByRole('textbox', { name: 'Tell the robots what to do' }),
      'Charge robot 4',
    );
    expect(screen.getByRole('button', { name: 'Check plan' })).toHaveProperty('disabled', true);
    expect(
      screen.getByText(/Sending is off: the ROS world \(hash 0000000000000000\)/),
    ).toBeTruthy();
    await h.store.getState().submit('Charge robot 4');
    expect(h.store.getState().verdict).toBeNull();
  });
});
