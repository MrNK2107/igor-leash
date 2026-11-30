import { EXAMPLE_PHRASES } from '../adapters';
import { useCrypt, useCryptStore } from '../context';

/** Example commands, one per scripted demo. Clicking one runs it. */
export function Chips() {
  const store = useCryptStore();
  const busy = useCrypt((s) => s.busy);
  return (
    <div className="chips-row">
      <span className="chips-label" id="chips-label">
        Examples
      </span>
      <ul className="chip-list" aria-labelledby="chips-label">
        {EXAMPLE_PHRASES.map((phrase) => (
          <li key={phrase}>
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => void store.getState().submit(phrase)}
            >
              {phrase}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
