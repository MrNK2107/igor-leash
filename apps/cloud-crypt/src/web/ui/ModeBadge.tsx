import { useId } from 'react';
import { useCrypt, useCryptStore } from '../context';
import { modeBadge } from '../store';

/**
 * Mode badge with its reason as a sub-label (the only place a reason is shown), plus the
 * "Live AI" switch. The switch is disabled unless the proxy's /health said live.
 */
/** Splits a trailing parenthetical reason off a detail: the short form keeps just the reason, as a complete phrase without parentheses. */
export function splitDetail(detail: string): { lead: string; reason: string; short: string } {
  const i = detail.lastIndexOf('(');
  const closed = /\)\.?\s*$/.test(detail);
  if (i <= 0 || !closed) {
    return { lead: '', reason: detail, short: detail };
  }
  const inner = detail
    .slice(i + 1)
    .replace(/\)\.?\s*$/, '')
    .trim();
  const short = /^no proxy url$/i.test(inner)
    ? 'Live AI not configured · no proxy URL'
    : inner.charAt(0).toUpperCase() + inner.slice(1);
  return { lead: detail.slice(0, i), reason: detail.slice(i), short };
}

export function ModeBadge() {
  const store = useCryptStore();
  const liveEnabled = useCrypt((s) => s.liveEnabled);
  const health = useCrypt((s) => s.health);
  const lastReply = useCrypt((s) => s.lastReply);
  const badge = modeBadge({ liveEnabled, health, lastReply });
  const detailId = useId();
  const { lead, reason, short } = splitDetail(badge.detail);
  const canToggle = health.status === 'available';
  return (
    <>
      <div className="mode">
        <span
          className={badge.label === 'LIVE AI' ? 'badge badge-live' : 'badge badge-demo'}
          data-testid="mode-badge"
          title={badge.detail}
        >
          {badge.label}
        </span>
        <span className="mode-detail" id={detailId} data-testid="mode-detail">
          {lead === '' ? null : <span className="mode-lead">{lead}</span>}
          <span className="mode-reason">{reason}</span>
          {lead === '' ? null : <span className="mode-short">{short}</span>}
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
