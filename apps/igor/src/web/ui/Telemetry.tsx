import { useIgor } from '../context';
import { frameIndex, visibleWorld } from '../store';
import { RecordingTelemetry } from './Recording';

function Tile(props: { value: string; label: string; sub?: string; testId?: string }) {
  return (
    <div className="tile">
      <div className="tile-value" data-testid={props.testId}>
        {props.value}
      </div>
      <div className="tile-label">{props.label}</div>
      {props.sub !== undefined ? <div className="tile-sub">{props.sub}</div> : null}
    </div>
  );
}

export type TelemetryState = 'IDLE' | 'PLAYING' | 'PAUSED' | 'DONE';

/** Display label for the playback state; derived from playback only. */
export function playbackState(p: {
  started: boolean;
  playing: boolean;
  index: number;
  total: number;
}): TelemetryState {
  if (!p.started) return 'IDLE';
  if (p.index >= p.total && !p.playing) return 'DONE';
  return p.playing ? 'PLAYING' : 'PAUSED';
}

/** TELEMETRY: the recording's numbers in recording mode, else the browser playback's. */
export function Telemetry() {
  const mode = useIgor((s) => s.mode);
  return mode === 'recording' ? <RecordingTelemetry /> : <ScriptedTelemetry />;
}

/** rosbridge message counts in ROS live mode (malformed messages are dropped, never used). */
function RosCounts() {
  const link = useIgor((s) => s.rosLive.link);
  const received = useIgor((s) => s.rosLive.received);
  const dropped = useIgor((s) => s.rosLive.dropped);
  const lastDrop = useIgor((s) => s.rosLive.lastDrop);
  if (link === 'off') return null;
  return (
    <p className="ros-counts mono" data-testid="ros-counts" title={lastDrop ?? undefined}>
      rosbridge {link}: {received} messages, {dropped} dropped
      {lastDrop === null ? '' : ` (last: ${lastDrop})`}
    </p>
  );
}

/** PACT-style stat tiles for the world as playback shows it, with the playback state pill. */
function ScriptedTelemetry() {
  const world = useIgor((s) => visibleWorld(s));
  const total = useIgor((s) => (s.playback === null ? 0 : s.playback.frames.length - 1));
  const index = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const playing = useIgor((s) => s.playback?.playing ?? false);
  const history = useIgor((s) => s.history);
  const next = useIgor((s) =>
    s.playback === null ? null : (s.playback.frames[frameIndex(s.playback) + 1] ?? null),
  );
  const state = playbackState({ started: total > 0, playing, index, total });
  const pallets = world.aisles.reduce((n, a) => n + a.pallets, 0);
  const moving =
    next === null
      ? 0
      : world.robots.filter((r) => {
          const o = next.robots.find((x) => x.id === r.id);
          return o !== undefined && (o.cell.x !== r.cell.x || o.cell.y !== r.cell.y);
        }).length;
  const lowest = world.robots.reduce(
    (m, r) => (m === null || r.battery < m.battery ? r : m),
    null as (typeof world.robots)[number] | null,
  );
  const approved = history.filter((h) => h.status === 'approved').length;
  const rejected = history.filter((h) => h.status === 'rejected').length;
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
          value={String(index)}
          label="Tick"
          sub={total > 0 ? `of ${total}` : 'no plan'}
          testId="tick"
        />
        <Tile value={String(moving)} label="Moving" sub={`of ${world.robots.length}`} />
        <Tile value={String(pallets)} label="Pallets left" sub={`${world.delivered} done`} />
        <Tile value={String(approved)} label="Approved" sub="plans" />
        <Tile value={String(rejected)} label="Rejected" sub="plans" />
        <Tile
          value={lowest === null ? '-' : `${lowest.battery}%`}
          label="Low battery"
          sub={lowest === null ? undefined : lowest.id}
        />
      </div>
      <RosCounts />
    </section>
  );
}
