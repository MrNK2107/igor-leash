import { EXAMPLE_PHRASES } from '../adapters';
import { useIgor, useIgorStore } from '../context';

/** Example chips from the scripted demos: click to fill and submit. */
export function Chips(props: { phrases?: readonly string[] }) {
  const store = useIgorStore();
  const busy = useIgor((s) => s.busy);
  const phrases = props.phrases ?? EXAMPLE_PHRASES;
  return (
    <section className="chips" aria-label="Example commands">
      <ul className="chip-list">
        {phrases.map((p) => (
          <li key={p}>
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => {
                store.getState().setDraft(p);
                void store.getState().submit(p);
              }}
            >
              {p}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
