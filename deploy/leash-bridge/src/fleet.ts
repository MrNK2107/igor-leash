import { execute, type VerifiedPlan } from 'leash';
import { igorDomain, type Tick, type WarehouseState } from '../../../apps/igor/src/domain';

/** Odometry farther than this from a cell centre means the robot is between cells. */
export const CELL_TOLERANCE_M = 0.25;

/** ROS `map` (ENU) position -> planning cell (inverse of cell (x, y) -> (x + 0.5, -(y + 0.5))). */
export function cellOf(mx: number, my: number): { x: number; y: number; off: number } {
  const x = Math.floor(mx);
  const y = Math.floor(-my);
  const off = Math.hypot(mx - (x + 0.5), my + (y + 0.5));
  return { x, y, off };
}

interface Pending {
  planId: string;
  verified: VerifiedPlan<Tick>;
}

/**
 * The bridge's view of the warehouse (igor-ros2 requirement 3.6): the state Leash verifies
 * against. An approved plan is applied only when the executor reports it `done`; a plan that
 * ends `holding` (monitor stop, e-stop) leaves the robots somewhere along it, so the robot cells
 * are then re-read from odometry.
 */
export class Fleet {
  #state: WarehouseState;
  #pending: Pending | undefined;
  #unsynced: string | undefined;

  constructor(initial: WarehouseState) {
    this.#state = initial;
  }

  get state(): WarehouseState {
    return this.#state;
  }

  get pendingPlanId(): string | undefined {
    return this.#pending?.planId;
  }

  /** Why the state cannot be trusted right now (robot between cells after a hold), if so. */
  get unsynced(): string | undefined {
    return this.#unsynced;
  }

  approved(planId: string, verified: VerifiedPlan<Tick>): void {
    this.#pending = { planId, verified };
  }

  /** Executor status update. Returns what happened, for the log. */
  onExecutor(status: string, planId: string): string | undefined {
    const pending = this.#pending;
    if (pending === undefined || planId !== pending.planId) return undefined;
    if (status === 'done') {
      this.#state = execute(igorDomain, this.#state, pending.verified);
      this.#pending = undefined;
      return `plan ${planId} done; fleet state advanced`;
    }
    if (status === 'holding' || status === 'idle') {
      // Re-read the cells right before the next verify, not now: a robot that was just pushed
      // or stopped may still be moving, and odometry arrives at 10 Hz (found in the Gazebo demo:
      // a robot pushed 1 m sideways was re-read at its old cell 0.1 s after the push).
      this.#pending = undefined;
      this.#unsynced = `plan ${planId} ended ${status}; robot cells not re-read yet.`;
      return `plan ${planId} ended ${status}; robot cells will be re-read from odometry before the next plan`;
    }
    return undefined;
  }

  /** Robot cells from odometry (after a hold). Leaves the state unsynced if a robot is off-centre. */
  syncFromOdom(odom: ReadonlyMap<string, { x: number; y: number }>): string {
    const robots = [];
    for (const r of this.#state.robots) {
      const pose = odom.get(r.id);
      if (pose === undefined) {
        this.#unsynced = `No position is known for ${r.id}.`;
        return this.#unsynced;
      }
      const c = cellOf(pose.x, pose.y);
      if (c.off > CELL_TOLERANCE_M) {
        this.#unsynced = `${r.id} stopped between cells (${c.off.toFixed(2)} m from the centre of (${c.x}, ${c.y})).`;
        return this.#unsynced;
      }
      robots.push({ ...r, cell: { x: c.x, y: c.y } });
    }
    this.#state = { ...this.#state, robots };
    this.#unsynced = undefined;
    return 'robot cells re-read from odometry';
  }
}
