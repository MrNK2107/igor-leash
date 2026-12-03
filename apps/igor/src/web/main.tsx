import './zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { browserTimer, readProxyUrl } from './adapters';
import { browserStorage } from './prefs';
import { createIgorStore } from './store';
import './theme.css';
import { parseWorldUrl } from './url';

const fromUrl = parseWorldUrl(window.location.search);
const store = createIgorStore({
  proxyUrl: readProxyUrl(import.meta.env),
  storage: browserStorage(),
  timer: browserTimer(),
  choice: { mapId: fromUrl.mapId, scenarioId: fromUrl.scenarioId, seed: fromUrl.seed },
  notice: fromUrl.reason,
});

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element.');
createRoot(root).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
