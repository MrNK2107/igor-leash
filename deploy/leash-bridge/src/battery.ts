import { err, ok, type Result } from 'leash';
import type { WarehouseState } from '../../../apps/igor/src/domain';

/** A battery reading from `/igor/ui/robot_<n>/battery` (sensor_msgs/BatteryState, 0-1). */
export interface BatteryReading {
  percentage: number;
  /** Sim time of the reading (header stamp), milliseconds. */
  stampMs: number;
}

/** Older than this (sim time) and the bridge refuses to verify (igor-amr requirement 7.2). */
export const BATTERY_MAX_AGE_MS = 2000;

/**
 * Gazebo's 0-1 fraction as the whole percent S7 uses. Rounded, not floored: the message is a
 * float32, so 64 % arrives as 0.6399999857 and flooring would report 63.
 */
export function batteryPercent(fraction: number): number {
  return Math.min(100, Math.max(0, Math.round(fraction * 100)));
}

export function robotLabel(id: string): string {
  return id.replace(/^robot-/, 'Robot ');
}

/**
 * The fleet state with every robot's battery taken from its latest Gazebo reading (pure). S7
 * itself does not change; it simply sees the real battery. A missing, non-finite or stale
 * reading is a refusal naming the robot.
 */
export function applyBattery(
  state: WarehouseState,
  readings: ReadonlyMap<string, BatteryReading>,
  nowMs: number,
): Result<WarehouseState, string> {
  const robots = [];
  for (const r of state.robots) {
    const reading = readings.get(r.id);
    if (reading === undefined) return err(`No battery data for ${robotLabel(r.id)} yet.`);
    if (!Number.isFinite(reading.percentage)) {
      return err(`Battery data for ${robotLabel(r.id)} is not a number.`);
    }
    if (nowMs - reading.stampMs > BATTERY_MAX_AGE_MS) {
      return err(`Battery data for ${robotLabel(r.id)} is older than 2 s.`);
    }
    robots.push({ ...r, battery: batteryPercent(reading.percentage) });
  }
  return ok({ ...state, robots });
}
