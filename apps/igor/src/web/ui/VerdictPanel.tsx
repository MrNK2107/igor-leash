import { useIgor } from '../context';
import { RULE_IDS, ruleDescription, type VerdictView } from '../store';

function RuleChecklist(props: { failed: readonly string[] }) {
  const extra = props.failed.filter((r) => !RULE_IDS.includes(r));
  return (
    <ul className="rule-list" aria-label="Safety rules checked">
      {[...RULE_IDS, ...extra].map((id) => {
        const failed = props.failed.includes(id);
        return (
          <li key={id} className={failed ? 'rule rule-fail' : 'rule rule-pass'}>
            <span className="rule-id">{id}</span>
            <span aria-hidden="true">{failed ? '✗' : '✓'}</span>
            <span className="sr-only">
              {failed ? ' failed: ' : ' passed: '}
              {ruleDescription(id)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function VerdictBody(props: { verdict: VerdictView }) {
  const v = props.verdict;
  switch (v.kind) {
    case 'approved':
      return (
        <>
          <h2 className="verdict-title verdict-approved">
            <span aria-hidden="true">✓ </span>APPROVED
          </h2>
          <p className="verdict-command">“{v.command}”</p>
          <p>
            {v.summary} All 8 safety rules passed, {v.ticks} tick{v.ticks === 1 ? '' : 's'}.
          </p>
          <ol className="plan-steps" aria-label="Plan steps">
            {v.steps.map((s, i) => (
              <li key={`${i}:${s}`}>{s}</li>
            ))}
          </ol>
          <RuleChecklist failed={[]} />
        </>
      );
    case 'rejected':
      return (
        <>
          <h2 className="verdict-title verdict-rejected">
            <span aria-hidden="true">✗ </span>REJECTED
          </h2>
          <p className="verdict-command">“{v.command}”</p>
          <p className="verdict-frozen">Nothing moved. Every robot stays where it is.</p>
          <ul className="violations" aria-label="Why it was rejected">
            {v.violations.map((x, i) => (
              <li key={`${i}:${x.rule}:${x.message}`}>
                <span className="rule-tag">{x.rule}</span> <span>{x.message}</span>
              </li>
            ))}
          </ul>
          <RuleChecklist failed={v.failed} />
        </>
      );
    case 'no-plan':
      return (
        <>
          <h2 className="verdict-title verdict-neutral">
            <span aria-hidden="true">? </span>NO PLAN
          </h2>
          <p className="verdict-command">“{v.command}”</p>
          <p>{v.message}</p>
          <p className="verdict-frozen">Nothing moved. Try one of the example commands.</p>
        </>
      );
  }
}

/** Says APPROVED or REJECTED first, then rule ids and plain-English reasons. */
export function VerdictPanel() {
  const verdict = useIgor((s) => s.verdict);
  const busy = useIgor((s) => s.busy);
  return (
    <section
      className="panel verdict-panel"
      aria-label="Verdict"
      aria-live="polite"
      aria-atomic="true"
    >
      {busy ? (
        <p className="verdict-wait">Checking the plan against 8 safety rules…</p>
      ) : verdict === null ? (
        <>
          <h2 className="verdict-title verdict-neutral">AWAITING ORDERS</h2>
          <p>
            Pick an example or type a command. Leash checks the plan against rules S1 to S8 and
            shows the verdict here before anything moves.
          </p>
        </>
      ) : (
        <VerdictBody verdict={verdict} />
      )}
    </section>
  );
}
