import { z } from 'zod';
import { gateVerdictSchema } from './bridge';

/**
 * The two JSON channels the ROS side publishes for UI clients (igor-amr design 10), parsed with
 * zod by both the browser's ROS live mode and the Gazebo recording player, so the live view and
 * the recording cannot drift. The Python side of the same shape is
 * `ros/igor_bringup/igor_bringup/frame.py::parse_frame`.
 *
 * `/igor/ui/frame` (10 Hz): `{"t": <sim ms>, "r": [[id, x_mm, y_mm, yaw_mrad, vx_mm, wheelL_mrad,
 * wheelR_mrad, lift_mm, light, band, battery, status], ...], "s": {"robot-1": [ranges_cm...]}}`,
 * poses in the ROS `map` frame (ENU), integers only, a beam without a return is -1.
 *
 * `/igor/ui/events`: one JSON object per verdict (with `proofs`), runtime violation and e-stop
 * change, each with the sim time `t` and a `kind`.
 */

export const LIGHTS = ['red', 'amber', 'green', 'blue', 'off', ''] as const;
export type Light = (typeof LIGHTS)[number];
export const ROBOT_STATUSES = ['idle', 'following', 'holding', 'stopped', ''] as const;
export type RobotStatus = (typeof ROBOT_STATUSES)[number];

const int = z.number().int();
const robotId = z.string().regex(/^robot-[1-9][0-9]*$/);
/** Beams per robot in one frame; the relay sends every 3rd of the lidar's 270. */
export const MAX_BEAMS = 400;
export const MAX_ROBOTS = 6;

export const robotRowSchema = z.tuple([
  robotId,
  int, // x_mm
  int, // y_mm
  int, // yaw_mrad
  int, // vx_mm (forward speed, mm/s)
  int, // left wheel, mrad
  int, // right wheel, mrad
  int, // lift, mm
  z.enum(LIGHTS),
  z.string().regex(/^(band_[0-9]+|reverse|)$/),
  int.min(-1).max(100), // battery %, -1 unknown
  z.enum(ROBOT_STATUSES),
]);
export type RobotRow = z.infer<typeof robotRowSchema>;

export const frameSchema = z
  .object({
    t: int.min(0),
    r: z.array(robotRowSchema).max(MAX_ROBOTS),
    s: z.record(robotId, z.array(int.min(-1)).max(MAX_BEAMS)).optional(),
  })
  .strict();
export type UiFrame = z.infer<typeof frameSchema>;

const violationEvent = z.object({
  t: int.min(0),
  kind: z.literal('violation'),
  rule: z.string().max(64),
  message: z.string().max(1000),
  step: int.optional(),
  subject: z.string().max(64).optional(),
});
const estopEvent = z.object({
  t: int.min(0),
  kind: z.literal('estop'),
  engaged: z.boolean(),
  reason: z.string().max(500),
  source: z.string().max(64).optional(),
});
const verdictEvent = gateVerdictSchema.extend({ t: int.min(0), kind: z.literal('verdict') });

export const uiEventSchema = z.discriminatedUnion('kind', [
  verdictEvent,
  violationEvent,
  estopEvent,
]);
export type UiEvent = z.infer<typeof uiEventSchema>;
export type VerdictEvent = Extract<UiEvent, { kind: 'verdict' }>;
export type ViolationEvent = Extract<UiEvent, { kind: 'violation' }>;
export type EstopEvent = Extract<UiEvent, { kind: 'estop' }>;

/**
 * `/igor/ui/dynamic_zones` (igor-amr 14.1): the person zones igor_perception derives from a full
 * robot's camera, `{t, zones: [{id, label, kind: "human", cells, x, y}]}` (x, y: the estimated
 * floor point in the ROS `map` frame, metres). Gazebo recordings keep a snapshot per change.
 */
export const dynamicZonesSchema = z.object({
  t: int.min(0),
  zones: z
    .array(
      z.object({
        id: z.string().regex(/^dyn-person-[0-9]{1,6}$/),
        label: z.string().max(64),
        kind: z.literal('human'),
        cells: z.array(z.tuple([int, int])).max(400),
        x: z.number(),
        y: z.number(),
      }),
    )
    .max(8),
});
export type DynamicZonesDoc = z.infer<typeof dynamicZonesSchema>;
export type DynamicPersonZone = DynamicZonesDoc['zones'][number];

/** Kinds the console does not draw yet (lifecycle): valid, ignored, not dropped. */
export const otherEventSchema = z.object({
  t: int.min(0),
  kind: z
    .string()
    .max(32)
    .refine((k) => k !== 'verdict' && k !== 'violation' && k !== 'estop', {
      message: 'a known event kind must match its schema',
    }),
});

/**
 * ROS `map` (ENU, millimetres, milliradians) to scene metres: World (x, z) with +Z south is ROS
 * (x, -z), so a cell centre (x + 0.5, y + 0.5) in the World is (x + 0.5, -(y + 0.5)) in ROS. The
 * yaw carries over unchanged: a heading theta in ENU points along (cos, sin), which is the
 * World direction (cos, -sin), and the scene's yaw about +Y of that direction is theta again.
 */
export function rosToScene(
  xMm: number,
  yMm: number,
  yawMrad: number,
): {
  x: number;
  z: number;
  yaw: number;
} {
  return { x: xMm / 1000, z: -yMm / 1000 || 0, yaw: yawMrad / 1000 };
}
