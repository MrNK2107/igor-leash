import { useCrypt } from '../context';
import { opParts } from '../format';

/** The plan in plain English: numbered steps with the resource names in mono. */
export function OpList() {
  const verdict = useCrypt((s) => s.verdict);
  const ops = verdict === null || verdict.kind === 'no-plan' ? [] : verdict.ops;
  const applied = verdict?.kind === 'approved';
  return (
    <section className="panel" aria-label="Plan steps">
      <h2 className="panel-title">
        Plan steps
        {verdict === null || verdict.kind === 'no-plan' || ops.length === 0 ? null : (
          <span className={applied ? 'step-state step-state-ok' : 'step-state step-state-bad'}>
            {applied ? 'applied' : 'not applied'}
          </span>
        )}
      </h2>
      {verdict === null || verdict.kind === 'no-plan' ? (
        <p className="muted">Steps appear here once you check a plan.</p>
      ) : (
        <>
          <p className="steps-summary">{verdict.summary}</p>
          {ops.length === 0 ? (
            <p className="muted">The plan could not be turned into operations.</p>
          ) : (
            <ol className="steps">
              {ops.map((op, i) => {
                const p = opParts(op);
                return (
                  <li
                    key={`${i}:${op.op}:${op.target}`}
                    className={op.op === 'delete' ? 'step step-danger' : 'step'}
                  >
                    <span className="step-n mono">{i + 1}</span>
                    <span>
                      {p.verb} {p.kind} <code>{p.name}</code>
                      {p.tail === '' ? '' : ` ${p.tail}`}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </section>
  );
}
