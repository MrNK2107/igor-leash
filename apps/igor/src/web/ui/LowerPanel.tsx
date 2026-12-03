import { useId, useState, type KeyboardEvent } from 'react';
import { useIgor } from '../context';
import { History } from './History';
import { TaskBoard } from './TaskBoard';

type Tab = 'tasks' | 'history';
const TABS: readonly { id: Tab; label: string }[] = [
  { id: 'tasks', label: 'Tasks' },
  { id: 'history', label: 'History' },
];

/**
 * The bottom of the right column: TASK board and HISTORY share one panel as tabs so both fit a
 * 1600 x 900 screen next to VERDICT and TELEMETRY. Until the user picks a tab, the board shows
 * while a plan is on the floor and the history otherwise.
 */
export function LowerPanel() {
  const hasPlan = useIgor((s) => s.playback !== null);
  const commands = useIgor((s) => s.history.filter((h) => h.status !== 'reset').length);
  const [picked, setPicked] = useState<Tab | null>(null);
  const active: Tab = picked ?? (hasPlan ? 'tasks' : 'history');
  const base = useId();

  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const next: Tab = active === 'tasks' ? 'history' : 'tasks';
    setPicked(next);
    document.getElementById(`${base}-${next}`)?.focus();
  };

  return (
    <section className="panel lower" aria-label="Tasks and history">
      <div className="tabs" role="tablist" aria-label="Tasks and history">
        {TABS.map((t) => (
          <button
            key={t.id}
            id={`${base}-${t.id}`}
            type="button"
            role="tab"
            className="tab"
            aria-selected={active === t.id}
            aria-controls={`${base}-panel`}
            tabIndex={active === t.id ? 0 : -1}
            onClick={() => setPicked(t.id)}
            onKeyDown={onKey}
          >
            {t.label}
            {t.id === 'history' && commands > 0 ? (
              <span className="tab-count mono">{commands}</span>
            ) : null}
          </button>
        ))}
      </div>
      <div
        className="tab-body"
        id={`${base}-panel`}
        role="tabpanel"
        aria-labelledby={`${base}-${active}`}
      >
        {active === 'tasks' ? <TaskBoard embedded /> : <History embedded />}
      </div>
    </section>
  );
}
