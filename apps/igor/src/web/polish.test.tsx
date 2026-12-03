// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { StoreProvider } from './context';
import { CHIPS, newStore } from './testing';
import type { IgorStore } from './store';
import { History } from './ui/History';
import { ModeBadge, splitDetail } from './ui/ModeBadge';
import { Telemetry, playbackState } from './ui/Telemetry';
import { VerdictPanel } from './ui/VerdictPanel';

vi.mock('./scene/Scene', () => ({ default: () => null }));

afterEach(cleanup);

function renderWith(store: IgorStore, ui: React.ReactNode) {
  return render(<StoreProvider store={store}>{ui}</StoreProvider>);
}

describe('UI polish: History titles', () => {
  it('gives each history item the full command as its title', async () => {
    const store = newStore();
    renderWith(store, <History />);
    await act(async () => {
      await store.getState().submit(CHIPS.charge);
    });
    const item = screen.getByRole('button', { name: /APPROVED/ });
    expect(item.getAttribute('title')).toBe(CHIPS.charge);
  });
});

describe('UI polish: telemetry state pill', () => {
  it('maps playback to IDLE, PLAYING, PAUSED, DONE', () => {
    const base = { started: true, playing: false, index: 1, total: 5 };
    expect(playbackState({ ...base, started: false, total: 0, index: 0 })).toBe('IDLE');
    expect(playbackState({ ...base, playing: true })).toBe('PLAYING');
    expect(playbackState(base)).toBe('PAUSED');
    expect(playbackState({ ...base, index: 5 })).toBe('DONE');
  });

  it('shows the pill text through a whole run', async () => {
    const store = newStore();
    renderWith(store, <Telemetry />);
    const pill = () => screen.getByTestId('telemetry-state');
    expect(pill().textContent).toBe('IDLE');
    await act(async () => {
      await store.getState().submit(CHIPS.charge);
    });
    expect(pill().textContent).toBe('PLAYING');
    expect(pill().className).toContain('panel-pill-playing');
    act(() => store.getState().pause());
    expect(pill().textContent).toBe('PAUSED');
    act(() => store.getState().finish());
    expect(pill().textContent).toBe('DONE');
    expect(pill().className).toContain('panel-pill-done');
  });
});

describe('UI polish: rule chips layout', () => {
  it('uses the 3 x 3 grid (one row of 9 on desktop) when every chip is short, and wrapping when one is not checked', async () => {
    const store = newStore();
    renderWith(store, <VerdictPanel />);
    await act(async () => {
      await store.getState().submit(CHIPS.charge);
    });
    expect(screen.getByRole('list', { name: /safety rules checked/i }).className).toContain(
      'rule-list-grid',
    );
    expect(document.querySelectorAll('.rule-list .rule')).toHaveLength(9);
  });
});

describe('UI polish: mode badge', () => {
  it('splits a trailing reason and keeps the full sentence in text and title', () => {
    expect(splitDetail('Live AI is not set up for this build (no proxy URL).')).toEqual({
      lead: 'Live AI is not set up for this build ',
      reason: '(no proxy URL).',
      short: 'Live AI not configured · no proxy URL',
    });
    expect(splitDetail('Works offline, no key needed.')).toEqual({
      lead: '',
      reason: 'Works offline, no key needed.',
      short: 'Works offline, no key needed.',
    });
    renderWith(newStore(), <ModeBadge />);
    expect(screen.getByTestId('mode-badge').getAttribute('title')).toMatch(/no proxy url/i);
    expect(screen.getByTestId('mode-detail').textContent).toMatch(
      /Live AI is not set up for this build .*no proxy URL/,
    );
    expect(screen.getByTestId('mode-detail').textContent).toMatch(
      /Live AI not configured · no proxy URL/,
    );
  });
});

describe('UI polish: scope panel', () => {
  it('describes the real world honestly, in the left column under LAYERS and FLEET', () => {
    render(<App store={newStore()} speech={null} />);
    const scope = screen.getByRole('region', { name: 'Scope' });
    expect(scope.textContent).toContain('Not a robot controller.');
    expect(scope.textContent).toContain('9 rules (S1-S9)');
    // the Live AI reason moved out of the top bar (run 53): SCOPE shows it once
    expect(screen.getByTestId('scope-live').textContent).toMatch(
      /Live AI not configured . no proxy URL/,
    );
    expect(scope.textContent).toContain('70 x 50 m');
    expect(scope.textContent).toContain('6 robots');
    expect(scope.textContent).not.toMatch(/four warehouse robots/i);
    const left = screen.getByRole('complementary', { name: 'Layers, fleet and scope' });
    expect(left.lastElementChild).toBe(scope);
    expect(left.firstElementChild).toBe(screen.getByRole('region', { name: 'Layers' }));
  });
});
