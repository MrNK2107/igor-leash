import type { Secret } from './secret';

/**
 * A line logger that can never print the key: each line is scrubbed before it reaches the sink
 * (stderr in `main.ts`, an array in tests).
 */
export function createLogger(key: Secret, sink: (line: string) => void): (line: string) => void {
  return (line) => sink(`leash-bridge: ${key.scrub(line)}`);
}
