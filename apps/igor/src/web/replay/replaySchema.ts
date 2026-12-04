import { z } from 'zod';
import { dynamicZonesSchema, frameSchema, uiEventSchema } from '../ros/frames';

/**
 * A Gazebo recording for the browser (igor-amr design 10): the `/igor/ui/frame` and
 * `/igor/ui/events` channels of a rosbag2 MCAP, decoded by `scripts/mcap-to-replay.mjs`. Frames
 * and events use the live schemas of `ros/frames.ts`; times are Gazebo simulation milliseconds.
 */

/** Where the site serves the recording, relative to the IGOR page. */
export const REPLAY_JSON = 'replay/fulfilment-night-pick.replay.json';
export const REPLAY_MCAP = 'replay/fulfilment-night-pick.mcap';
/** Largest replay the console accepts (the converter aims for <= 1.5 MB). */
export const MAX_FRAMES = 20_000;
export const MAX_EVENTS = 5_000;
export const MAX_ZONE_SNAPSHOTS = 3_000;

export const replaySchema = z
  .object({
    v: z.literal(1),
    map: z.string().max(64),
    scenario: z.string().max(64),
    seed: z.number().int().min(0),
    worldHash: z.string().regex(/^[0-9a-f]{16}$/),
    /** `topic`: read from `/igor/ui/world_hash` in the bag; `world.json`: the exported world the gate loaded. */
    hashSource: z.enum(['topic', 'world.json']),
    /** Wall-clock time of the first recorded message, ISO 8601. */
    recordedAt: z.iso.datetime(),
    source: z.object({
      files: z.array(z.string().max(200)).min(1).max(8),
      frames: z.number().int().min(0),
      events: z.number().int().min(0),
      /** Every n-th recorded frame kept (1 = all, 10 Hz). */
      frameEvery: z.number().int().min(1),
      /** Every n-th frame scan kept (the relay already sends one every 2nd frame). */
      scanEvery: z.number().int().min(1),
    }),
    startMs: z.number().int().min(0),
    endMs: z.number().int().min(0),
    frames: z.array(frameSchema).min(1).max(MAX_FRAMES),
    events: z.array(uiEventSchema).max(MAX_EVENTS),
    /** Person zones from the camera (igor-amr 14.1): one snapshot per change, in time order. */
    zones: z.array(dynamicZonesSchema).max(MAX_ZONE_SNAPSHOTS).optional(),
  })
  .strict()
  .refine((r) => r.frames.every((f, i) => i === 0 || f.t > (r.frames[i - 1]?.t ?? -1)), {
    message: 'frames must be in increasing time order',
  })
  .refine((r) => r.startMs === r.frames[0]?.t && r.endMs === r.frames[r.frames.length - 1]?.t, {
    message: 'startMs and endMs must be the first and last frame times',
  });
export type Replay = z.infer<typeof replaySchema>;
