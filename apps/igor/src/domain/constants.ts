/** Physical and policy constants of the IGOR warehouse. Pure data. */
export const MAX_BATTERY = 100;
/** Battery gained per tick by a robot that waits on a charger. */
export const CHARGE_PER_TICK = 5;

/** S5: global speed limit, in cells per tick. */
export const GLOBAL_MAX_SPEED = 2;
/** S5: speed limit inside a `slow` zone, in cells per tick. */
export const SLOW_ZONE_SPEED = 1;
/** S9: speed limit for a robot carrying a pallet, in cells per tick. */
export const LOADED_MAX_SPEED = 1;
/** S7: battery left over after the trip to the nearest charger. */
export const BATTERY_RESERVE = 2;
/** S8: longest plan, in ticks. */
export const MAX_PLAN_TICKS = 120;

/** A tick may move a robot up to this many cells (so that S5 has something to catch). */
export const MAX_MOVE_DISTANCE = 4;

/** Planner: waiting ticks appended after robots reach their chargers (5% each). */
export const CHARGE_WAIT_TICKS = 6;

/** Guard for swept-cell loops: a move longer than this is treated as an internal error. */
export const MAX_SWEEP = 1000;
