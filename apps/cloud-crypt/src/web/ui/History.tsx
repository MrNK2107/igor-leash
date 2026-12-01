import { useCrypt, useCryptStore } from '../context';

const LABEL = {
  approved: 'APPROVED',
  rejected: 'REJECTED',
  'no-plan': 'NO PLAN',
  reset: 'RESET',
} as const;

/** Past commands, newest first. Clicking one puts it back in the command bar. */
export function History() {
  const store = useCryptStore();
  const history = useCrypt((s) => s.history);
  return (
    <section className="panel" aria-label="History">
      <h2 className="panel-title">History</h2>
      {history.length === 0 ? (
        <p className="muted">Checked commands are listed here.</p>
      ) : (
        <ul className="history-list">
          {history.map((h) =>
            h.status === 'reset' ? (
              <li key={h.id} className="history-reset" title={h.text}>
                <span className="status status-reset">{LABEL.reset}</span>
                <span className="history-text">{h.text}</span>
              </li>
            ) : (
              <li key={h.id}>
                <button
                  type="button"
                  className="history-item"
                  title={h.text}
                  onClick={() => store.getState().setDraft(h.text)}
                  aria-label={`Reuse command: ${h.text} (${LABEL[h.status]})`}
                >
                  <span className={`status status-${h.status}`}>{LABEL[h.status]}</span>
                  <span className="history-text">{h.text}</span>
                  {h.rules.length > 0 || h.confirmed ? (
                    <span className="history-rules mono">
                      {h.confirmed ? 'confirmed' : h.rules.join(' ')}
                    </span>
                  ) : null}
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </section>
  );
}
