// Runs TypeScript source from plain Node scripts, using the Vite already pinned in the repo.
// The sources use extensionless relative imports, which Node cannot resolve by itself.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Starts a quiet Vite SSR loader (no port, no watcher, no output on stdout, which matters for
 * stdio MCP servers) and returns `load(path)` plus `close()`.
 */
export async function createTsLoader() {
  const server = await createServer({
    root: repoRoot,
    configFile: false,
    appType: 'custom',
    logLevel: 'silent',
    clearScreen: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  return {
    load: (path) => server.ssrLoadModule(path),
    close: () => server.close(),
  };
}
