import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// `npm run bench:planner`: only the planner benchmark, one worker, generous timeout.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  test: {
    include: ['test/planner.bench.ts'],
    maxWorkers: 1,
    testTimeout: 600_000,
  },
});
