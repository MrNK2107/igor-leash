import type { Plan, Violation } from 'leash';
import type { FetchLike, LlmAdapter, Timer } from 'leash/llm';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { monthlyCost } from '../domain/cost';
import { cloudCryptRules } from '../domain/rules/index';
import type { CloudState, Op } from '../domain/types';
import { seedWorld } from '../domain/world';
import {
  checkProxyHealth,
  createCloudCryptLiveAdapter,
  createCloudCryptScriptedAdapter,
  NO_PROXY_REASON,
  type HealthFetch,
} from './adapters';
import { confirmablesOf, type Confirmable } from './annotate';
import { decide, runCommand, type CommandOutcome, type Preview, type ReplyMeta } from './pipeline';

export const HISTORY_LIMIT = 20;

export const RULE_IDS: readonly string[] = cloudCryptRules.map((r) => r.id);
const RULE_TEXT = new Map(cloudCryptRules.map((r) => [r.id, r.description]));
const RESERVED_TEXT: Readonly<Record<string, string>> = {
  schema: 'The plan did not match the catalog.',
  resolve: 'A name in the plan could not be matched to a resource.',
  internal: 'A safety check could not run, so the plan was rejected.',
};

/** One-line description of a rule id, for the checklist. */
export function ruleDescription(id: string): string {
  return RULE_TEXT.get(id) ?? RESERVED_TEXT[id] ?? id;
}

export interface ViolationView {
  rule: string;
  message: string;
  /** What the violation is about (a resource id, or the grant key for C2), when it has one. */
  subject?: string | undefined;
}

export type VerdictView =
  | {
      kind: 'approved';
      command: string;
      summary: string;
      ops: readonly Op[];
      /** How many operator confirmations the approval used. */
      confirmations: number;
      costBefore: number;
      costAfter: number;
    }
  | {
      kind: 'rejected';
      command: string;
      summary: string;
      ops: readonly Op[];
      violations: readonly ViolationView[];
      /** Rule ids that failed, once each. */
      failed: readonly string[];
      /** Confirm controls offered for C2; kept across re-checks of the same plan. */
      confirmable: readonly Confirmable[];
      /** Projected monthly cost if the plan ran as written, for the budget preview. */
      projected: number | null;
    }
  | { kind: 'no-plan'; command: string; message: string };

export interface HistoryEntry {
  id: number;
  text: string;
  status: 'approved' | 'rejected' | 'no-plan' | 'reset';
  rules: readonly string[];
  mode: 'live' | 'scripted';
  confirmed: boolean;
}

export type HealthState =
  { status: 'checking' } | { status: 'available' } | { status: 'unavailable'; reason: string };

export interface ModeBadge {
  label: 'LIVE AI' | 'DEMO · scripted';
  /** The one place a degraded or unavailable reason is shown. */
  detail: string;
}

/** The rejected plan kept for re-checking with the operator's confirmations. */
export interface Pending {
  command: string;
  plan: Plan;
}

export interface CryptState {
  /** The authoritative world: replaced by `execute`'s result only when a plan is approved. */
  world: CloudState;
  draft: string;
  busy: boolean;
  verdict: VerdictView | null;
  pending: Pending | null;
  /** Operator confirmations. Only `toggleGrant` (a user click) ever adds to this. */
  grants: ReadonlySet<string>;
  history: readonly HistoryEntry[];
  liveEnabled: boolean;
  health: HealthState;
  lastReply: ReplyMeta | null;

  setDraft(text: string): void;
  submit(text?: string): Promise<void>;
  toggleGrant(key: string, on: boolean): void;
  applyWithGrants(): void;
  setLive(on: boolean): boolean;
  checkHealth(): Promise<void>;
  reset(): void;
}

export type CryptStore = StoreApi<CryptState>;

export interface StoreDeps {
  scripted?: LlmAdapter;
  /** Base URL of the proxy Worker (VITE_PROXY_URL); absent means no live mode. */
  proxyUrl?: string | undefined;
  fetch?: (FetchLike & HealthFetch) | undefined;
  timer?: Timer | undefined;
  /** Starting world; the seed world by default. Reset returns to it. */
  world?: () => CloudState;
}

const uniq = (xs: readonly string[]): string[] => [...new Set(xs)];

function violationViews(vs: readonly Violation[]): ViolationView[] {
  return vs.map((v) => ({ rule: v.rule, message: v.message, subject: v.subject }));
}

function rejectedView(
  command: string,
  plan: Plan,
  violations: readonly Violation[],
  preview: Preview,
  confirmable: readonly Confirmable[],
): VerdictView {
  return {
    kind: 'rejected',
    command,
    summary: plan.summary,
    ops: preview.ops,
    violations: violationViews(violations),
    failed: uniq(violations.map((v) => v.rule)),
    confirmable,
    projected: preview.projected,
  };
}

export function viewOf(outcome: CommandOutcome, command: string, before: CloudState): VerdictView {
  switch (outcome.kind) {
    case 'approved':
      return {
        kind: 'approved',
        command,
        summary: outcome.plan.summary,
        ops: outcome.ops,
        confirmations: 0,
        costBefore: monthlyCost(before),
        costAfter: monthlyCost(outcome.finalWorld),
      };
    case 'rejected':
      return rejectedView(
        command,
        outcome.plan,
        outcome.violations,
        outcome.preview,
        confirmablesOf(outcome.violations),
      );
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
      outcome.kind === 'rejected' ? uniq(outcome.violations.map((v: Violation) => v.rule)) : [],
    mode: outcome.meta.mode,
    confirmed: false,
  };
}

export function modeBadge(s: Pick<CryptState, 'liveEnabled' | 'health' | 'lastReply'>): ModeBadge {
  const degraded = s.liveEnabled ? s.lastReply?.reason : undefined;
  if (s.liveEnabled && degraded === undefined) {
    return { label: 'LIVE AI', detail: 'A language model plans. Leash still checks every plan.' };
  }
  if (degraded !== undefined) return { label: 'DEMO · scripted', detail: degraded };
  if (s.health.status === 'unavailable') {
    return { label: 'DEMO · scripted', detail: s.health.reason };
  }
  if (s.health.status === 'checking') {
    return { label: 'DEMO · scripted', detail: 'Works offline, no key needed.' };
  }
  return { label: 'DEMO · scripted', detail: 'Works offline. Live AI is available.' };
}

function defaultFetch(): (FetchLike & HealthFetch) | undefined {
  return typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined;
}

export function createCryptStore(deps: StoreDeps = {}): CryptStore {
  const startWorld = deps.world ?? seedWorld;
  const scripted = deps.scripted ?? createCloudCryptScriptedAdapter();
  const fetchFn = deps.fetch ?? defaultFetch();
  const proxyUrl = deps.proxyUrl?.replace(/\/+$/, '');
  const live: LlmAdapter | undefined =
    proxyUrl !== undefined && fetchFn !== undefined
      ? createCloudCryptLiveAdapter(proxyUrl, fetchFn)
      : undefined;

  let nextId = 1;
  let runId = 0;

  return createStore<CryptState>()((set, get) => {
    const remember = (entry: HistoryEntry): readonly HistoryEntry[] =>
      [entry, ...get().history].slice(0, HISTORY_LIMIT);

    return {
      world: startWorld(),
      draft: '',
      busy: false,
      verdict: null,
      pending: null,
      grants: new Set<string>(),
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
        const common = {
          busy: false,
          verdict: viewOf(outcome, command, world),
          history: remember(historyEntry(nextId++, command, outcome)),
          lastReply: outcome.meta,
          grants: new Set<string>(),
        };
        if (outcome.kind === 'approved') {
          set({ ...common, world: outcome.finalWorld, pending: null });
        } else if (outcome.kind === 'rejected') {
          // Nothing changes in the world. The plan is kept so the operator can confirm it.
          set({ ...common, pending: { command, plan: outcome.plan } });
        } else {
          set({ ...common, pending: null });
        }
      },

      toggleGrant(key, on) {
        const { verdict, grants } = get();
        if (verdict?.kind !== 'rejected') return;
        // Only controls that `verify` offered can be ticked.
        if (!verdict.confirmable.some((c) => c.key === key)) return;
        const next = new Set(grants);
        if (on) next.add(key);
        else next.delete(key);
        set({ grants: next });
      },

      applyWithGrants() {
        const { pending, verdict, grants, world, busy } = get();
        if (busy || pending === null || verdict?.kind !== 'rejected') return;
        const offered = verdict.confirmable;
        if (offered.length === 0 || !offered.every((c) => grants.has(c.key))) return;
        const given = offered.map((c) => c.key);
        // The same plan the operator reviewed: no new LLM call. `verify` has the last word.
        const decision = decide(world, pending.plan, given);
        const entry: HistoryEntry = {
          id: nextId++,
          text: pending.command,
          status: decision.kind,
          rules: decision.kind === 'rejected' ? uniq(decision.violations.map((v) => v.rule)) : [],
          mode: get().lastReply?.mode ?? 'scripted',
          confirmed: true,
        };
        if (decision.kind === 'approved') {
          set({
            world: decision.finalWorld,
            pending: null,
            grants: new Set<string>(),
            history: remember(entry),
            verdict: {
              kind: 'approved',
              command: pending.command,
              summary: pending.plan.summary,
              ops: decision.ops,
              confirmations: given.length,
              costBefore: monthlyCost(world),
              costAfter: monthlyCost(decision.finalWorld),
            },
          });
        } else {
          set({
            history: remember(entry),
            verdict: rejectedView(
              pending.command,
              pending.plan,
              decision.violations,
              decision.preview,
              offered,
            ),
          });
        }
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
          confirmed: false,
        };
        set({
          history: [marker, ...get().history].slice(0, HISTORY_LIMIT),
          lastReply: null,
          world: startWorld(),
          verdict: null,
          pending: null,
          grants: new Set<string>(),
          busy: false,
          draft: '',
        });
      },
    };
  });
}
