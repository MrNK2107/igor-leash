import './zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { browserTimer, readProxyUrl } from './adapters';
import { browserStorage } from './prefs';
import { createBridgeClient } from './ros/bridge';
import { createIgorStore } from './store';
import './theme.css';
import { parseWorldUrl, worldSearch } from './url';

const fromUrl = parseWorldUrl(window.location.search);
const store = createIgorStore({
  proxyUrl: readProxyUrl(import.meta.env),
  storage: browserStorage(),
  timer: browserTimer(),
  choice: { mapId: fromUrl.mapId, scenarioId: fromUrl.scenarioId, seed: fromUrl.seed },
  notice: fromUrl.reason,
  // ROS live mode only when asked for: the public site never talks to localhost by itself
  bridge: fromUrl.ros ? createBridgeClient(globalThis.fetch.bind(globalThis)) : undefined,
});

// The URL follows the map, scenario and seed, so a copied link opens the same world.
store.subscribe((s, prev) => {
  if (s.mapId === prev.mapId && s.scenarioId === prev.scenarioId && s.seed === prev.seed) return;
  const search = worldSearch(window.location.search, s);
  window.history.replaceState(
    null,
    '',
    `${window.location.pathname}${search}${window.location.hash}`,
  );
});

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element.');
createRoot(root).render(
  <StrictMode>
    <App store={store} debug={fromUrl.debug} />
  </StrictMode>,
);
