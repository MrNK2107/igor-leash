// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyEvents, buildWorld, scenarioById } from '../world';
import { App } from './App';
import { StoreProvider } from './context';
import { fleetRows } from './fleetView';
import { inspect } from './inspect';
import { DEFAULT_LAYERS } from './layers';
import { pickAt, rayToFloor, selectionRects } from './pick';
import { DEFAULT_PREFS, loadPrefs, PREFS_KEY, type StorageLike } from './prefs';
import type { IgorStore } from './store';
import { CHIPS, newStore } from './testing';
import { FleetPanel } from './ui/FleetPanel';
import { InspectorPanel } from './ui/InspectorPanel';
import { LayersPanel } from './ui/LayersPanel';
import { type RecognitionLike } from './ui/Mic';
import { parseWorldUrl } from './url';

vi.mock('./scene/Scene', () => ({ default: () => <div data-testid="scene-stub" /> }));

afterEach(cleanup);

class MemoryStorage implements StorageLike {
  private readonly m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
}

function renderWith(store: IgorStore, ui: React.ReactNode) {
  return render(<StoreProvider store={store}>{ui}</StoreProvider>);
}

async function noSeriousAxe(container: HTMLElement) {
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
}

const scenario = scenarioById('fulfilment', 'night-pick');
if (scenario === undefined) throw new Error('night-pick missing');
const world = applyEvents(buildWorld('fulfilment', 1), scenario);

describe('LAYERS panel', () => {
  it('toggles a layer in the store and remembers it, validated on read', async () => {
    const storage = new MemoryStorage();
    const store = newStore({ storage });
    renderWith(store, <LayersPanel />);
    const racking = screen.getByRole('checkbox', { name: 'Racking' }) as HTMLInputElement;
    expect(racking.checked).toBe(true);
    await userEvent.click(racking);
    expect(store.getState().layers.racking).toBe(false);
    expect(newStore({ storage }).getState().layers.racking).toBe(false);
    // a stored layer of the wrong type falls back to the defaults, an unknown id is ignored
    storage.setItem(
      PREFS_KEY,
      JSON.stringify({ view: 'top', speed: 2, layers: { racking: 'no' }, voice: true }),
    );
    expect(loadPrefs(storage)).toEqual(DEFAULT_PREFS);
    storage.setItem(
      PREFS_KEY,
      JSON.stringify({ view: 'top', speed: 2, layers: { people: false, wind: true } }),
    );
    expect(loadPrefs(storage).layers).toEqual({ ...DEFAULT_LAYERS, people: false });
  });
});

describe('FLEET and INSPECTOR', () => {
  it('a fleet row click selects the robot and the inspector shows its battery', async () => {
    const store = newStore();
    renderWith(
      store,
      <>
        <FleetPanel />
        <InspectorPanel />
      </>,
    );
    const inspector = screen.getByRole('region', { name: 'Inspector' });
    expect(inspector.textContent).toContain('Click a robot');
    const rows = screen.getAllByRole('button', { pressed: false });
    expect(rows).toHaveLength(6);
    await userEvent.click(screen.getByRole('button', { name: /R4/ }));
    expect(store.getState().selection).toEqual({ kind: 'robot', id: 'robot-4' });
    expect(inspector.textContent).toContain('R4 · robot-4');
    expect(inspector.textContent).toContain('Battery64 %');
    expect(screen.getByRole('button', { name: /R4/ }).getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Clear the selection' }));
    expect(store.getState().selection).toBeNull();
  });

  it('explains a stopped safety field in the inspector, never as a bug', () => {
    const store = newStore();
    store.getState().select({ kind: 'robot', id: 'robot-1' });
    store.getState().setFieldReport('robot-1', {
      state: 'stopped',
      cause: 'robot-2',
      distance: 0.8,
    });
    renderWith(store, <InspectorPanel />);
    const text = screen.getByRole('region', { name: 'Inspector' }).textContent ?? '';
    expect(text).toContain('Stopped by the safety field: robot-2 at 0.8 m.');
    expect(text).toContain('Leash already approved the plan');
    store.getState().setFieldReport('robot-1', null);
    expect(store.getState().fields).toEqual({});
  });

  it('shows the fleet task from the plan while it plays', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.charge);
    const s = store.getState();
    const rows = fleetRows(s.world, s.playback);
    expect(rows.find((r) => r.id === 'robot-4')?.task).toMatch(/^to charger \d/);
    expect(rows.find((r) => r.id === 'robot-1')?.task).toBe('idle');
    expect(new Set(rows.map((r) => r.colour)).size).toBe(6);
  });
});

describe('scene picking (pure)', () => {
  it('names what is under a floor point, smallest and most specific first', () => {
    const charger = world.chargers[0];
    const dock = world.docks[0];
    const aisle = world.aisles[0];
    if (charger === undefined || dock === undefined || aisle === undefined) throw new Error('map');
    expect(pickAt(world, charger.cell.x + 0.5, charger.cell.y + 0.5)).toEqual({
      kind: 'charger',
      id: charger.id,
    });
    const a = dock.apron;
    expect(pickAt(world, (a.x0 + a.x1) / 2, (a.z0 + a.z1) / 2)?.kind).toBe('dock');
    const r = aisle.rect;
    const mid = pickAt(world, (r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2);
    expect(mid !== null && ['aisle', 'zone'].includes(mid.kind)).toBe(true);
    expect(pickAt(world, -50, -50)).toBeNull();
    expect(selectionRects(world, { kind: 'dock', id: dock.id })).toEqual([dock.apron]);
  });

  it('a camera ray stops on the top of a rack before the floor behind it', () => {
    const rack = world.racks[0];
    if (rack === undefined) throw new Error('no rack');
    const cx = (rack.rect.x0 + rack.rect.x1) / 2;
    const cz = (rack.rect.z0 + rack.rect.z1) / 2;
    // looking straight down onto the rack: the hit is on the rack, so the rack is picked
    const down = rayToFloor(world, [cx, 40, cz], [0, -1, 0]);
    expect(down).not.toBeNull();
    expect(pickAt(world, down?.x ?? 0, down?.z ?? 0)).toEqual({ kind: 'rack', id: rack.id });
    // a slanted ray that hits the rack's side gives a point on the rack, not the floor beyond
    const slant = rayToFloor(world, [cx - 20, 3, cz], [1, -0.05, 0]);
    expect(slant?.x ?? 0).toBeCloseTo(rack.rect.x0, 3);
    expect(rayToFloor(world, [0, 10, 0], [0, 1, 0])).toBeNull();
  });

  it('describes zones with their rule', () => {
    const z = world.zones.find((x) => x.kind === 'no-go');
    if (z === undefined) throw new Error('no no-go zone');
    const s = newStore().getState();
    const f = inspect(world, s.world, { kind: 'zone', id: z.id }, fleetRows(s.world, null), {});
    expect(f?.kind).toBe('No-go zone');
    expect(f?.note).toContain('S1');
  });
});

describe('map and scenario', () => {
  it('a scenario or map change clears the plan, trace and selection and adds a history marker', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.charge);
    store.getState().select({ kind: 'robot', id: 'robot-4' });
    expect(store.getState().playback).not.toBeNull();
    store.getState().setScenario('blocked-aisle');
    let s = store.getState();
    expect(s.scenarioId).toBe('blocked-aisle');
    expect(s.playback).toBeNull();
    expect(s.verdict).toBeNull();
    expect(s.selection).toBeNull();
    expect(s.generated.incidents.length).toBeGreaterThan(0);
    expect(s.world.robots.find((r) => r.id === 'robot-5')?.battery).toBe(18);
    expect(s.history[0]).toMatchObject({
      status: 'reset',
      text: 'Scenario changed: Blocked aisle',
    });

    await store.getState().submit(CHIPS.charge);
    store.getState().setMap('fulfilment');
    s = store.getState();
    expect(s.scenarioId).toBe('night-pick');
    expect(s.playback).toBeNull();
    expect(s.history[0]).toMatchObject({ status: 'reset', text: 'Map changed: fulfilment' });
    expect(s.history.map((h) => h.status)).toEqual(['reset', 'approved', 'reset', 'approved']);
  });

  it('the top bar selects change the scenario', async () => {
    const store = newStore();
    render(<App store={store} speech={null} />);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Scenario' }),
      'blocked-aisle',
    );
    expect(store.getState().scenarioId).toBe('blocked-aisle');
    expect(screen.getByText('Scenario changed: Blocked aisle')).toBeTruthy();
    expect((screen.getByRole('combobox', { name: 'Map' }) as HTMLSelectElement).value).toBe(
      'fulfilment',
    );
  });

  it('an invalid ?map= falls back to fulfilment with one visible reason', async () => {
    const u = parseWorldUrl('?map=moon');
    expect(u.mapId).toBe('fulfilment');
    const store = newStore({
      choice: { mapId: u.mapId, scenarioId: u.scenarioId, seed: u.seed },
      notice: u.reason,
    });
    render(<App store={store} speech={null} />);
    expect(
      screen.getAllByText('Unknown map in the link, showing fulfilment instead.'),
    ).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText(/Unknown map/)).toBeNull();
  });
});

// ---------- voice push-to-talk (igor-amr task 22) ----------

let instance:
  (RecognitionLike & { fire(text: string): void; start: ReturnType<typeof vi.fn> }) | undefined;
const current = () => instance;
class FakeRecognition implements RecognitionLike {
  lang = '';
  interimResults = true;
  maxAlternatives = 0;
  onresult: RecognitionLike['onresult'] = null;
  onend: RecognitionLike['onend'] = null;
  onerror: RecognitionLike['onerror'] = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  constructor() {
    instance = this as unknown as typeof instance;
  }
  fire(text: string) {
    this.onresult?.({ results: [[{ transcript: text }]] });
  }
}

describe('push-to-talk', () => {
  it('is hidden by default; enabling it in SCOPE shows the button and the note', async () => {
    const storage = new MemoryStorage();
    const store = newStore({ storage });
    render(<App store={store} speech={FakeRecognition} />);
    expect(screen.queryByRole('button', { name: 'Hold to talk' })).toBeNull();
    expect(screen.queryByText(/sends the audio to Google/)).toBeNull();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Push-to-talk voice commands' }));
    expect(screen.getByRole('button', { name: 'Hold to talk' })).toBeTruthy();
    expect(
      screen.getByText(
        "Voice uses your browser's speech service; Chrome sends the audio to Google.",
      ),
    ).toBeTruthy();
    // persisted
    expect(newStore({ storage }).getState().voice).toBe(true);
  });

  it('holding the button listens; the transcript fills the command box and is not submitted', async () => {
    const store = newStore();
    store.getState().setVoice(true);
    render(<App store={store} speech={FakeRecognition} />);
    const ptt = screen.getByRole('button', { name: 'Hold to talk' });
    act(() => {
      ptt.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }));
    });
    expect(instance?.start).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /Listening/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    act(() => instance?.fire(CHIPS.charge));
    act(() => {
      ptt.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }));
    });
    expect(store.getState().draft).toBe(CHIPS.charge);
    expect(
      (screen.getByRole('textbox', { name: /tell the robots/i }) as HTMLInputElement).value,
    ).toBe(CHIPS.charge);
    expect(store.getState().history).toHaveLength(0);
    expect(store.getState().verdict).toBeNull();
    expect(screen.getByRole('button', { name: 'Hold to talk' })).toBeTruthy();
  });

  it('holding Space outside a text field talks too', () => {
    const store = newStore();
    store.getState().setVoice(true);
    render(<App store={store} speech={FakeRecognition} />);
    instance = undefined;
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
    });
    expect(current()?.start).toHaveBeenCalled();
    act(() => current()?.fire('Charge robot 5'));
    act(() => {
      document.body.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true }));
    });
    expect(store.getState().draft).toBe('Charge robot 5');
    expect(store.getState().history).toHaveLength(0);
  });

  it('without Web Speech there is no button and SCOPE says so', () => {
    const store = newStore();
    store.getState().setVoice(true);
    render(<App store={store} speech={null} />);
    expect(screen.queryByRole('button', { name: /hold to talk/i })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: /push-to-talk/i })).toBeNull();
    expect(
      within(screen.getByRole('region', { name: 'Scope' })).getByText(
        'Voice needs Chrome or Edge.',
      ),
    ).toBeTruthy();
  });

  it('has no serious axe violations with voice on', async () => {
    const store = newStore();
    store.getState().setVoice(true);
    const { container } = render(<App store={store} speech={FakeRecognition} />);
    await screen.findByTestId('scene-stub');
    store.getState().select({ kind: 'robot', id: 'robot-2' });
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Inspector' }).textContent).toContain('robot-2'),
    );
    await noSeriousAxe(container);
  });
});
