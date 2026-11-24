import { Component, lazy, Suspense, useEffect, type ReactNode } from 'react';
import { StoreProvider, useIgor, useIgorStore } from './context';
import { usePlaybackClock, usePrefersReducedMotion } from './motion';
import type { IgorStore } from './store';
import { Chips } from './ui/Chips';
import { CommandBar } from './ui/CommandBar';
import { History } from './ui/History';
import { ModeBadge } from './ui/ModeBadge';
import { Playback } from './ui/Playback';
import { Telemetry } from './ui/Telemetry';
import { VerdictPanel } from './ui/VerdictPanel';

// three.js and friends live in their own chunk; the page shell paints first.
const Scene = lazy(() => import('./scene/Scene'));

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (this.state.failed) {
      return (
        <div className="scene-fallback" role="alert">
          The 3D view could not start on this device (WebGL is unavailable). Commands, verdicts and
          telemetry still work.
        </div>
      );
    }
    return this.props.children;
  }
}

function Legend() {
  return (
    <ul className="legend" aria-label="Map legend">
      <li>
        <span className="swatch swatch-nogo" aria-hidden="true" /> NO-GO: robots must never enter
      </li>
      <li>
        <span className="swatch swatch-human" aria-hidden="true" /> HUMAN: people walk here
      </li>
      <li>
        <span className="swatch swatch-slow" aria-hidden="true" /> SLOW: one cell per tick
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
      const t = e.target as HTMLElement | null;
      const typing = t !== null && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName);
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
      <header className="header">
        <h1 className="logo" aria-label="IGOR">
          IGOR
        </h1>
        <p className="tagline">
          Tell the robots what to do. Leash checks every plan against 8 safety rules before anything
          moves.
        </p>
        <ModeBadge />
        <a className="back-link" href="../">
          <span aria-hidden="true">← </span>Back to Leash
        </a>
      </header>

      <main className="stage-area" id="main">
        <div className="stage">
          <SceneBoundary>
            <Suspense fallback={<div className="scene-fallback">Waking the warehouse…</div>}>
              <Scene store={store} reducedMotion={reduced} />
            </Suspense>
          </SceneBoundary>
          <Playback />
          <Legend />
        </div>
      </main>

      <aside className="side" aria-label="Verdict and telemetry">
        <VerdictPanel />
        <Telemetry />
        <History />
        <button type="button" className="btn btn-reset" onClick={() => store.getState().reset()}>
          Reset warehouse
        </button>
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
    <StoreProvider store={props.store}>
      <Shell />
    </StoreProvider>
  );
}
