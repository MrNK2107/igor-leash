import './zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { browserTimer, readProxyUrl } from './adapters';
import { browserStorage } from './prefs';
import { REPLAY_JSON } from './replay/replaySchema';
import { createBridgeClient } from './ros/bridgeApi';
import type { SocketLike } from './ros/rosbridge';
import { createIgorStore } from './store';
import './theme.css';
import { modeSearch, parseWorldUrl, worldSearch } from './url';

const fromUrl = parseWorldUrl(window.location.search);
// ROS live mode only when asked for (`?ros=1`, or a local build with VITE_ROS=1): the public
// site never talks to localhost by itself.
const rosOn = fromUrl.ros || import.meta.env['VITE_ROS'] === '1';
const store = createIgorStore({
  proxyUrl: readProxyUrl(import.meta.env),
  storage: browserStorage(),
  timer: browserTimer(),
  choice: { mapId: fromUrl.mapId, scenarioId: fromUrl.scenarioId, seed: fromUrl.seed },
  notice: fromUrl.reason,
  bridge: rosOn ? createBridgeClient(globalThis.fetch.bind(globalThis)) : undefined,
  rosbridge: rosOn
    ? {
        // the browser WebSocket has every member SocketLike names
        socket: (url) => new WebSocket(url) as unknown as SocketLike,
        timers: {
          setTimeout: (fn, ms) => window.setTimeout(fn, ms),
          clearTimeout: (h) => window.clearTimeout(h as number),
        },
      }
    : undefined,
  now: () => performance.now(),
  // same-origin, so the CSP's connect-src 'self' covers it
  loadReplay: async () => {
    const res = await fetch(new URL(REPLAY_JSON, document.baseURI), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`replay ${res.status}`);
    return (await res.json()) as unknown;
  },
});

// The URL follows the map, scenario, seed and mode, so a copied link opens the same view.
store.subscribe((s, prev) => {
  const worldSame =
    s.mapId === prev.mapId && s.scenarioId === prev.scenarioId && s.seed === prev.seed;
  if (worldSame && s.mode === prev.mode) return;
  const search = modeSearch(worldSearch(window.location.search, s), s.mode);
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${search}${window.location.hash}`,
  );
});
if (fromUrl.mode === 'recording') void store.getState().setMode('recording');

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element.');
createRoot(root).render(
  <StrictMode>
    <App store={store} debug={fromUrl.debug} />
  </StrictMode>,
);
