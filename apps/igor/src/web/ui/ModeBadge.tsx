import { useId } from 'react';
import { useIgor, useIgorStore } from '../context';
import { modeBadge } from '../store';

/** Mode badge plus the "Live AI" toggle. The toggle is disabled, with a reason, unless /health says live. */
export function ModeBadge() {
  const store = useIgorStore();
  const liveEnabled = useIgor((s) => s.liveEnabled);
  const health = useIgor((s) => s.health);
  const lastReply = useIgor((s) => s.lastReply);
  const badge = modeBadge({ liveEnabled, health, lastReply });
  const reasonId = useId();
  const canToggle = health.status === 'available';
  const toggleReason =
    health.status === 'unavailable'
      ? health.reason
      : health.status === 'checking'
        ? 'Checking whether live AI is available…'
        : '';

  return (
    <div className="mode">
      <p
        className={badge.label === 'LIVE AI' ? 'badge badge-live' : 'badge badge-demo'}
        data-testid="mode-badge"
      >
        <span className="badge-label">{badge.label}</span>
      </p>
      <p className="mode-detail" id={reasonId}>
        {badge.detail}
      </p>
      <button
        type="button"
        role="switch"
        aria-checked={liveEnabled}
        className="btn btn-toggle"
        disabled={!canToggle}
        aria-describedby={reasonId}
        title={canToggle ? 'Use a language model for planning' : toggleReason}
        onClick={() => store.getState().setLive(!liveEnabled)}
      >
        Live AI: {liveEnabled ? 'on' : 'off'}
      </button>
      {!canToggle ? (
        <p className="mode-detail" data-testid="live-reason">
          {toggleReason}
        </p>
      ) : null}
    </div>
  );
}
