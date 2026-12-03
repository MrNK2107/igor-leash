import { useMemo, type CSSProperties } from 'react';
import { useIgor } from '../context';
import { fleetColour } from '../fleetView';
import { countTasks, deriveTasks, openPallets, statusAt, type TaskStatus } from '../tasks';
import { frameIndex, visibleWorld } from '../store';

const STATUS_TEXT: Readonly<Record<TaskStatus, string>> = {
  queued: 'QUEUED',
  active: 'ACTIVE',
  done: 'DONE',
};

/** Colour index of "robot-3" (the same accent as the FLEET list and the scene tag). */
function colourOf(robot: string): string {
  const m = /^robot-(\d+)$/.exec(robot);
  return fleetColour(m === null ? 0 : Number(m[1]) - 1);
}

/**
 * TASK board: the legs of the approved plan (pick up, deliver, go, charge, return) with the
 * robot and a status that follows the playback tick, and the open pallets per aisle. Without
 * `embedded` it is a panel of its own; the console shows it as a tab next to HISTORY.
 */
export function TaskBoard(props: { embedded?: boolean }) {
  const frames = useIgor((s) => s.playback?.frames ?? null);
  const ticks = useIgor((s) => s.playback?.ticks ?? null);
  const tick = useIgor((s) => (s.playback === null ? 0 : frameIndex(s.playback)));
  const world = useIgor((s) => visibleWorld(s));
  const tasks = useMemo(
    () => (frames === null || ticks === null ? [] : deriveTasks(frames, ticks)),
    [frames, ticks],
  );
  const counts = countTasks(tasks, tick);
  const open = openPallets(world);
  const body = (
    <div className="taskboard">
      {tasks.length === 0 ? (
        <p className="muted">No plan yet. The tasks of an approved plan are listed here.</p>
      ) : (
        <>
          <p className="task-summary mono" data-testid="task-summary">
            {counts.active} active · {counts.queued} queued · {counts.done} done
          </p>
          <ol className="task-list">
            {tasks.map((t) => {
              const status = statusAt(t, tick);
              return (
                <li
                  key={t.id}
                  className={`task task-${status}`}
                  data-task={t.id}
                  data-status={status}
                  style={{ '--robot': colourOf(t.robot) } as CSSProperties}
                >
                  <span className="robot-dot" aria-hidden="true" />
                  <span className="task-robot mono">{t.short}</span>
                  <span className="task-title">{t.title}</span>
                  <span className={`task-status task-status-${status}`}>{STATUS_TEXT[status]}</span>
                </li>
              );
            })}
          </ol>
        </>
      )}
      <p className="task-open">
        <span className="task-open-label">Open pallets</span>
        {open.length === 0 ? (
          <span className="muted">none</span>
        ) : (
          open.map((a) => (
            <span key={a.name} className="task-chip" title={`${a.pallets} open in ${a.label}`}>
              <span className="task-chip-name">{a.label.replace(/^aisle /, '')}</span>
              <span className="mono">{a.pallets}</span>
            </span>
          ))
        )}
      </p>
    </div>
  );
  if (props.embedded === true) return body;
  return (
    <section className="panel tasks" aria-label="Task board">
      <h2 className="panel-title">Tasks</h2>
      {body}
    </section>
  );
}
