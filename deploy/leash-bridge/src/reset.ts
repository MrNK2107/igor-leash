import { z } from 'zod';
import type { Secret } from './secret';
import { hmacHex, resetText } from './sign';

/** Printable ASCII, 3-200 characters (the gate also needs non-empty, ASCII-only text). */
const reasonSchema = z
  .string()
  .regex(/^[\x20-\x7e]*$/, { message: 'must be printable ASCII text' })
  .refine((s) => s.trim().length >= 3, { message: 'must be at least 3 characters' })
  .refine((s) => s.length <= 200, { message: 'must be at most 200 characters' });

/** `POST /estop` body: an optional reason. Engaging needs no signature (it can only stop). */
export const estopBodySchema = z.object({ reason: reasonSchema.optional() }).strict();

/** `POST /reset` body: what to release and why (the reason is required). */
export const resetBodySchema = z
  .object({
    target: z.string().regex(/^(fleet|robot_[1-9][0-9]*)$/, {
      message: 'must be "fleet" or "robot_<n>"',
    }),
    reason: reasonSchema,
  })
  .strict();
export type ResetBody = z.infer<typeof resetBodySchema>;

export interface ResetMsg {
  target: string;
  reason: string;
  session: string;
  seq: number;
  mac: string;
}

/** A signed `ResetRequest` (igor-amr design 8.4): the gate checks mac, session, seq and reason. */
export function resetMsg(key: Secret, body: ResetBody, session: string, seq: number): ResetMsg {
  return {
    target: body.target,
    reason: body.reason,
    session,
    seq,
    mac: hmacHex(key, resetText(body.target, body.reason, session, seq)),
  };
}
