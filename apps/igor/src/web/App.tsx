import { lazy, Suspense, useEffect } from 'react';
import { StoreProvider, useIgor, useIgorStore } from './context';
import { usePlaybackClock, usePrefersReducedMotion } from './motion';
import type { IgorStore } from './store';
import { Chips } from './ui/Chips';
import { CommandBar } from './ui/CommandBar';
import { ErrorBoundary, SceneBoundary } from './ui/ErrorBoundary';
import { FleetPanel } from './ui/FleetPanel';
import { InspectorPanel } from './ui/InspectorPanel';
import { LayersPanel } from './ui/LayersPanel';
import { Legend } from './ui/Legend';
import { LowerPanel } from './ui/LowerPanel';
import { detectSpeech, SpeechContext, type RecognitionCtor } from './ui/Mic';
import { ViewToggle } from './ui/Playback';
import { RecordingDock } from './ui/Recording';
import { ScopePanel } from './ui/ScopePanel';
import { Telemetry } from './ui/Telemetry';
import { TopBar } from './ui/TopBar';
import { VerdictPanel } from './ui/VerdictPanel';

// three.js and friends live in their own chunk; the page shell paints first.
const Scene = lazy(() => import('./scene/Scene'));

/** How often ROS live mode re-reads the bridge state (the latched e-stop, rosbridge link). */
const ROS_POLL_MS = 2000;

/** The URL's fallback reason, shown once over the stage until dismissed. */
function Notice() {
  const store = useIgorStore();
  const notice = useIgor((s) => s.notice);
  if (notice === null) return null;
  return (
    <div className="notice" role="status">
      <span>{notice}</span>
      <button
        type="button"
        className="btn btn-quiet"
        onClick={() => store.getState().dismissNotice()}
      >
        Dismiss
      </button>
    </div>
  );
}

function Shell(props: { debug: boolean }) {
  const store = useIgorStore();
  const playing = useIgor((s) =>
    s.mode === 'recording'
      ? s.recording.status === 'ready' && s.recording.playing
      : (s.playback?.playing ?? false),
  );
  const recording = useIgor((s) => s.mode === 'recording');
  const rosOn = useIgor((s) => s.ros.status !== 'off');
  const reduced = usePrefersReducedMotion();
  usePlaybackClock(store, playing);

  useEffect(() => {
    void store.getState().checkHealth();
  }, [store]);

  useEffect(() => {
    if (!rosOn) return;
    void store.getState().checkRos();
    const t = setInterval(() => void store.getState().checkRos(), ROS_POLL_MS);
    // odometry, verdicts and violations stream in over rosbridge
    const close = store.getState().connectRos();
    return () => {
      clearInterval(t);
      close();
    };
  }, [store, rosOn]);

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
      <TopBar />

      <aside className="left" aria-label="Layers, fleet and scope">
        <LayersPanel />
        <FleetPanel />
        <ScopePanel />
      </aside>

      <main className="stage-area" id="main">
        <div className="viewport">
          <SceneBoundary>
            <Suspense fallback={<div className="scene-fallback">Waking the warehouse…</div>}>
              <Scene store={store} reducedMotion={reduced} debug={props.debug} />
            </Suspense>
          </SceneBoundary>
          <Notice />
          <div className="stage-tools">
            <ViewToggle />
          </div>
          <Legend />
        </div>
        <footer className={recording ? 'dock dock-recording' : 'dock'} id="command">
          {recording ? (
            <RecordingDock />
          ) : (
            <>
              <Chips />
              <CommandBar />
            </>
          )}
        </footer>
      </main>

      <aside className="side" aria-label="Verdict, telemetry, inspector, tasks and history">
        <VerdictPanel />
        <Telemetry />
        <InspectorPanel />
        <LowerPanel />
      </aside>
    </div>
  );
}

export function App(props: {
  store: IgorStore;
  /** Web Speech constructor; `null` means unsupported. Default: detect from `window`. */
  speech?: RecognitionCtor | null;
  /** ?debug=1: show the renderer's draw-call overlay over the stage. */
  debug?: boolean;
}) {
  const speech =
    props.speech === undefined
      ? detectSpeech(typeof window === 'undefined' ? undefined : window)
      : (props.speech ?? undefined);
  return (
    <ErrorBoundary>
      <StoreProvider store={props.store}>
        <SpeechContext.Provider value={speech}>
          <Shell debug={props.debug === true} />
        </SpeechContext.Provider>
      </StoreProvider>
    </ErrorBoundary>
  );
}
