import type { CSSProperties } from 'react';
import { useIgor, useIgorStore } from '../context';
import { fleetRows, rosFleetRows, type FleetRow } from '../fleetView';
import { sceneSample, type IgorState } from '../store';

/** Changes at most 10 times a second while ROS (recorded or live) drives the fleet; -1 otherwise. */
export function rosRowsKey(s: IgorState): number {
  if (s.mode === 'recording') {
    return s.recording.status === 'ready' ? Math.floor(s.recording.position / 100) : -1;
  }
  return s.rosLive.latest === null ? -1 : s.rosLive.latest.frame.t;
}

/** Rows of the fleet as playback shows it; stable while nothing changes. */
export function useFleetRows(): FleetRow[] {
  const store = useIgorStore();
  const world = useIgor((s) => s.world);
  const playback = useIgor((s) => s.playback);
  // frames and the integer tick are what the rows depend on, not the fractional position
  const tick = useIgor((s) => (s.playback === null ? 0 : Math.floor(s.playback.position + 1e-9)));
  const rosKey = useIgor(rosRowsKey);
  if (rosKey >= 0) {
    const sample = sceneSample(store.getState(), Number.POSITIVE_INFINITY);
    if (sample !== null) return rosFleetRows(world, sample.robots);
  }
  return fleetRows(world, playback === null ? null : { frames: playback.frames, position: tick });
}

/** FLEET: robot, task, battery bar. A row click selects the robot for the INSPECTOR. */
export function FleetPanel() {
  const store = useIgorStore();
  const rows = useFleetRows();
  const selected = useIgor((s) => (s.selection?.kind === 'robot' ? s.selection.id : null));
  const fields = useIgor((s) => s.fields);
  return (
    <section className="panel fleet" aria-label="Fleet">
      <h2 className="panel-title">
        Fleet
        <span className="panel-sub mono">{rows.length} robots</span>
      </h2>
      <ul className="fleet-list">
        {rows.map((r) => {
          const field = fields[r.id];
          const low = r.battery < 20 ? 'bad' : r.battery < 40 ? 'warn' : 'ok';
          return (
            <li key={r.id}>
              <button
                type="button"
                className="fleet-row"
                aria-pressed={selected === r.id}
                data-robot={r.id}
                style={{ '--robot': r.colour } as CSSProperties}
                onClick={() =>
                  store.getState().select(selected === r.id ? null : { kind: 'robot', id: r.id })
                }
              >
                <span className="robot-dot" aria-hidden="true" />
                <span className="fleet-id mono">{r.short}</span>
                <span
                  className={
                    r.task === 'idle' && field === undefined
                      ? 'fleet-task fleet-task-idle'
                      : 'fleet-task'
                  }
                >
                  {field === undefined ? r.task : `${field.state}: ${field.cause}`}
                  {r.carrying ? <span className="fleet-load"> · pallet</span> : null}
                </span>
                <span className={`battery battery-${low}`} aria-hidden="true">
                  <span className="battery-fill" style={{ width: `${r.battery}%` }} />
                </span>
                <span className={`fleet-battery mono battery-text-${low}`}>
                  {r.battery}%<span className="sr-only"> battery</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
