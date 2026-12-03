import { useId, type FormEvent } from 'react';
import { useIgor, useIgorStore } from '../context';
import { sendBlock } from '../ros/rosSlice';

export const MAX_COMMAND_CHARS = 280;

/** Always-visible command bar. Enter or the button submits; push-to-talk only fills the text. */
export function CommandBar() {
  const store = useIgorStore();
  const draft = useIgor((s) => s.draft);
  const busy = useIgor((s) => s.busy);
  // ROS live with a gate on another world: nothing may be sent, and the reason is shown
  const block = useIgor((s) => sendBlock(s.rosLive));
  const inputId = useId();
  const blockId = useId();

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void store.getState().submit();
  };

  return (
    <form className="command-bar" onSubmit={onSubmit} role="search" aria-label="Command bar">
      <label className="sr-only" htmlFor={inputId}>
        Tell the robots what to do
      </label>
      <span className="prompt" aria-hidden="true">
        &gt;
      </span>
      <input
        id={inputId}
        data-command-input
        className="command-input"
        type="text"
        value={draft}
        maxLength={MAX_COMMAND_CHARS}
        placeholder="Tell the robots what to do, or pick an example above"
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => store.getState().setDraft(e.target.value)}
      />
      <button
        type="submit"
        className="btn btn-primary"
        disabled={busy || draft.trim() === '' || block !== null}
        aria-describedby={block === null ? undefined : blockId}
        aria-busy={busy}
      >
        {busy ? 'Checking…' : 'Check plan'}
      </button>
      {block === null ? null : (
        <p className="command-block" id={blockId} role="status">
          {block}
        </p>
      )}
    </form>
  );
}
