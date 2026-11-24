import '@fontsource/creepster/latin-400.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { browserTimer, readProxyUrl } from './adapters';
import { browserStorage } from './prefs';
import { createIgorStore } from './store';
import './theme.css';

const store = createIgorStore({
  proxyUrl: readProxyUrl(import.meta.env),
  storage: browserStorage(),
  timer: browserTimer(),
});

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element.');
createRoot(root).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
