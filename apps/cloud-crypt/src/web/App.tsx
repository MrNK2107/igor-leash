import { useEffect } from 'react';
import { StoreProvider, useCryptStore } from './context';
import type { CryptStore } from './store';
import { Chips } from './ui/Chips';
import { CommandBar } from './ui/CommandBar';
import { Crypt } from './ui/Crypt';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { History } from './ui/History';
import { ModeBadge } from './ui/ModeBadge';
import { OpList } from './ui/OpList';
import { VerdictPanel } from './ui/VerdictPanel';

function Mark() {
  // An arched stone with a lantern dot: the one decorative element in the top bar.
  return (
    <svg
      className="mark"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M5 21V10a7 7 0 0 1 14 0v11z" />
      <path d="M9 21v-5h6v5" />
      <circle cx="12" cy="10" r="1.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function Shell() {
  const store = useCryptStore();

  useEffect(() => {
    void store.getState().checkHealth();
  }, [store]);

  // "/" jumps to the command bar, like many consoles.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      const typing = t instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
      if (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        document.querySelector<HTMLInputElement>('[data-command-input]')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <a className="skip-link" href="#command">
        Skip to the command bar
      </a>
      <header className="topbar">
        <div className="brand">
          <Mark />
          <h1 className="wordmark">Cloud Crypt</h1>
        </div>
        <p className="purpose">
          An LLM proposes cloud operations. Leash verifies them before anything runs.
        </p>
        <div className="topbar-actions">
          <ModeBadge />
          <button type="button" className="btn" onClick={() => store.getState().reset()}>
            Reset
          </button>
          <a className="back-link" href="../">
            All demos
          </a>
        </div>
      </header>

      <main className="stage" id="main">
        <Crypt />
      </main>

      <aside className="side" aria-label="Verdict, plan steps and history">
        <VerdictPanel />
        <OpList />
        <History />
        <section className="panel scope" aria-label="Scope">
          <h2 className="panel-title">Scope</h2>
          <p className="scope-text">
            Simulated cloud with 14 resources and a cost model in whole dollars. No real cloud
            account is touched. Leash checks plans against 6 rules before any operation runs. Not a
            billing tool.
          </p>
        </section>
      </aside>

      <footer className="dock" id="command">
        <Chips />
        <CommandBar />
      </footer>
    </div>
  );
}

export function App(props: { store: CryptStore }) {
  return (
    <ErrorBoundary>
      <StoreProvider store={props.store}>
        <Shell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
