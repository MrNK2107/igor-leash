import { useIgor, useIgorStore } from '../context';

const STATUS_TEXT = {
  approved: 'APPROVED',
  rejected: 'REJECTED',
  'no-plan': 'NO PLAN',
  reset: 'RESET',
} as const;

/** The last 20 commands with their verdicts. Click one to put it back in the command bar. */
export function History() {
  const store = useIgorStore();
  const history = useIgor((s) => s.history);
  return (
    <section className="panel history" aria-label="Command history">
      <h2 className="panel-title">History</h2>
      {history.length === 0 ? (
        <p className="muted">No commands yet.</p>
      ) : (
        <ol className="history-list">
          {history.map((h) =>
            h.status === 'reset' ? (
              <li key={h.id} className="history-reset">
                <span className="status status-reset">{STATUS_TEXT.reset}</span>
                <span className="history-text">{h.text}</span>
              </li>
            ) : (
              <li key={h.id}>
                <button
                  type="button"
                  className="history-item"
                  title="Put this command back in the command bar"
                  onClick={() => store.getState().setDraft(h.text)}
                >
                  <span className={`status status-${h.status}`}>{STATUS_TEXT[h.status]}</span>
                  {h.rules.length > 0 ? (
                    <span className="history-rules mono">{h.rules.join(' ')}</span>
                  ) : null}
                  <span className="history-text">{h.text}</span>
                </button>
              </li>
            ),
          )}
        </ol>
      )}
    </section>
  );
}
