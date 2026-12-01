import { useIgor } from '../context';
import { frameIndex, visibleWorld } from '../store';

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

/** Stat tiles (tick, delivered, pallets left) above a table of the world as playback shows it. */
export function Telemetry() {
  const world = useIgor((s) => visibleWorld(s));
  const total = useIgor((s) => (s.playback === null ? 0 : s.playback.frames.length - 1));
  const index = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const playing = useIgor((s) => s.playback?.playing ?? false);
  const state = playbackState({ started: total > 0, playing, index, total });
  const pallets = world.aisles.reduce((n, a) => n + a.pallets, 0);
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
          label="tick"
          sub={total > 0 ? `of ${total}` : 'idle'}
          testId="tick"
        />
        <Tile value={String(world.delivered)} label="delivered" />
        <Tile value={String(pallets)} label="pallets left" />
      </div>
      <table className="mono telemetry-table">
        <thead>
          <tr>
            <th scope="col">robot</th>
            <th scope="col">cell</th>
            <th scope="col">battery</th>
            <th scope="col">carrying</th>
          </tr>
        </thead>
        <tbody>
          {world.robots.map((r) => (
            <tr key={r.id} data-robot={r.id}>
              <th scope="row">{r.id}</th>
              <td>
                ({r.cell.x},{r.cell.y})
              </td>
              <td className={r.battery < 40 ? 'low' : undefined}>
                {r.battery}%{r.battery < 40 ? ' low' : ''}
              </td>
              <td>{r.carrying ? 'yes' : 'no'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
