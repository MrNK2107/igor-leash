import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/*.test.ts', 'apps/**/*.test.ts', 'deploy/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
    // Keep memory low on a shared dev machine; CI can raise this.
    maxWorkers: process.env.CI ? undefined : 2,
  },
});
