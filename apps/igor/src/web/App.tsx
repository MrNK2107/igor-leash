import { lazy, Suspense, useEffect } from 'react';
import { StoreProvider, useIgor, useIgorStore } from './context';
import { usePlaybackClock, usePrefersReducedMotion } from './motion';
import type { IgorStore } from './store';
import { Chips } from './ui/Chips';
import { CommandBar } from './ui/CommandBar';
import { ErrorBoundary, SceneBoundary } from './ui/ErrorBoundary';
import { History } from './ui/History';
import { ModeBadge } from './ui/ModeBadge';
import { Playback } from './ui/Playback';
import { Telemetry } from './ui/Telemetry';
import { VerdictPanel } from './ui/VerdictPanel';

// three.js and friends live in their own chunk; the page shell paints first.
const Scene = lazy(() => import('./scene/Scene'));

function Mark() {
  // A robot head with a lantern eye: the one decorative element in the top bar.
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
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="4" y="7" width="16" height="12" rx="2" />
      <path d="M12 7V4M9 20v1M15 20v1" />
      <circle cx="12" cy="13" r="2.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function Legend() {
  return (
    <ul className="legend" aria-label="Map legend">
      <li>
        <span className="swatch swatch-nogo" aria-hidden="true" />
        <span className="legend-key">NO-GO</span> robots must never enter
      </li>
      <li>
        <span className="swatch swatch-human" aria-hidden="true" />
        <span className="legend-key">HUMAN</span> people walk here
      </li>
      <li>
        <span className="swatch swatch-slow" aria-hidden="true" />
        <span className="legend-key">SLOW</span> one cell per tick
      </li>
    </ul>
  );
}

function Shell() {
  const store = useIgorStore();
  const playing = useIgor((s) => s.playback?.playing ?? false);
  const reduced = usePrefersReducedMotion();
  usePlaybackClock(store, playing);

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
          <h1 className="wordmark">IGOR</h1>
        </div>
        <p className="purpose">
          Tell the robots what to do. Leash checks every plan against 8 safety rules before anything
          moves.
        </p>
        <div className="topbar-actions">
          <ModeBadge />
          <button type="button" className="btn" onClick={() => store.getState().reset()}>
            Reset warehouse
          </button>
          <a className="back-link" href="../">
            All demos
          </a>
        </div>
      </header>

      <main className="stage-area" id="main">
        <Playback />
        <div className="viewport">
          <SceneBoundary>
            <Suspense fallback={<div className="scene-fallback">Waking the warehouse…</div>}>
              <Scene store={store} reducedMotion={reduced} />
            </Suspense>
          </SceneBoundary>
        </div>
        <Legend />
      </main>

      <aside className="side" aria-label="Verdict, telemetry and history">
        <VerdictPanel />
        <Telemetry />
        <History />
        <section className="panel scope" aria-label="Scope">
          <h2 className="panel-title">Scope</h2>
          <p className="scope-text">
            Grid simulation of four warehouse robots. Moves are discrete ticks; battery and timing
            are simplified. Leash checks plans against 8 rules before anything moves. Not a robot
            controller.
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

export function App(props: { store: IgorStore }) {
  return (
    <ErrorBoundary>
      <StoreProvider store={props.store}>
        <Shell />
      </StoreProvider>
    </ErrorBoundary>
  );
}
