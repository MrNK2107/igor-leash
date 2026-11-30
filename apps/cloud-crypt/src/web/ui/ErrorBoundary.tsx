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
        <h1>Cloud Crypt hit a problem</h1>
        <p>
          Something went wrong while drawing the page. The infrastructure here is simulated, so
          nothing real was changed. Reload the page to start again.
        </p>
        <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      </main>
    );
  }
}
