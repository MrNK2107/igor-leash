import { useCrypt } from '../context';
import { monthlyCost } from '../../domain/cost';
import { usd } from '../format';

export function StatTile(props: {
  value: string;
  label: string;
  sub?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`tile ${props.className ?? ''}`.trim()}>
      <div className="tile-value mono">{props.value}</div>
      <div className="tile-label">{props.label}</div>
      {props.sub === undefined ? null : <div className="tile-sub">{props.sub}</div>}
      {props.children}
    </div>
  );
}

function pct(n: number, cap: number): number {
  if (cap <= 0) return n > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, (n / cap) * 100));
}

/**
 * Projected monthly cost against the cap. When a rejected plan is on screen it also shows what
 * the plan would have cost, with the text OVER if that is above the cap. Display only.
 */
export function BudgetMeter() {
  const world = useCrypt((s) => s.world);
  const verdict = useCrypt((s) => s.verdict);
  const cost = monthlyCost(world);
  const cap = world.monthlyBudgetCap;
  const preview = verdict?.kind === 'rejected' ? verdict.projected : null;
  const over = preview !== null && preview > cap;
  const headroom = cap - cost;
  const sub =
    verdict?.kind === 'approved' && verdict.costBefore !== verdict.costAfter
      ? `was ${usd(verdict.costBefore)}, now ${usd(verdict.costAfter)}`
      : `${Math.round(pct(cost, cap))}% of cap, ${usd(headroom)} headroom`;
  return (
    <StatTile
      className="tile-budget"
      value={`${usd(cost)} / ${usd(cap)}`}
      label="per month, projected"
      sub={sub}
    >
      <div
        className="meter"
        role="meter"
        aria-label="Projected monthly cost against the budget cap"
        aria-valuemin={0}
        aria-valuemax={cap}
        aria-valuenow={cost}
        aria-valuetext={`${usd(cost)} of ${usd(cap)}`}
      >
        <div className="meter-fill" style={{ width: `${pct(cost, cap)}%` }} />
      </div>
      {preview === null ? (
        <div className="preview preview-idle">No plan under review</div>
      ) : (
        <div className={over ? 'preview preview-over' : 'preview'} data-testid="budget-preview">
          <span className="preview-label">Plan as written</span>
          <span className="mono">{usd(preview)}</span>
          {over ? <strong className="over">OVER by {usd(preview - cap)}</strong> : null}
        </div>
      )}
    </StatTile>
  );
}
