import type { Violation } from 'leash';
import type { FetchLike, LlmAdapter, Timer } from 'leash/llm';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { igorRules } from '../domain/rules/index';
import { describeStep } from './describeStep';
import type { Cell, Tick, WarehouseState } from '../domain/types';
import {
  MAP_IDS,
  scenarioById,
  scenariosFor,
  worldHash,
  type MapId,
  type ScenarioWorld,
} from '../world';
import type { LayerId, Layers } from './layers';
import { clampMs, frameAt, nextFrameMs, type SampledFrame } from './replay/player';
import { replaySchema, type Replay } from './replay/replaySchema';
import { sendPlan } from './ros/bridgeApi';
import { connectRosbridge, type SocketFactory, type Timers } from './ros/rosbridge';
import { initialRosLive, liveSample, reduceRos, sendBlock, type RosLive } from './ros/rosSlice';
import {
  checkProxyHealth,
  createIgorLiveAdapter,
  createIgorScriptedAdapter,
  NO_PROXY_REASON,
  type HealthFetch,
} from './adapters';
import type { Focus } from './highlight';
import type { FieldReport } from './fleetView';
import type { Selection } from './pick';
import { runCommand, type CommandOutcome, type ReplyMeta } from './pipeline';
import type { BridgeClient } from './ros/bridge';
import { loadWorld } from './startWorld';
import type { GateSlot, Runtime } from './verdictTicks';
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
  /** `reset` is a marker line (world reset, map or scenario changed), not a command. */
  status: 'approved' | 'rejected' | 'no-plan' | 'reset';
  rules: readonly string[];
  mode: 'live' | 'scripted';
}

export interface Playback {
  /** frames[0] is the world before the plan, frames[i] the world after tick i. */
  frames: readonly WarehouseState[];
  /** The approved plan's ticks (ticks[i - 1] produced frames[i]); the TASK board reads the legs. */
  ticks?: readonly Tick[];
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

/** The local leash-bridge (`?ros=1` only): ROS live mode and its latched e-stop. */
export type RosSlot =
  | { status: 'off' }
  | { status: 'connecting' }
  | { status: 'offline'; reason: string }
  | {
      status: 'live';
      connected: boolean;
      estop: { engaged: boolean; reason: string };
      /** Set while an e-stop or reset request is on its way. */
      pending: 'estop' | 'reset' | null;
      /** Why the last e-stop or reset request failed, shown next to the button. */
      error: string | null;
    };

/** Which console the judge picked in the top bar. */
export type ConsoleMode = 'scripted' | 'recording';

/** The Gazebo recording (igor-amr task 23): loading, refused with a reason, or playing. */
export type RecordingSlot =
  | { status: 'off' }
  | { status: 'loading' }
  | { status: 'refused'; reason: string }
  | {
      status: 'ready';
      replay: Replay;
      /** Simulation milliseconds, replay.startMs..replay.endMs. */
      position: number;
      playing: boolean;
    };

export const RECORDING_LOAD_FAILED =
  'The Gazebo recording could not be loaded from this site, so nothing is replayed.';
export const RECORDING_DAMAGED =
  'The Gazebo recording file is damaged or from another version, so it is not replayed.';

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
  /** What the INSPECTOR shows; null when nothing is selected. */
  selection: Selection | null;
  /** Push-to-talk opted in from the SCOPE panel (persisted, off by default). */
  voice: boolean;
  /** Browser safety-field reports per robot id (display only, written by the scene). */
  fields: Readonly<Record<string, FieldReport>>;
  /** Where plans are checked: the browser demo, or the ROS runtime behind the bridge. */
  runtime: Runtime;
  /** The ROS gate's answer for the current verdict (ROS modes only). */
  gate: GateSlot;
  ros: RosSlot;
  /** Scripted console or the Gazebo recording player. */
  mode: ConsoleMode;
  recording: RecordingSlot;
  /** What rosbridge has said (ROS live mode; `link: 'off'` otherwise). */
  rosLive: RosLive;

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
  /** Switch map (to its default scenario) or scenario: clears plan, trace and selection. */
  setMap(id: MapId): void;
  setScenario(id: string): void;
  select(sel: Selection | null): void;
  setVoice(on: boolean): void;
  setFieldReport(robot: string, report: FieldReport | null): void;
  dismissNotice(): void;
  /** Read the bridge state (ROS live mode). */
  checkRos(): Promise<void>;
  engageEstop(): Promise<void>;
  /** Release the latched e-stop for the whole fleet; the reason is required by the bridge. */
  resetEstop(reason: string): Promise<boolean>;
  /** Switch between the scripted console and the Gazebo recording (loads and checks it). */
  setMode(mode: ConsoleMode): Promise<void>;
  /** Move the recording to a simulation time (the timeline scrubber). */
  seek(ms: number): void;
  /** Open the rosbridge link (ROS live mode); returns the function that closes it. */
  connectRos(): () => void;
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
  /** `?ros=1` with a bridge client: ROS live mode (e-stop, plans forwarded to the gate). */
  bridge?: BridgeClient | undefined;
  /** Fetches the recording JSON (`replay/fulfilment-night-pick.replay.json`); absent: no recording. */
  loadReplay?: (() => Promise<unknown>) | undefined;
  /** rosbridge socket and timers for ROS live mode (with `bridge`). */
  rosbridge?: { socket: SocketFactory; timers: Timers } | undefined;
  /** Browser clock in ms for smoothing ROS frames (default 0: no smoothing). */
  now?: () => number;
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

/** Recorded or live ROS poses for the scene, or null when the browser's own plan drives it. */
export function sceneSample(
  s: Pick<IgorState, 'mode' | 'recording' | 'rosLive'>,
  now: number,
): SampledFrame | null {
  if (s.mode === 'recording') {
    return s.recording.status === 'ready'
      ? frameAt(s.recording.replay, s.recording.position)
      : null;
  }
  if (s.rosLive.link !== 'off') return liveSample(s.rosLive, now);
  return null;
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
  let choice: WorldChoice = deps.choice ?? {
    mapId: DEFAULT_MAP,
    scenarioId: DEFAULT_SCENARIO,
    seed: deps.seed ?? WORLD_SEED,
  };
  let loaded = loadWorld(choice);
  const initialWorld = (): WarehouseState => structuredClone(loaded.state);
  let scripted = deps.scripted ?? createIgorScriptedAdapter(choice.mapId);
  const fetchFn = deps.fetch ?? defaultFetch();
  const proxyUrl = deps.proxyUrl?.replace(/\/+$/, '');
  const live: LlmAdapter | undefined =
    proxyUrl !== undefined && fetchFn !== undefined
      ? createIgorLiveAdapter(proxyUrl, fetchFn)
      : undefined;
  const prefs = deps.storage === undefined ? DEFAULT_PREFS : loadPrefs(deps.storage);
  const bridge = deps.bridge;

  let nextId = 1;
  let runId = 0;
  /** Bumped on every mode switch, so a slow recording load cannot land in the wrong mode. */
  let modeRun = 0;
  const now = deps.now ?? (() => 0);

  return createStore<IgorState>()((set, get) => {
    const remember = (): void => {
      const { view, speed, layers, voice } = get();
      savePrefs(deps.storage, { view, speed, layers, voice });
    };
    const marker = (text: string): HistoryEntry => ({
      id: nextId++,
      text,
      status: 'reset',
      rules: [],
      mode: 'scripted',
    });
    /** Back to the start of the current world: no plan, no trace, nothing selected. */
    const clearRun = (text: string): void => {
      runId++;
      set({
        history: [marker(text), ...get().history].slice(0, HISTORY_LIMIT),
        lastReply: null,
        world: initialWorld(),
        playback: null,
        verdict: null,
        gate: { kind: 'none' },
        selection: null,
        fields: {},
        busy: false,
        draft: '',
      });
    };
    const loadChoice = (next: WorldChoice, text: string): void => {
      const mapChanged = next.mapId !== choice.mapId;
      choice = next;
      loaded = loadWorld(choice);
      if (mapChanged && deps.scripted === undefined) {
        scripted = createIgorScriptedAdapter(choice.mapId);
      }
      set({
        mapId: choice.mapId,
        scenarioId: choice.scenarioId,
        seed: choice.seed,
        generated: loaded.generated,
        notice: null,
        rosLive: reduceRos(get().rosLive, { type: 'world', hash: worldHash(loaded.generated) }),
      });
      clearRun(text);
    };
    const patchRos = (patch: Partial<Extract<RosSlot, { status: 'live' }>>): void => {
      const r = get().ros;
      if (r.status === 'live') set({ ros: { ...r, ...patch } });
    };
    type Ready = Extract<RecordingSlot, { status: 'ready' }>;
    /** The recording when it is playing in recording mode, else null. */
    const rec = (): Ready | null => {
      const r = get().recording;
      return get().mode === 'recording' && r.status === 'ready' ? r : null;
    };
    const patchRec = (patch: Partial<Omit<Ready, 'status' | 'replay'>>): void => {
      const r = rec();
      if (r !== null) set({ recording: { ...r, ...patch } });
    };
    const scriptedRuntime = (): Runtime => (get().ros.status === 'live' ? 'ros-live' : 'scripted');
    const leaveRecording = (): void => {
      modeRun++;
      set({ mode: 'scripted', recording: { status: 'off' }, runtime: scriptedRuntime() });
    };
    const refuse = (id: number, reason: string): void => {
      if (id !== modeRun) return;
      set({ recording: { status: 'refused', reason } });
    };
    /** In ROS live mode an approved plan goes on to the bridge, the Python gate and Z3. */
    const forward = async (id: number, plan: unknown): Promise<void> => {
      if (bridge === undefined || get().ros.status !== 'live') return;
      set({ gate: { kind: 'waiting' } });
      const r = await sendPlan(bridge, get().rosLive, {
        map: choice.mapId,
        scenario: choice.scenarioId,
        seed: choice.seed,
        plan,
      });
      if (id !== runId) return;
      set({
        gate: r.ok ? { kind: 'verdict', verdict: r.value } : { kind: 'refused', reason: r.reason },
      });
    };

    return {
      world: initialWorld(),
      mapId: choice.mapId,
      scenarioId: choice.scenarioId,
      seed: choice.seed,
      generated: loaded.generated,
      layers: { ...prefs.layers },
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
      selection: null,
      voice: prefs.voice,
      fields: {},
      runtime: 'scripted',
      gate: { kind: 'none' },
      ros: bridge === undefined ? { status: 'off' } : { status: 'connecting' },
      mode: 'scripted',
      recording: { status: 'off' },
      rosLive: initialRosLive(worldHash(loaded.generated), false),

      setDraft: (text) => set({ draft: text }),

      async submit(text) {
        const state = get();
        const command = (text ?? state.draft).trim();
        if (command === '' || state.busy) return;
        // the recording is playback only; a ROS world that is not this one gets nothing
        if (state.mode === 'recording' || sendBlock(state.rosLive) !== null) return;
        // Snap any running animation to its end: the authoritative world is already final.
        if (state.playback !== null) get().finish();
        const id = ++runId;
        set({ busy: true, draft: command, gate: { kind: 'none' } });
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
            fields: {},
            playback: {
              frames: outcome.frames,
              ticks: outcome.verified.actions,
              position: 0,
              playing: outcome.frames.length > 1,
            },
          });
          void forward(id, outcome.plan);
        } else {
          // Rejected or not understood: nothing moves, world and robots stay as they are.
          set(common);
        }
      },

      play() {
        if (get().mode === 'recording') {
          const r = rec();
          if (r !== null) {
            const end = r.position >= r.replay.endMs;
            patchRec({ playing: true, position: end ? r.replay.startMs : r.position });
          }
          return;
        }
        const p = get().playback;
        if (p === null) return;
        const last = p.frames.length - 1;
        set({
          playback: { ...p, playing: true, position: p.position >= last ? 0 : p.position },
        });
      },
      pause() {
        if (get().mode === 'recording') {
          patchRec({ playing: false });
          return;
        }
        const p = get().playback;
        if (p !== null) set({ playback: { ...p, playing: false } });
      },
      togglePlay() {
        if (get().mode === 'recording') {
          const r = rec();
          if (r === null) return;
          if (r.playing) get().pause();
          else get().play();
          return;
        }
        const p = get().playback;
        if (p === null) return;
        if (p.playing) get().pause();
        else get().play();
      },
      step() {
        if (get().mode === 'recording') {
          const r = rec();
          if (r !== null) patchRec({ playing: false, position: nextFrameMs(r.replay, r.position) });
          return;
        }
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
        if (get().mode === 'recording') {
          const r = rec();
          if (r !== null) patchRec({ position: r.replay.startMs, playing: true });
          return;
        }
        const p = get().playback;
        if (p !== null) set({ playback: { ...p, position: 0, playing: p.frames.length > 1 } });
      },
      finish() {
        if (get().mode === 'recording') {
          const r = rec();
          if (r !== null) patchRec({ position: r.replay.endMs, playing: false });
          return;
        }
        const p = get().playback;
        if (p === null) return;
        const last = p.frames.length - 1;
        if (p.position === last && !p.playing) return;
        set({ playback: { ...p, position: last, playing: false } });
      },
      advance(dt) {
        if (get().mode === 'recording') {
          const r = rec();
          if (r === null || !r.playing || !(dt > 0)) return;
          // simulation time at the chosen speed: 1x is Gazebo's own clock
          const position = r.position + dt * 1000 * get().speed;
          patchRec(
            position >= r.replay.endMs
              ? { position: r.replay.endMs, playing: false }
              : { position },
          );
          return;
        }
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
        remember();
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
        if (get().mode === 'recording') {
          get().restart();
          return;
        }
        clearRun('World reset');
      },

      setMap(id) {
        const first = scenariosFor(id)[0]?.id;
        if (first === undefined) return;
        if (get().mode === 'recording') leaveRecording();
        const scenarioId = id === DEFAULT_MAP ? DEFAULT_SCENARIO : first;
        loadChoice({ mapId: id, scenarioId, seed: choice.seed }, `Map changed: ${id}`);
      },
      setScenario(id) {
        const scenario = scenarioById(choice.mapId, id);
        if (scenario === undefined || id === choice.scenarioId) return;
        if (get().mode === 'recording') leaveRecording();
        loadChoice({ ...choice, scenarioId: id }, `Scenario changed: ${scenario.name}`);
      },
      select(sel) {
        const cur = get().selection;
        if (cur?.kind === sel?.kind && cur?.id === sel?.id) return;
        set({ selection: sel });
      },
      setVoice(on) {
        set({ voice: on });
        remember();
      },
      setFieldReport(robot, report) {
        const cur = get().fields[robot];
        if (report === null) {
          if (cur === undefined) return;
          const next = { ...get().fields };
          delete next[robot];
          set({ fields: next });
          return;
        }
        if (
          cur !== undefined &&
          cur.state === report.state &&
          cur.cause === report.cause &&
          cur.distance === report.distance
        )
          return;
        set({ fields: { ...get().fields, [robot]: report } });
      },
      dismissNotice() {
        set({ notice: null });
      },

      async checkRos() {
        if (bridge === undefined) return;
        const r = await bridge.state();
        if (!r.ok) {
          set({
            ros: { status: 'offline', reason: r.reason },
            runtime: get().mode === 'recording' ? 'recording' : 'scripted',
          });
          return;
        }
        const prev = get().ros;
        set({
          runtime: get().mode === 'recording' ? 'recording' : 'ros-live',
          ros: {
            status: 'live',
            connected: r.value.connected,
            estop: { engaged: r.value.estop.engaged, reason: r.value.estop.reason },
            pending: prev.status === 'live' ? prev.pending : null,
            error: prev.status === 'live' ? prev.error : null,
          },
        });
      },
      async engageEstop() {
        if (bridge === undefined || get().ros.status !== 'live') return;
        patchRos({ pending: 'estop', error: null });
        // the robots stop now; the browser playback stops with them
        get().pause();
        const r = await bridge.estop('E-STOP pressed in the console');
        if (r.ok) patchRos({ pending: null, estop: { engaged: true, reason: r.value.reason } });
        else patchRos({ pending: null, error: `E-stop not confirmed: ${r.reason}` });
      },
      async resetEstop(reason) {
        const why = reason.trim();
        if (bridge === undefined || get().ros.status !== 'live' || why === '') return false;
        patchRos({ pending: 'reset', error: null });
        const r = await bridge.reset(why);
        if (!r.ok) {
          patchRos({ pending: null, error: `Reset refused: ${r.reason}` });
          return false;
        }
        patchRos({ pending: null });
        await get().checkRos();
        return true;
      },

      async setMode(mode) {
        const cur = get();
        if (mode === 'scripted') {
          if (cur.mode === 'scripted') return;
          leaveRecording();
          clearRun('Back to the scripted console');
          return;
        }
        if (cur.mode === 'recording' && cur.recording.status !== 'refused') return;
        const id = ++modeRun;
        runId++;
        set({
          mode: 'recording',
          runtime: 'recording',
          recording: { status: 'loading' },
          playback: null,
          verdict: null,
          gate: { kind: 'none' },
          busy: false,
          fields: {},
        });
        if (deps.loadReplay === undefined) {
          refuse(id, RECORDING_LOAD_FAILED);
          return;
        }
        let raw: unknown;
        try {
          raw = await deps.loadReplay();
        } catch {
          refuse(id, RECORDING_LOAD_FAILED);
          return;
        }
        if (id !== modeRun) return;
        const parsed = replaySchema.safeParse(raw);
        if (!parsed.success) {
          refuse(id, RECORDING_DAMAGED);
          return;
        }
        const replay = parsed.data;
        const mapId = MAP_IDS.find((m) => m === replay.map);
        if (mapId === undefined || scenarioById(mapId, replay.scenario) === undefined) {
          refuse(
            id,
            `The recording is of ${replay.map} / ${replay.scenario}, which this console does not have, so it is not replayed.`,
          );
          return;
        }
        const next = { mapId, scenarioId: replay.scenario, seed: replay.seed };
        if (
          next.mapId !== choice.mapId ||
          next.scenarioId !== choice.scenarioId ||
          next.seed !== choice.seed
        ) {
          loadChoice(next, 'Gazebo recording opened');
        } else {
          clearRun('Gazebo recording opened');
        }
        const own = worldHash(get().generated);
        if (own !== replay.worldHash) {
          refuse(
            id,
            `This recording was made on a different warehouse (world hash ${replay.worldHash}; the warehouse here is ${own}), so it is not replayed.`,
          );
          return;
        }
        set({
          recording: { status: 'ready', replay, position: replay.startMs, playing: true },
        });
      },

      seek(ms) {
        const r = rec();
        if (r !== null && Number.isFinite(ms)) patchRec({ position: clampMs(r.replay, ms) });
      },

      connectRos() {
        const rb = deps.rosbridge;
        if (rb === undefined || bridge === undefined) return () => {};
        set({ rosLive: initialRosLive(worldHash(get().generated), true) });
        const dispatch = (a: Parameters<typeof reduceRos>[1]) =>
          set({ rosLive: reduceRos(get().rosLive, a) });
        const client = connectRosbridge(
          rb.socket,
          {
            onMessage(message) {
              dispatch({ type: 'message', message, at: now() });
              // a verdict carried by rosbridge answers a plan still waiting for the gate
              if (message.kind === 'event' && message.event.kind === 'verdict') {
                if (get().gate.kind === 'waiting') {
                  set({ gate: { kind: 'verdict', verdict: message.event } });
                }
              }
            },
            onLink: (state) => dispatch({ type: 'link', state }),
            onDropped: (reason) => dispatch({ type: 'dropped', reason }),
          },
          rb.timers,
        );
        return () => client.close();
      },
    };
  });
}
