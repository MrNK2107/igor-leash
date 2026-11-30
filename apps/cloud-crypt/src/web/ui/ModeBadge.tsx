import { useId } from 'react';
import { useCrypt, useCryptStore } from '../context';
import { modeBadge } from '../store';

/**
 * Mode badge with its reason as a sub-label (the only place a reason is shown), plus the
 * "Live AI" switch. The switch is disabled unless the proxy's /health said live.
 */
export function ModeBadge() {
  const store = useCryptStore();
  const liveEnabled = useCrypt((s) => s.liveEnabled);
  const health = useCrypt((s) => s.health);
  const lastReply = useCrypt((s) => s.lastReply);
  const badge = modeBadge({ liveEnabled, health, lastReply });
  const detailId = useId();
  const canToggle = health.status === 'available';
  return (
    <>
      <div className="mode">
        <span
          className={badge.label === 'LIVE AI' ? 'badge badge-live' : 'badge badge-demo'}
          data-testid="mode-badge"
        >
          {badge.label}
        </span>
        <span className="mode-detail" id={detailId} data-testid="mode-detail">
          {badge.detail}
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={liveEnabled}
        className="btn btn-toggle"
        disabled={!canToggle}
        aria-describedby={detailId}
        onClick={() => store.getState().setLive(!liveEnabled)}
      >
        <span className="switch-track" aria-hidden="true">
          <span className="switch-thumb" />
        </span>
        Live AI <span className="switch-text">{liveEnabled ? 'on' : 'off'}</span>
      </button>
    </>
  );
}
