import { useId } from 'react';
import { useIgor, useIgorStore } from '../context';
import { modeBadge } from '../store';
import { recordingBadge } from './Recording';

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
  const mode = useIgor((s) => s.mode);
  return mode === 'recording' ? <RecordingBadge /> : <ScriptedBadge />;
}

/** `RECORDING · Gazebo <date>` with the run in one line; no Live AI switch (playback only). */
function RecordingBadge() {
  const label = useIgor((s) => recordingBadge(s).label);
  const detail = useIgor((s) => recordingBadge(s).detail);
  return (
    <div className="mode">
      <span className="badge badge-recording" data-testid="mode-badge" title={detail}>
        {label}
      </span>
      <span className="mode-detail" data-testid="mode-detail">
        <span className="mode-reason">{detail}</span>
      </span>
    </div>
  );
}

function ScriptedBadge() {
  const store = useIgorStore();
  const liveEnabled = useIgor((s) => s.liveEnabled);
  const health = useIgor((s) => s.health);
  const lastReply = useIgor((s) => s.lastReply);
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
