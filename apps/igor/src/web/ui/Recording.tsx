import { useMemo } from 'react';
import { useIgor, useIgorStore } from '../context';
import {
  frameAt,
  markers,
  recordedDate,
  secondsText,
  statusAt,
  type RecordedStatus,
} from '../replay/player';
import { REPLAY_MCAP, type Replay } from '../replay/replaySchema';
import type { VerdictEvent, ViolationEvent } from '../ros/frames';
import type { ConsoleMode, IgorState } from '../store';
import { verdictTicks, type LocalVerdict } from '../verdictTicks';
import { Pill } from './Pill';
import { TickList } from './VerdictTicks';

/**
 * The Gazebo recording mode (igor-amr task 23): the top-bar switch, the timeline dock with the
 * Foxglove link, and the VERDICT and TELEMETRY panels as the recording says at the play head.
 */

export const FOXGLOVE_NOTE = 'Foxglove opens in a new tab and may ask you to sign in.';

/** Foxglove's remote-file link for the recording's MCAP, served by this site. */
export function foxgloveUrl(pageUrl: string): string {
  const mcap = new URL(REPLAY_MCAP, pageUrl).href;
  return `https://app.foxglove.dev/?ds=remote-file&ds.url=${encodeURIComponent(mcap)}`;
}

/** The badge text: `RECORDING · Gazebo <date>` once loaded. */
export function recordingBadge(s: Pick<IgorState, 'recording'>): { label: string; detail: string } {
  const r = s.recording;
  if (r.status === 'ready') {
    const secs = secondsText(r.replay.endMs - r.replay.startMs);
    return {
      label: `RECORDING · Gazebo ${recordedDate(r.replay)}`,
      detail: `Gazebo run: ${r.replay.frames[0]?.r.length ?? 0} robots, ${secs} s sim time.`,
    };
  }
  if (r.status === 'refused') return { label: 'RECORDING · not replayed', detail: r.reason };
  return { label: 'RECORDING · loading', detail: 'Loading the Gazebo recording.' };
}

/** "Scripted | Gazebo recording" in the top bar: one click to the real ROS run. */
export function ModeSwitch() {
  const store = useIgorStore();
  const mode = useIgor((s) => s.mode);
  const pick = (m: ConsoleMode) => void store.getState().setMode(m);
  return (
    <div className="seg mode-switch" role="group" aria-label="Console mode">
      <button
        type="button"
        className="btn"
        aria-pressed={mode === 'scripted'}
        title="Type or pick a command; Leash checks it in this browser."
        onClick={() => pick('scripted')}
      >
        Scripted
      </button>
      <button
        type="button"
        className="btn"
        aria-pressed={mode === 'recording'}
        aria-label="Gazebo recording"
        title="Replay a real ROS 2 + Gazebo run: odometry, lidar and the three verdicts as recorded."
        onClick={() => pick('recording')}
      >
        Gazebo
      </button>
    </div>
  );
}

const MARKER_WORD = {
  approved: 'approved',
  rejected: 'rejected',
  violation: 'violation',
  estop: 'e-stop',
  release: 'e-stop released',
} as const;

function Timeline(props: { replay: Replay; position: number }) {
  const store = useIgorStore();
  const { replay, position } = props;
  const marks = useMemo(() => markers(replay), [replay]);
  const kinds = [...new Set(marks.map((m) => m.kind))];
  const now = secondsText(position - replay.startMs);
  const total = secondsText(replay.endMs - replay.startMs);
  return (
    <div className="rec-timeline">
      <span className="rec-time mono" aria-hidden="true">
        {now} s
      </span>
      <div className="rec-track">
        <div className="rec-markers" aria-hidden="true">
          {marks.map((m, i) => (
            <span
              key={`${m.t}:${i}`}
              className={`rec-marker rec-marker-${m.kind}`}
              style={{ left: `${m.at * 100}%` }}
              title={m.label}
            />
          ))}
        </div>
        <input
          type="range"
          className="rec-range"
          min={replay.startMs}
          max={replay.endMs}
          step={100}
          value={Math.round(position)}
          aria-label="Recording position"
          aria-valuetext={`${now} of ${total} seconds`}
          onChange={(e) => store.getState().seek(Number(e.target.value))}
        />
      </div>
      <span className="rec-time mono" aria-hidden="true">
        {total} s
      </span>
      {kinds.length === 0 ? null : (
        <ul className="rec-key" aria-label="Timeline markers">
          {kinds.map((k) => (
            <li key={k}>
              <span className={`rec-marker rec-marker-${k} rec-marker-key`} aria-hidden="true" />
              {MARKER_WORD[k]}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Replaces the command dock in recording mode: what this is, the timeline, Foxglove. */
export function RecordingDock() {
  const store = useIgorStore();
  const recording = useIgor((s) => s.recording);
  const name = useIgor((s) => s.generated.name);
  const href =
    typeof document === 'undefined'
      ? foxgloveUrl('http://localhost/')
      : foxgloveUrl(document.baseURI);
  if (recording.status !== 'ready') {
    return (
      <div className="rec-dock" role="status">
        <p className="rec-desc">
          {recording.status === 'refused' ? recording.reason : 'Loading the Gazebo recording.'}
        </p>
        {recording.status === 'refused' ? (
          <button
            type="button"
            className="btn"
            onClick={() => void store.getState().setMode('scripted')}
          >
            Back to scripted
          </button>
        ) : null}
      </div>
    );
  }
  const { replay } = recording;
  return (
    <div className="rec-dock">
      <div className="rec-head">
        <span className="rec-label">Gazebo recording</span>
        <p className="rec-desc">
          A ROS 2 Jazzy + Gazebo Harmonic run on {name} ({replay.scenario}), recorded{' '}
          <span className="mono">{recordedDate(replay)}</span>: odometry, lidar, lights and the
          three verdicts as they happened. Playback only; commands are off here.
        </p>
        <a className="btn rec-foxglove" href={href} target="_blank" rel="noopener">
          Open in Foxglove
        </a>
        <span className="rec-note">{FOXGLOVE_NOTE}</span>
      </div>
      <Timeline replay={replay} position={recording.position} />
    </div>
  );
}

/** The recorded state at the play head, re-read at most 10 times a second. */
function useRecorded(): { replay: Replay; status: RecordedStatus; position: number } | null {
  const store = useIgorStore();
  const key = useIgor((s) =>
    s.recording.status === 'ready' ? Math.floor(s.recording.position / 100) : -1,
  );
  const replay = useIgor((s) => (s.recording.status === 'ready' ? s.recording.replay : null));
  return useMemo(() => {
    const r = store.getState().recording;
    if (replay === null || r.status !== 'ready' || key < 0) return null;
    return { replay, status: statusAt(replay.events, r.position), position: r.position };
  }, [store, replay, key]);
}

function localOf(v: VerdictEvent): LocalVerdict {
  // the gate only ever sees plans Leash approved and the bridge signed
  if (v.source === 'leash' && v.status === 'rejected') {
    return { kind: 'rejected', failed: [...new Set(v.violations.map((x) => x.rule))] };
  }
  return { kind: 'approved' };
}

/** Runtime violations (monitor, collision monitor), newest first. */
export function RuntimeViolations(props: { items: readonly ViolationEvent[]; origin: number }) {
  if (props.items.length === 0) return null;
  return (
    <div className="runtime">
      <h3 className="runtime-title">Runtime monitor</h3>
      <ul className="violations" aria-label="Runtime violations">
        {props.items.map((v, i) => (
          <li key={`${v.t}:${i}`}>
            <span className="rule-badge mono">{v.rule}</span>
            <span>
              {v.message} <span className="muted mono">{secondsText(v.t - props.origin)} s</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** VERDICT in recording mode: the latest recorded verdict, its three ticks, the monitor. */
export function RecordedVerdict() {
  const recording = useIgor((s) => s.recording.status);
  const reason = useIgor((s) => (s.recording.status === 'refused' ? s.recording.reason : ''));
  const rec = useRecorded();
  if (recording === 'refused') {
    return (
      <>
        <h2 className="panel-title">Verdict</h2>
        <p className="verdict-line" data-testid="recording-refused">
          {reason}
        </p>
        <p className="muted">Switch back to Scripted to try commands in the browser.</p>
      </>
    );
  }
  if (rec === null) {
    return (
      <>
        <h2 className="panel-title">Verdict</h2>
        <p className="muted">Loading the Gazebo recording.</p>
      </>
    );
  }
  const { status, replay } = rec;
  const v = status.verdict;
  const estop =
    status.estop !== null && status.estop.engaged ? (
      <p className="estop-recorded" role="status">
        E-stop engaged: {status.estop.reason}
      </p>
    ) : null;
  if (v === null) {
    return (
      <>
        <h2 className="panel-title">Verdict</h2>
        <p className="muted">No plan had been checked yet at this point of the recording.</p>
        <p className="verdict-hint">
          In the ROS run, Leash in the bridge, the Python gate and Z3 each check a plan before a
          robot moves; their verdicts appear here as the recording reaches them.
        </p>
        {estop}
        <RuntimeViolations items={status.violations} origin={replay.startMs} />
      </>
    );
  }
  const rows = verdictTicks(localOf(v), 'recording', { kind: 'verdict', verdict: v });
  const id = v.plan_id ?? v.planId ?? '';
  return (
    <>
      <Pill tone={v.status === 'approved' ? 'ok' : 'bad'}>
        {v.status === 'approved' ? 'APPROVED' : 'REJECTED'}
      </Pill>
      <p className="verdict-command mono">
        {id === '' ? 'plan' : `plan ${id.slice(0, 8)}`} · recorded at{' '}
        {secondsText(v.t - replay.startMs)} s
      </p>
      <TickList rows={rows} />
      <p className="verdict-line">
        {v.status === 'approved'
          ? 'All three checks passed; the executor drove the plan in Gazebo.'
          : 'Nothing moved: the plan never reached the executor.'}
      </p>
      {v.violations.length === 0 ? null : (
        <ul className="violations" aria-label="Why it was rejected">
          {v.violations.map((x, i) => (
            <li key={`${i}:${x.rule}`}>
              <span className="rule-badge mono">{x.rule}</span>
              <span>{x.message}</span>
            </li>
          ))}
        </ul>
      )}
      {estop}
      <RuntimeViolations items={status.violations} origin={replay.startMs} />
    </>
  );
}

function Tile(props: { value: string; label: string; sub?: string }) {
  return (
    <div className="tile">
      <div className="tile-value">{props.value}</div>
      <div className="tile-label">{props.label}</div>
      {props.sub !== undefined ? <div className="tile-sub">{props.sub}</div> : null}
    </div>
  );
}

/** TELEMETRY in recording mode: sim time, motion, verdicts and violations so far. */
export function RecordingTelemetry() {
  const rec = useRecorded();
  const playing = useIgor((s) => s.recording.status === 'ready' && s.recording.playing);
  const state =
    rec === null
      ? 'IDLE'
      : playing
        ? 'PLAYING'
        : rec.position >= rec.replay.endMs
          ? 'DONE'
          : 'PAUSED';
  const robots = rec === null ? [] : frameAt(rec.replay, rec.position).robots;
  const moving = robots.filter((r) => Math.abs(r.vx) > 0.05).length;
  const known = robots.filter((r) => r.battery >= 0);
  const lowest = known.reduce<(typeof known)[number] | null>(
    (m, r) => (m === null || r.battery < m.battery ? r : m),
    null,
  );
  return (
    <section className="panel telemetry" aria-label="Telemetry">
      <h2 className="panel-title">
        Telemetry
        <span
          className={`panel-pill panel-pill-${state.toLowerCase()}`}
          data-testid="telemetry-state"
        >
          {state}
        </span>
      </h2>
      <div className="tiles">
        <Tile
          value={rec === null ? '-' : `${secondsText(rec.position - rec.replay.startMs)}`}
          label="Sim time, s"
          sub={
            rec === null ? 'not loaded' : `of ${secondsText(rec.replay.endMs - rec.replay.startMs)}`
          }
        />
        <Tile value={String(moving)} label="Moving" sub={`of ${robots.length}`} />
        <Tile value={String(rec?.status.violationCount ?? 0)} label="Violations" sub="runtime" />
        <Tile value={String(rec?.status.approved ?? 0)} label="Approved" sub="by the gate" />
        <Tile value={String(rec?.status.rejected ?? 0)} label="Rejected" sub="plans" />
        <Tile
          value={lowest === null ? '-' : `${lowest.battery}%`}
          label="Low battery"
          sub={lowest === null ? undefined : lowest.id}
        />
      </div>
    </section>
  );
}
