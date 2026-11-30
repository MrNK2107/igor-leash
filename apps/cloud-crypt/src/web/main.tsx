import './zod-config';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { browserTimer, readProxyUrl } from './adapters';
import { createCryptStore } from './store';
import './theme.css';

const store = createCryptStore({
  proxyUrl: readProxyUrl(import.meta.env),
  timer: browserTimer(),
});

const root = document.getElementById('root');
if (root === null) throw new Error('Missing #root element.');
createRoot(root).render(
  <StrictMode>
    <App store={store} />
  </StrictMode>,
);
