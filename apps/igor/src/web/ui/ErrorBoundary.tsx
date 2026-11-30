import { Component, type ReactNode } from 'react';

/** Last line of defence: a plain message instead of a blank page. Nothing real is at stake. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="fatal" role="alert">
        <h1>IGOR hit a problem</h1>
        <p>
          Something went wrong while drawing the page. The warehouse here is simulated, so no real
          robot was affected. Reload the page to start again.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}

/** Keeps a failing 3D scene (no WebGL, lost context) from taking the rest of the console down. */
export class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="scene-fallback" role="alert">
        <p>
          The 3D view could not start on this device (WebGL is unavailable).
          <br />
          Commands, verdicts and telemetry still work.
        </p>
      </div>
    );
  }
}
