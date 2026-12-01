// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App';
import { StoreProvider } from './context';
import { CHIPS, newStore } from './testing';
import { History } from './ui/History';
import { ModeBadge, splitDetail } from './ui/ModeBadge';

afterEach(cleanup);

describe('UI polish: History titles', () => {
  it('gives each history item the full command as its title', async () => {
    const store = newStore();
    render(
      <StoreProvider store={store}>
        <History />
      </StoreProvider>,
    );
    await act(async () => {
      await store.getState().submit(CHIPS.snapshot);
    });
    const item = screen.getByRole('button', { name: /Reuse command/ });
    expect(item.getAttribute('title')).toBe(CHIPS.snapshot);
  });
});

describe('UI polish: mode badge', () => {
  it('splits a trailing reason and keeps the full sentence in text and title', () => {
    expect(splitDetail('Live AI is not set up for this build (no proxy URL).').reason).toBe(
      '(no proxy URL).',
    );
    expect(splitDetail('Live AI is not set up for this build (no proxy URL).').short).toBe(
      'Live AI not configured · no proxy URL',
    );
    expect(splitDetail('Works offline, no key needed.').lead).toBe('');
    render(
      <StoreProvider store={newStore()}>
        <ModeBadge />
      </StoreProvider>,
    );
    expect(screen.getByTestId('mode-badge').getAttribute('title')).toMatch(/no proxy url/i);
    expect(screen.getByTestId('mode-detail').textContent).toMatch(/no proxy url/i);
    expect(screen.getByText('Live AI not configured · no proxy URL')).toBeTruthy();
  });
});

describe('UI polish: scope panel', () => {
  it('renders the SCOPE card last in the side column', () => {
    render(<App store={newStore()} />);
    const scope = screen.getByRole('region', { name: 'Scope' });
    expect(scope.textContent).toContain('Not a billing tool.');
    expect(scope.textContent).toContain('6 rules');
    expect(scope.parentElement?.lastElementChild).toBe(scope);
  });
});
