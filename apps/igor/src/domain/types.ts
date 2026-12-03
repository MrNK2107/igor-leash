import { z } from 'zod';

/** Up to six robots per warehouse (igor-world requirement 4.4). */
export const ROBOT_IDS = [
  'robot-1',
  'robot-2',
  'robot-3',
  'robot-4',
  'robot-5',
  'robot-6',
] as const;
export const ZONE_KINDS = ['no-go', 'human', 'slow'] as const;

/** Cells are plain integers on purpose: an off-grid cell is representable so S4 can catch it. */
export const cellSchema = z.object({ x: z.number().int(), y: z.number().int() }).strict();
export type Cell = z.infer<typeof cellSchema>;

export const zoneSchema = z
  .object({
    name: z.string().min(1),
    /** Words used in messages: "loading dock". */
    label: z.string().min(1),
    kind: z.enum(ZONE_KINDS),
    cells: z.array(cellSchema),
  })
  .strict();
export type Zone = z.infer<typeof zoneSchema>;
export type ZoneKind = (typeof ZONE_KINDS)[number];

export const robotSchema = z
  .object({
    id: z.string().min(1),
    cell: cellSchema,
    battery: z.number().int().min(0).max(100),
    carrying: z.boolean(),
  })
  .strict();
export type Robot = z.infer<typeof robotSchema>;

export const aisleSchema = z
  .object({
    name: z.string().min(1),
    /** The open cell at the bottom of the aisle where robots pick pallets up. */
    end: cellSchema,
    pallets: z.number().int().min(0),
  })
  .strict();
export type Aisle = z.infer<typeof aisleSchema>;

/** A named destination the LLM may mention ("packing-station"). */
export const placeSchema = z
  .object({ name: z.string().min(1), summary: z.string(), cells: z.array(cellSchema).min(1) })
  .strict();
export type Place = z.infer<typeof placeSchema>;

export const stateSchema = z
  .object({
    width: z.number().int().min(1),
    height: z.number().int().min(1),
    shelves: z.array(cellSchema),
    aisles: z.array(aisleSchema),
    packingStation: cellSchema,
    chargers: z.array(cellSchema),
    zones: z.array(zoneSchema),
    places: z.array(placeSchema),
    robots: z.array(robotSchema),
    /** Ticks applied so far. */
    tick: z.number().int().min(0),
    /** Pallets delivered to the packing station so far. */
    delivered: z.number().int().min(0),
    /** Only used to break A* ties; part of the state so equal seeds give equal plans. */
    seed: z.number().int(),
    /** Blocked cell key (`y * width + x`) -> obstacle name ("Rack C-east"), for S4 messages. */
    obstacleLabels: z.record(z.string(), z.string()).optional(),
    /** Informational: the generated map and scenario this state was projected from. */
    mapId: z.string().min(1).optional(),
    scenarioId: z.string().min(1).optional(),
  })
  .strict();
export type WarehouseState = z.infer<typeof stateSchema>;

/**
 * One robot move inside a tick. `goal` is the end of the path the robot is on (set by the
 * planner); S8 uses it to notice a plan that stops while a robot is still on its way.
 */
export const moveSchema = z
  .object({ robot: z.enum(ROBOT_IDS), to: cellSchema, goal: cellSchema.optional() })
  .strict();
export type Move = z.infer<typeof moveSchema>;

/** Joint move of the robots for one tick. Robots without a move wait. */
export const tickSchema = z.object({ moves: z.array(moveSchema).max(ROBOT_IDS.length) }).strict();
export type Tick = z.infer<typeof tickSchema>;
