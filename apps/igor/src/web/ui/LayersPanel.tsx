import { useIgor, useIgorStore } from '../context';
import { LAYER_IDS, LAYER_NAMES } from '../layers';

/** LAYERS: one checkbox per scene layer, remembered in localStorage (validated on read). */
export function LayersPanel() {
  const store = useIgorStore();
  const layers = useIgor((s) => s.layers);
  return (
    <section className="panel layers" aria-label="Layers">
      <h2 className="panel-title">Layers</h2>
      <ul className="layer-list">
        {LAYER_IDS.map((id) => (
          <li key={id}>
            <label className="layer">
              <input
                type="checkbox"
                checked={layers[id]}
                onChange={(e) => store.getState().setLayer(id, e.target.checked)}
              />
              <span>{LAYER_NAMES[id]}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}
