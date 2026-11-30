import { useId } from 'react';
import type { Confirmable } from '../annotate';
import { useCrypt, useCryptStore } from '../context';

function ConfirmLabel(props: { label: string }) {
  // "delete bucket old-logs-2023": the last word is the resource name, shown in mono.
  const i = props.label.lastIndexOf(' ');
  const lead = i < 0 ? '' : props.label.slice(0, i);
  const name = i < 0 ? props.label : props.label.slice(i + 1);
  return (
    <>
      Confirm {lead} <code>{name}</code>
    </>
  );
}

/**
 * One Confirm checkbox per C2 violation and the "Apply with confirmations" button. The grants
 * come only from these clicks. The button re-checks the same rejected plan with them; the
 * verifier decides again, so ticking can never override another rule.
 */
export function ConfirmList() {
  const store = useCryptStore();
  const verdict = useCrypt((s) => s.verdict);
  const grants = useCrypt((s) => s.grants);
  const reasonId = useId();
  if (verdict?.kind !== 'rejected' || verdict.confirmable.length === 0) return null;

  const items: readonly Confirmable[] = verdict.confirmable;
  const allTicked = items.every((c) => grants.has(c.key));
  const otherFailures = verdict.failed.filter((r) => r !== 'C2');

  return (
    <fieldset className="confirm">
      <legend className="confirm-legend">Operator confirmation</legend>
      <p className="confirm-help">
        Deleting needs your explicit OK. The AI cannot confirm for you. Tick each item, then apply
        the same plan again.
      </p>
      <ul className="confirm-list">
        {items.map((c) => (
          <li key={c.key}>
            <label className="confirm-item">
              <input
                type="checkbox"
                checked={grants.has(c.key)}
                onChange={(e) => store.getState().toggleGrant(c.key, e.target.checked)}
              />
              <span>
                <ConfirmLabel label={c.label} />
              </span>
            </label>
          </li>
        ))}
      </ul>
      {otherFailures.length > 0 ? (
        <p className="confirm-note">
          Confirmations only cover C2. {otherFailures.join(', ')} will still block this plan.
        </p>
      ) : null}
      <div className="confirm-actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!allTicked}
          aria-describedby={allTicked ? undefined : reasonId}
          onClick={() => store.getState().applyWithGrants()}
        >
          Apply with confirmations
        </button>
        {allTicked ? null : (
          <span className="confirm-reason" id={reasonId}>
            Tick every confirmation to apply.
          </span>
        )}
      </div>
    </fieldset>
  );
}
