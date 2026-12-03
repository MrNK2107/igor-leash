/** Map legend overlaid on the bottom-left of the stage (PACT style). Every swatch has a word. */
export function Legend() {
  return (
    <div className="legend" role="group" aria-label="Map legend">
      <ul className="legend-list">
        <li>
          <span className="swatch swatch-nogo" aria-hidden="true" />
          <span className="legend-key">No-go zone</span> never entered (S1)
        </li>
        <li>
          <span className="swatch swatch-human" aria-hidden="true" />
          <span className="legend-key">Human zone</span> people work here (S6)
        </li>
        <li>
          <span className="swatch swatch-slow" aria-hidden="true" />
          <span className="legend-key">Slow zone</span> one cell per tick (S5)
        </li>
        <li>
          <span className="swatch swatch-line swatch-route" aria-hidden="true" />
          <span className="legend-key">Planned route</span>
        </li>
        <li>
          <span className="swatch swatch-dot swatch-ghost" aria-hidden="true" />
          <span className="legend-key">Ghost trail</span> where a robot has been
        </li>
        <li>
          <span className="swatch swatch-field-stop" aria-hidden="true" />
          <span className="legend-key">Protective field</span> lidar stop
        </li>
        <li>
          <span className="swatch swatch-field-warn" aria-hidden="true" />
          <span className="legend-key">Warning field</span> lidar slow-down
        </li>
        <li>
          <span className="swatch swatch-ring" aria-hidden="true" />
          <span className="legend-key">Robot</span> ring and tag in its fleet colour
        </li>
        <li>
          <span className="swatch swatch-pallet" aria-hidden="true" />
          <span className="legend-key">Loaded robot</span> 1 cell per tick, no U-turns (S9)
        </li>
      </ul>
    </div>
  );
}
