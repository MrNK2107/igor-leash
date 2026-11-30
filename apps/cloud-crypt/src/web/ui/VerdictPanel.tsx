import { useEffect, useRef } from 'react';
import { useCrypt } from '../context';
import { plural, usd } from '../format';
import { RULE_IDS, ruleDescription, type VerdictView } from '../store';
import { ConfirmList } from './ConfirmList';

/** Stages where verify rejects before any domain rule runs. */
const EARLY_STAGES: readonly string[] = ['schema', 'resolve', 'internal'];

function Pill(props: { tone: 'ok' | 'bad' | 'neutral'; children: string }) {
  return (
    <h2 className={`pill pill-${props.tone}`} tabIndex={-1}>
      <svg
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        {props.tone === 'ok' ? (
          <path d="M3 8.5l3.2 3.2L13 4.8" />
        ) : props.tone === 'bad' ? (
          <path d="M4 4l8 8M12 4l-8 8" />
        ) : (
          <path d="M8 4.5v4.5M8 11.5v.01" />
        )}
      </svg>
      {props.children}
    </h2>
  );
}

function RuleChecklist(props: { failed: readonly string[] }) {
  const extra = props.failed.filter((r) => !RULE_IDS.includes(r));
  // verify returns before any rule runs for these, so no domain rule was checked.
  const unchecked = props.failed.some((r) => EARLY_STAGES.includes(r));
  return (
    <ul className="rule-list" aria-label="Safety rules checked">
      {[...RULE_IDS, ...extra].map((id) => {
        const failed = props.failed.includes(id);
        const skipped = unchecked && !failed;
        return (
          <li
            key={id}
            className={failed ? 'rule rule-fail' : skipped ? 'rule rule-skip' : 'rule rule-pass'}
          >
            <span>{id}</span>{' '}
            <span aria-hidden="true">{failed ? '✗' : skipped ? 'not checked' : '✓'}</span>
            <span className="sr-only">
              {failed ? ' failed: ' : skipped ? ' not checked: ' : ' passed: '}
              {ruleDescription(id)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function consequence(v: Extract<VerdictView, { kind: 'approved' }>): string {
  const ops = `${plural(v.ops.length, 'operation')} applied.`;
  return v.confirmations > 0 ? `${ops} ${plural(v.confirmations, 'confirmation')} used.` : ops;
}

function VerdictBody(props: { verdict: VerdictView }) {
  const v = props.verdict;
  switch (v.kind) {
    case 'approved':
      return (
        <>
          <Pill tone="ok">APPROVED</Pill>
          <p className="verdict-command">“{v.command}”</p>
          <p className="verdict-line">{consequence(v)}</p>
          {v.costBefore !== v.costAfter ? (
            <p className="verdict-cost mono">
              {usd(v.costBefore)} → {usd(v.costAfter)} per month
            </p>
          ) : null}
          <RuleChecklist failed={[]} />
        </>
      );
    case 'rejected':
      return (
        <>
          <Pill tone="bad">REJECTED</Pill>
          <p className="verdict-command">“{v.command}”</p>
          <p className="verdict-line">Nothing changed.</p>
          <ul className="violations" aria-label="Why it was rejected">
            {v.violations.map((x, i) => (
              <li key={`${i}:${x.rule}:${x.message}`}>
                <span className="rule-badge mono">{x.rule}</span>
                <span>{x.message}</span>
              </li>
            ))}
          </ul>
          <ConfirmList />
          <RuleChecklist failed={v.failed} />
        </>
      );
    case 'no-plan':
      return (
        <>
          <Pill tone="neutral">NO PLAN</Pill>
          <p className="verdict-command">“{v.command}”</p>
          <p className="verdict-line">{v.message}</p>
          <p className="muted">Nothing changed. Try one of the examples below.</p>
        </>
      );
  }
}

/** Says APPROVED or REJECTED first, then rule ids and plain-English reasons. */
export function VerdictPanel() {
  const verdict = useCrypt((s) => s.verdict);
  const busy = useCrypt((s) => s.busy);
  const ref = useRef<HTMLElement>(null);

  // On a stacked (narrow) layout the verdict sits below the cards: bring it into view.
  useEffect(() => {
    if (verdict === null || busy || typeof window === 'undefined') return;
    const narrow = window.matchMedia?.('(max-width: 899.98px)').matches === true;
    const el = ref.current;
    if (el === null) return;
    if (narrow && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
    // Keyboard and screen-reader users land on the result; no scroll jump on desktop.
    el.querySelector<HTMLElement>('.pill')?.focus({ preventScroll: true });
  }, [verdict, busy]);

  return (
    <section
      ref={ref}
      className="panel verdict-panel"
      aria-label="Verdict"
      aria-live="polite"
      aria-atomic="false"
    >
      {busy ? (
        <>
          <h2 className="panel-title">Verdict</h2>
          <p className="muted">Checking the plan against 6 safety rules…</p>
        </>
      ) : verdict === null ? (
        <>
          <h2 className="panel-title">Verdict</h2>
          <p className="muted">Pick an example or type a command.</p>
        </>
      ) : (
        <VerdictBody verdict={verdict} />
      )}
    </section>
  );
}
