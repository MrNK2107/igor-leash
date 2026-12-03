import type { CSSProperties } from 'react';
import { useIgor, useIgorStore } from '../context';
import { inspect } from '../inspect';
import { visibleWorld } from '../store';
import { useFleetRows } from './FleetPanel';

/** INSPECTOR: facts about whatever was clicked in the scene or chosen in the FLEET list. */
export function InspectorPanel() {
  const store = useIgorStore();
  const sel = useIgor((s) => s.selection);
  const world = useIgor((s) => s.generated);
  const state = useIgor((s) => visibleWorld(s));
  const fields = useIgor((s) => s.fields);
  const rows = useFleetRows();
  const facts = sel === null ? null : inspect(world, state, sel, rows, fields);
  return (
    <section
      className={facts === null ? 'panel inspector inspector-empty' : 'panel inspector'}
      aria-label="Inspector"
      aria-live="polite"
    >
      <h2 className="panel-title">
        Inspector
        {facts === null ? null : (
          <button
            type="button"
            className="btn btn-quiet"
            aria-label="Clear the selection"
            onClick={() => store.getState().select(null)}
          >
            Clear
          </button>
        )}
      </h2>
      {facts === null ? (
        <p className="muted">Click a robot, rack, dock door, charger or zone in the scene.</p>
      ) : (
        <div
          className="inspector-body"
          style={
            facts.colour === undefined ? undefined : ({ '--robot': facts.colour } as CSSProperties)
          }
        >
          <p className="inspector-kind">{facts.kind}</p>
          <h3 className="inspector-title">
            {facts.colour === undefined ? null : <span className="robot-dot" aria-hidden="true" />}
            {facts.title}
          </h3>
          {facts.rows.length === 0 ? null : (
            <dl className="facts">
              {facts.rows.map((r) => (
                <div key={r.label} className="fact">
                  <dt>{r.label}</dt>
                  <dd className={r.tone === undefined ? 'mono' : `mono tone-${r.tone}`}>
                    {r.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {facts.note === undefined ? null : <p className="inspector-note">{facts.note}</p>}
          <p className="inspector-id mono">id {facts.id}</p>
        </div>
      )}
    </section>
  );
}
