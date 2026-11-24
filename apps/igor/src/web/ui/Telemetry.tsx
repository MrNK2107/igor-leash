import { useIgor } from '../context';
import { frameIndex, visibleWorld } from '../store';

/** Monospace readout of the world as the playback shows it: tick, cells, battery, carrying. */
export function Telemetry() {
  const world = useIgor((s) => visibleWorld(s));
  const total = useIgor((s) => (s.playback === null ? 0 : s.playback.frames.length - 1));
  const index = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const pallets = world.aisles.reduce((n, a) => n + a.pallets, 0);
  return (
    <section className="panel telemetry" aria-label="Telemetry">
      <h2 className="panel-title">Telemetry</h2>
      <p className="mono telemetry-line">
        <span data-testid="tick">tick {index}</span>
        {total > 0 ? ` / ${total}` : ''} · delivered {world.delivered} · pallets left {pallets}
      </p>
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
