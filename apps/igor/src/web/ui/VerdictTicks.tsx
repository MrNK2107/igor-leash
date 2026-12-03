import { useIgor } from '../context';
import type { VerdictView } from '../store';
import {
  verdictTicks,
  type GateSlot,
  type LocalVerdict,
  type Runtime,
  type TickRow,
} from '../verdictTicks';

function localOf(v: VerdictView): LocalVerdict {
  if (v.kind === 'rejected') return { kind: 'rejected', failed: v.failed };
  return { kind: v.kind };
}

/** The three checks as a row of tick cards (pure view; `verdictTicks` holds the logic). */
export function TickCards(props: { verdict: VerdictView; runtime: Runtime; gate: GateSlot }) {
  return <TickList rows={verdictTicks(localOf(props.verdict), props.runtime, props.gate)} />;
}

/** The tick rows as cards: name, mark and text, with the long reason for screen readers. */
export function TickList(props: { rows: readonly TickRow[] }) {
  const { rows } = props;
  return (
    <ul className="ticks" aria-label="Three independent checks">
      {rows.map((r) => (
        <li key={r.id} className={`tick tick-${r.state}`} title={r.title} data-tick={r.id}>
          <span className="tick-name">{r.name}</span>{' '}
          <span className="tick-mark" aria-hidden="true">
            {r.mark}
          </span>
          {r.text === '' ? null : (
            <>
              {' '}
              <span className="tick-text">{r.text}</span>
            </>
          )}
          <span className="sr-only">
            {r.state === 'pass'
              ? ' passed.'
              : r.state === 'fail'
                ? ' failed.'
                : r.state === 'off'
                  ? ' runs in ROS only.'
                  : ' not run.'}{' '}
            {r.title}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** VERDICT panel ticks fed by the store: the local verdict and, in ROS modes, the gate's. */
export function VerdictTicks(props: { verdict: VerdictView }) {
  const runtime = useIgor((s) => s.runtime);
  const gate = useIgor((s) => s.gate);
  return <TickCards verdict={props.verdict} runtime={runtime} gate={gate} />;
}
