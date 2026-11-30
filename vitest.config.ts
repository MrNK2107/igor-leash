import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // `apps/*/src/web` tests opt in to jsdom per file (`// @vitest-environment jsdom`); all others run in node.
    include: [
      'packages/**/*.test.ts',
      'apps/**/*.test.ts',
      'apps/**/*.test.tsx',
      'deploy/**/*.test.ts',
      'scripts/**/*.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // Keep memory low on a shared dev machine; CI can raise this.
    maxWorkers: process.env.CI ? undefined : 2,
    testTimeout: process.env.CI ? 5_000 : 20_000,
  },
});
