import type { FormEvent } from 'react';
import { useCrypt, useCryptStore } from '../context';

/** One input with a `>` prompt and the primary "Check plan" button. Enter submits. */
export function CommandBar() {
  const store = useCryptStore();
  const draft = useCrypt((s) => s.draft);
  const busy = useCrypt((s) => s.busy);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void store.getState().submit();
  };

  return (
    <form className="command-bar" onSubmit={onSubmit} aria-label="Command">
      <span className="prompt mono" aria-hidden="true">
        &gt;
      </span>
      <input
        className="command-input"
        data-command-input
        type="text"
        name="command"
        autoComplete="off"
        spellCheck={false}
        aria-label="Describe a cloud operation"
        placeholder="Describe an operation, for example: delete the old buckets"
        value={draft}
        onChange={(e) => store.getState().setDraft(e.target.value)}
      />
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {busy ? 'Checking…' : 'Check plan'}
      </button>
    </form>
  );
}
