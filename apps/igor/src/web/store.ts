import type { Violation } from 'leash';
import type { FetchLike, LlmAdapter, Timer } from 'leash/llm';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { igorRules } from '../domain/rules/index';
import { describeStep } from './describeStep';
import type { Cell, WarehouseState } from '../domain/types';
import type { MapId, ScenarioWorld } from '../world';
import { DEFAULT_LAYERS, type LayerId, type Layers } from './layers';
import {
  checkProxyHealth,
  createIgorLiveAdapter,
  createIgorScriptedAdapter,
  NO_PROXY_REASON,
  type HealthFetch,
} from './adapters';
import type { Focus } from './highlight';
import { runCommand, type CommandOutcome, type ReplyMeta } from './pipeline';
import { loadWorld } from './startWorld';
import { DEFAULT_MAP, DEFAULT_SCENARIO, DEFAULT_SEED, type WorldChoice } from './url';
import {
  DEFAULT_PREFS,
  loadPrefs,
  savePrefs,
  SPEEDS,
  type Speed,
  type StorageLike,
  type ViewMode,
} from './prefs';

export const HISTORY_LIMIT = 20;
export const TICKS_PER_SECOND = 4;
export const WORLD_SEED = DEFAULT_SEED;
export { SPEEDS };
export type { Speed, ViewMode };

export const RULE_IDS: readonly string[] = igorRules.map((r) => r.id);
const RULE_TEXT = new Map(igorRules.map((r) => [r.id, r.description]));
const RESERVED_TEXT: Readonly<Record<string, string>> = {
  schema: 'The plan did not match the catalog.',
  resolve: 'A name in the plan could not be matched to the warehouse.',
  internal: 'A safety check could not run, so the plan was rejected.',
};

/** One-line description of a rule id, for the checklist. */
export function ruleDescription(id: string): string {
  return RULE_TEXT.get(id) ?? RESERVED_TEXT[id] ?? id;
}

export interface ViolationView {
  rule: string;
  message: string;
}

export type VerdictView =
  | {
      kind: 'approved';
      command: string;
      summary: string;
      ticks: number;
      steps: readonly string[];
    }
  | {
      kind: 'rejected';
      command: string;
      summary: string;
      violations: readonly ViolationView[];
      failed: readonly string[];
      focus: Focus | null;
    }
  | { kind: 'no-plan'; command: string; message: string };

export interface HistoryEntry {
  id: number;
  text: string;
  status: 'approved' | 'rejected' | 'no-plan' | 'reset';
  rules: readonly string[];
  mode: 'live' | 'scripted';
}

export interface Playback {
  /** frames[0] is the world before the plan, frames[i] the world after tick i. */
  frames: readonly WarehouseState[];
  /** In ticks, 0..frames.length-1; fractional while a tick is being animated. */
  position: number;
  playing: boolean;
}

export type HealthState =
  { status: 'checking' } | { status: 'available' } | { status: 'unavailable'; reason: string };

export interface ModeBadge {
  label: 'LIVE AI' | 'DEMO · scripted';
  detail: string;
}

export interface IgorState {
  /** The authoritative world: replaced by `execute`'s result when a plan is approved. */
  world: WarehouseState;
  /** Which generated map, scenario and seed the session started from (igor-world task 9). */
  mapId: MapId;
  scenarioId: string;
  seed: number;
  /** The generated world after the scenario's events; the source of `world`. */
  generated: ScenarioWorld;
  /** Which scene layers are drawn (LAYERS panel). */
  layers: Layers;
  /** Why the URL's map, scenario or seed was ignored, shown once; null when it was fine. */
  notice: string | null;
  draft: string;
  busy: boolean;
  verdict: VerdictView | null;
  playback: Playback | null;
  speed: Speed;
  view: ViewMode;
  history: readonly HistoryEntry[];
  liveEnabled: boolean;
  health: HealthState;
  lastReply: ReplyMeta | null;

  setDraft(text: string): void;
  submit(text?: string): Promise<void>;
  play(): void;
  pause(): void;
  togglePlay(): void;
  step(): void;
  restart(): void;
  finish(): void;
  advance(dtSeconds: number): void;
  setSpeed(speed: Speed): void;
  setView(view: ViewMode): void;
  setLayer(id: LayerId, on: boolean): void;
  setLive(on: boolean): boolean;
  checkHealth(): Promise<void>;
  reset(): void;
}

export type IgorStore = StoreApi<IgorState>;

export interface StoreDeps {
  scripted?: LlmAdapter;
  /** Base URL of the proxy Worker (VITE_PROXY_URL); absent means no live mode. */
  proxyUrl?: string | undefined;
  fetch?: (FetchLike & HealthFetch) | undefined;
  timer?: Timer | undefined;
  storage?: StorageLike | undefined;
  /** Seed of the generated world (default 1); `choice.seed` wins when both are given. */
  seed?: number;
  /** Map and scenario to start on (default fulfilment / night-pick), usually from `parseWorldUrl`. */
  choice?: WorldChoice;
  /** The URL fallback reason from `parseWorldUrl`, if any. */
  notice?: string | null;
}

/** Plan steps in plain words (see describeStep). Display only. */
export const describePlanStep = describeStep;

export function viewOf(outcome: CommandOutcome, command: string): VerdictView {
  switch (outcome.kind) {
    case 'approved':
      return {
        kind: 'approved',
        command,
        summary: outcome.plan.summary,
        ticks: outcome.frames.length - 1,
        steps: outcome.plan.steps.map(describePlanStep),
      };
    case 'rejected': {
      const failed = [...new Set(outcome.violations.map((v: Violation) => v.rule))];
      return {
        kind: 'rejected',
        command,
        summary: outcome.plan.summary,
        violations: outcome.violations.map((v) => ({ rule: v.rule, message: v.message })),
        failed,
        focus: outcome.focus,
      };
    }
    case 'no-plan':
      return { kind: 'no-plan', command, message: outcome.error.message };
  }
}

function historyEntry(id: number, text: string, outcome: CommandOutcome): HistoryEntry {
  return {
    id,
    text,
    status: outcome.kind,
    rules:
      outcome.kind === 'rejected'
        ? [...new Set(outcome.violations.map((v: Violation) => v.rule))]
        : [],
    mode: outcome.meta.mode,
  };
}

/** Index of the frame the telemetry and the rules of display refer to. */
export function frameIndex(p: Playback): number {
  const last = p.frames.length - 1;
  return Math.max(0, Math.min(last, Math.floor(p.position + 1e-9)));
}

/** The world the user currently sees: the playback frame, or the authoritative world. */
export function visibleWorld(s: Pick<IgorState, 'world' | 'playback'>): WarehouseState {
  const { playback } = s;
  if (playback === null) return s.world;
  return playback.frames[frameIndex(playback)] ?? s.world;
}

export interface RobotPose {
  id: string;
  /** Fractional cell coordinates (centre of cell (x, y) is at x, y). */
  x: number;
  y: number;
  battery: number;
  carrying: boolean;
}

/** Robot positions between two frames, for smooth animation. */
export function robotPoses(s: Pick<IgorState, 'world' | 'playback'>, smooth: boolean): RobotPose[] {
  const { playback } = s;
  if (playback === null) {
    return s.world.robots.map((r) => ({
      id: r.id,
      ...r.cell,
      battery: r.battery,
      carrying: r.carrying,
    }));
  }
  const i = frameIndex(playback);
  const a = playback.frames[i];
  const b = playback.frames[i + 1];
  if (a === undefined) return [];
  const t = smooth && b !== undefined ? Math.max(0, Math.min(1, playback.position - i)) : 0;
  return a.robots.map((r) => {
    const next = b?.robots.find((o) => o.id === r.id)?.cell;
    const c: Cell = next === undefined || t === 0 ? r.cell : next;
    return {
      id: r.id,
      x: t === 0 ? r.cell.x : r.cell.x + (c.x - r.cell.x) * t,
      y: t === 0 ? r.cell.y : r.cell.y + (c.y - r.cell.y) * t,
      battery: r.battery,
      carrying: r.carrying,
    };
  });
}

export function modeBadge(s: Pick<IgorState, 'liveEnabled' | 'health' | 'lastReply'>): ModeBadge {
  const degraded = s.liveEnabled ? s.lastReply?.reason : undefined;
  if (s.liveEnabled && degraded === undefined) {
    return {
      label: 'LIVE AI',
      detail: 'Plans come from a language model; Leash still checks all of them.',
    };
  }
  if (degraded !== undefined) return { label: 'DEMO · scripted', detail: degraded };
  if (s.health.status === 'unavailable')
    return { label: 'DEMO · scripted', detail: s.health.reason };
  if (s.health.status === 'checking') {
    return { label: 'DEMO · scripted', detail: 'Works offline, no key needed.' };
  }
  return {
    label: 'DEMO · scripted',
    detail: 'Works offline, no key needed. Live AI is available.',
  };
}

function defaultFetch(): (FetchLike & HealthFetch) | undefined {
  return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined;
}

export function createIgorStore(deps: StoreDeps = {}): IgorStore {
  const choice: WorldChoice = deps.choice ?? {
    mapId: DEFAULT_MAP,
    scenarioId: DEFAULT_SCENARIO,
    seed: deps.seed ?? WORLD_SEED,
  };
  const loaded = loadWorld(choice);
  const initialWorld = (): WarehouseState => structuredClone(loaded.state);
  const scripted = deps.scripted ?? createIgorScriptedAdapter(choice.mapId);
  const fetchFn = deps.fetch ?? defaultFetch();
  const proxyUrl = deps.proxyUrl?.replace(/\/+$/, '');
  const live: LlmAdapter | undefined =
    proxyUrl !== undefined && fetchFn !== undefined
      ? createIgorLiveAdapter(proxyUrl, fetchFn)
      : undefined;
  const prefs = deps.storage === undefined ? DEFAULT_PREFS : loadPrefs(deps.storage);

  let nextId = 1;
  let runId = 0;

  return createStore<IgorState>()((set, get) => {
    const remember = (): void => {
      const { view, speed } = get();
      savePrefs(deps.storage, { view, speed });
    };

    return {
      world: initialWorld(),
      mapId: choice.mapId,
      scenarioId: choice.scenarioId,
      seed: choice.seed,
      generated: loaded.generated,
      layers: { ...DEFAULT_LAYERS },
      notice: deps.notice ?? null,
      draft: '',
      busy: false,
      verdict: null,
      playback: null,
      speed: prefs.speed,
      view: prefs.view,
      history: [],
      liveEnabled: false,
      health:
        live === undefined
          ? { status: 'unavailable', reason: NO_PROXY_REASON }
          : { status: 'checking' },
      lastReply: null,

      setDraft: (text) => set({ draft: text }),

      async submit(text) {
        const state = get();
        const command = (text ?? state.draft).trim();
        if (command === '' || state.busy) return;
        // Snap any running animation to its end: the authoritative world is already final.
        if (state.playback !== null) get().finish();
        const id = ++runId;
        set({ busy: true, draft: command });
        const { world, liveEnabled } = get();
        const outcome = await runCommand(
          { scripted, live, timer: deps.timer },
          world,
          command,
          liveEnabled,
        );
        if (id !== runId) return;
        const entry = historyEntry(nextId++, command, outcome);
        const history = [entry, ...get().history].slice(0, HISTORY_LIMIT);
        const common = {
          busy: false,
          verdict: viewOf(outcome, command),
          history,
          lastReply: outcome.meta,
        };
        if (outcome.kind === 'approved') {
          set({
            ...common,
            world: outcome.finalWorld,
            playback: {
              frames: outcome.frames,
              position: 0,
              playing: outcome.frames.length > 1,
            },
          });
        } else {
          // Rejected or not understood: nothing moves, world and robots stay as they are.
          set(common);
        }
      },

      play() {
        const p = get().playback;
        if (p === null) return;
        const last = p.frames.length - 1;
        set({
          playback: { ...p, playing: true, position: p.position >= last ? 0 : p.position },
        });
      },
      pause() {
        const p = get().playback;
        if (p !== null) set({ playback: { ...p, playing: false } });
      },
      togglePlay() {
        const p = get().playback;
        if (p === null) return;
        if (p.playing) get().pause();
        else get().play();
      },
      step() {
        const p = get().playback;
        if (p === null) return;
        const last = p.frames.length - 1;
        set({
          playback: {
            ...p,
            playing: false,
            position: Math.min(last, Math.floor(p.position + 1e-9) + 1),
          },
        });
      },
      restart() {
        const p = get().playback;
        if (p !== null) set({ playback: { ...p, position: 0, playing: p.frames.length > 1 } });
      },
      finish() {
        const p = get().playback;
        if (p === null) return;
        const last = p.frames.length - 1;
        if (p.position === last && !p.playing) return;
        set({ playback: { ...p, position: last, playing: false } });
      },
      advance(dt) {
        const p = get().playback;
        if (p === null || !p.playing || !(dt > 0)) return;
        const last = p.frames.length - 1;
        const position = p.position + dt * TICKS_PER_SECOND * get().speed;
        set({
          playback:
            position >= last ? { ...p, position: last, playing: false } : { ...p, position },
        });
      },
      setSpeed(speed) {
        set({ speed });
        remember();
      },
      setView(view) {
        set({ view });
        remember();
      },
      setLayer(id, on) {
        set({ layers: { ...get().layers, [id]: on } });
      },

      setLive(on) {
        if (!on) {
          set({ liveEnabled: false });
          return true;
        }
        if (get().health.status !== 'available') return false;
        set({ liveEnabled: true });
        return true;
      },

      async checkHealth() {
        if (proxyUrl === undefined || fetchFn === undefined) {
          set({ health: { status: 'unavailable', reason: NO_PROXY_REASON } });
          return;
        }
        set({ health: { status: 'checking' } });
        const r = await checkProxyHealth(proxyUrl, fetchFn, deps.timer);
        if (r.live) set({ health: { status: 'available' } });
        else set({ health: { status: 'unavailable', reason: r.reason }, liveEnabled: false });
      },

      reset() {
        runId++;
        const marker: HistoryEntry = {
          id: nextId++,
          text: 'World reset',
          status: 'reset',
          rules: [],
          mode: 'scripted',
        };
        set({
          history: [marker, ...get().history].slice(0, HISTORY_LIMIT),
          lastReply: null,
          world: initialWorld(),
          playback: null,
          verdict: null,
          busy: false,
          draft: '',
        });
      },
    };
  });
}
