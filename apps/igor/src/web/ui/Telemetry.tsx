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

/** Stat tiles (tick, delivered, pallets left) above a table of the world as playback shows it. */
export function Telemetry() {
  const world = useIgor((s) => visibleWorld(s));
  const total = useIgor((s) => (s.playback === null ? 0 : s.playback.frames.length - 1));
  const index = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const pallets = world.aisles.reduce((n, a) => n + a.pallets, 0);
  return (
    <section className="panel telemetry" aria-label="Telemetry">
      <h2 className="panel-title">Telemetry</h2>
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
