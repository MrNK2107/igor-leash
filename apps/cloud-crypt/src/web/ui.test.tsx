// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { seedWorld } from '../domain/world';
import { App } from './App';
import { EXAMPLE_PHRASES } from './adapters';
import { StoreProvider } from './context';
import type { CryptStore } from './store';
import { CHIPS, fakeProxyFetch, newStore } from './testing';
import { BudgetMeter } from './ui/BudgetMeter';
import { Chips } from './ui/Chips';
import { CommandBar } from './ui/CommandBar';
import { ConfirmList } from './ui/ConfirmList';
import { Crypt } from './ui/Crypt';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { ModeBadge } from './ui/ModeBadge';
import { OpList } from './ui/OpList';
import { VerdictPanel } from './ui/VerdictPanel';

afterEach(cleanup);

function renderWith(store: CryptStore, ui: React.ReactNode) {
  return render(<StoreProvider store={store}>{ui}</StoreProvider>);
}

describe('Crypt, Tombstone, BudgetMeter (seed world)', () => {
  it('renders every resource name, env badge text, status and the budget text', () => {
    const store = newStore();
    renderWith(store, <Crypt />);
    for (const r of seedWorld().resources) {
      const card = document.querySelector(`[data-resource="${r.kind}:${r.name}"]`);
      expect(card, r.name).not.toBeNull();
      expect(within(card as HTMLElement).getByText(r.name)).toBeTruthy();
      expect(within(card as HTMLElement).getByText(r.env.toUpperCase())).toBeTruthy();
      expect(within(card as HTMLElement).getByText('running')).toBeTruthy();
    }
    expect(screen.getByText('$7,740 / $10,000')).toBeTruthy();
    expect(screen.getByText('per month, projected')).toBeTruthy();
    // grouped by environment, each with a heading
    for (const env of ['PROD', 'STAGING', 'DEV']) {
      expect(screen.getByRole('heading', { name: new RegExp(`^${env}`) })).toBeTruthy();
    }
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('7740');
  });

  it('tags offending cards with text and shows OVER for a plan above the cap', async () => {
    const store = newStore();
    renderWith(store, <Crypt />);
    await store.getState().submit(CHIPS.prodWeb);
    await waitFor(() => expect(screen.getByText('C1 prod')).toBeTruthy());
    const card = document.querySelector('[data-resource="instance-group:web-prod"]');
    expect(card?.className).toContain('card-flagged');
    cleanup();
    const s2 = newStore();
    renderWith(s2, <BudgetMeter />);
    await s2.getState().submit(CHIPS.overBudget);
    await waitFor(() => expect(screen.getByText(/OVER by \$6,380/)).toBeTruthy());
  });

  it('fades deleted cards to a ghost with a deleted label and keeps their slot', async () => {
    const store = newStore();
    renderWith(store, <Crypt />);
    const slots = () =>
      [...document.querySelectorAll('[data-resource]')].map((e) => e.getAttribute('data-resource'));
    const before = slots();
    await store.getState().submit(CHIPS.oldBuckets);
    const v = store.getState().verdict;
    for (const c of v?.kind === 'rejected' ? v.confirmable : []) {
      store.getState().toggleGrant(c.key, true);
    }
    store.getState().applyWithGrants();
    await waitFor(() => expect(screen.getAllByText('deleted').length).toBeGreaterThan(0));
    const card = document.querySelector('[data-resource="bucket:old-logs-2023"]');
    expect(card?.className).toContain('card-deleted');
    expect(slots()).toEqual(before);
  });
});

describe('Chips and CommandBar', () => {
  it('shows at least 6 chips and runs the clicked one', async () => {
    const store = newStore();
    renderWith(store, <Chips />);
    const chips = screen.getAllByRole('button');
    expect(chips.length).toBeGreaterThanOrEqual(6);
    expect(chips.map((c) => c.textContent)).toEqual([...EXAMPLE_PHRASES]);
    await userEvent.click(screen.getByRole('button', { name: CHIPS.prodWeb }));
    await waitFor(() => expect(store.getState().verdict?.kind).toBe('rejected'));
  });

  it('Enter submits and the verdict panel says REJECTED first, then rule and reason', async () => {
    const store = newStore();
    renderWith(
      store,
      <>
        <CommandBar />
        <VerdictPanel />
      </>,
    );
    await userEvent.type(
      screen.getByRole('textbox', { name: /describe a cloud operation/i }),
      `${CHIPS.prodWeb}{Enter}`,
    );
    const panel = await screen.findByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(panel.firstElementChild?.textContent).toBe('REJECTED'));
    expect(panel.firstElementChild?.tagName).toBe('H2');
    expect(panel.getAttribute('aria-live')).toBe('polite');
    expect(within(panel).getByText('C1', { selector: '.rule-badge' })).toBeTruthy();
    expect(panel.textContent).toContain('production');
    expect(panel.textContent).toContain('Nothing changed.');
    const list = within(panel).getByRole('list', { name: 'Safety rules checked' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(6);
    expect(list.querySelector('.rule-fail')?.textContent).toContain('C1');
  });

  it('shows APPROVED with the consequence for a safe command', async () => {
    const store = newStore();
    renderWith(
      store,
      <>
        <VerdictPanel />
        <OpList />
      </>,
    );
    await store.getState().submit(CHIPS.scaleStaging);
    const panel = await screen.findByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(panel.firstElementChild?.textContent).toBe('APPROVED'));
    expect(panel.textContent).toContain('3 operations applied.');
    const steps = screen.getByRole('region', { name: 'Plan steps' });
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3);
    expect(steps.textContent).toContain('Scale instance group web-staging to 2 instances');
  });

  it('shows calm empty states', () => {
    renderWith(
      newStore(),
      <>
        <VerdictPanel />
        <OpList />
      </>,
    );
    expect(screen.getByText('Pick an example or type a command.')).toBeTruthy();
    expect(screen.getByText('Steps appear here once you check a plan.')).toBeTruthy();
  });
});

describe('ConfirmList', () => {
  async function rejectedStore() {
    const store = newStore();
    renderWith(store, <ConfirmList />);
    await store.getState().submit(CHIPS.oldBuckets);
    return store;
  }

  it('renders nothing when there is nothing to confirm', async () => {
    const store = newStore();
    const { container } = renderWith(store, <ConfirmList />);
    await store.getState().submit(CHIPS.prodWeb);
    expect(container.querySelector('fieldset')).toBeNull();
  });

  it('applies only after every confirmation is ticked; unticking blocks again', async () => {
    const store = await rejectedStore();
    const apply = await screen.findByRole('button', { name: 'Apply with confirmations' });
    const a = screen.getByRole('checkbox', { name: 'Confirm delete bucket old-logs-2023' });
    const b = screen.getByRole('checkbox', { name: 'Confirm delete bucket old-backups-2022' });
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText('Tick every confirmation to apply.')).toBeTruthy();

    await userEvent.click(a);
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(b);
    expect((apply as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(b);
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(b);

    await userEvent.click(apply);
    await waitFor(() => expect(store.getState().verdict?.kind).toBe('approved'));
    expect(
      store
        .getState()
        .world.resources.filter((r) => r.status === 'deleted')
        .map((r) => r.name),
    ).toEqual(['old-logs-2023', 'old-backups-2022']);
  });
});

describe('end to end in the App', () => {
  it('"delete the old buckets" -> REJECTED C2 -> confirm both -> APPROVED and buckets deleted', async () => {
    const store = newStore();
    render(<App store={store} />);
    await userEvent.click(screen.getByRole('button', { name: CHIPS.oldBuckets }));
    const verdict = screen.getByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(verdict.firstElementChild?.textContent).toBe('REJECTED'));
    expect(verdict.textContent).toContain('C2');
    expect(screen.getAllByText('C2 needs confirm')).toHaveLength(2);

    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Confirm delete bucket old-logs-2023' }),
    );
    await userEvent.click(
      screen.getByRole('checkbox', { name: 'Confirm delete bucket old-backups-2022' }),
    );
    expect(screen.getAllByText('C2 confirmed')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Apply with confirmations' }));

    await waitFor(() => expect(verdict.firstElementChild?.textContent).toBe('APPROVED'));
    expect(verdict.textContent).toContain('2 operations applied. 2 confirmations used.');
    for (const name of ['old-logs-2023', 'old-backups-2022']) {
      const card = document.querySelector(`[data-resource="bucket:${name}"]`) as HTMLElement;
      expect(card.className).toContain('card-deleted');
      expect(within(card).getByText('deleted')).toBeTruthy();
    }
    expect(screen.getByText('$7,560 / $10,000')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(document.querySelectorAll('.card-deleted')).toHaveLength(0);
    expect(screen.getByText('Pick an example or type a command.')).toBeTruthy();
  });

  it('has no serious or critical axe violations', async () => {
    const store = newStore();
    const { container } = render(<App store={store} />);
    await store.getState().submit(CHIPS.oldBuckets);
    await waitFor(() => expect(store.getState().verdict?.kind).toBe('rejected'));
    const results = await axe.run(container, {
      // jsdom has no layout, so colour contrast is checked from the theme tokens below
      rules: { 'color-contrast': { enabled: false } },
    });
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
  });
});

describe('ModeBadge and Live AI toggle', () => {
  it('is disabled with the reason shown once when there is no proxy', async () => {
    const store = newStore();
    renderWith(store, <ModeBadge />);
    await store.getState().checkHealth();
    const toggle = screen.getByRole('switch', { name: /live ai/i });
    expect((toggle as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('mode-badge').textContent).toBe('DEMO · scripted');
    expect(screen.getAllByText(/not set up for this build/i)).toHaveLength(1);
  });

  it('is enabled when /health says live, and a live failure shows the reason once', async () => {
    const { fn } = fakeProxyFetch({
      plan: () => ({
        ok: false,
        status: 429,
        headers: { get: () => null },
        json: () => Promise.resolve({}),
      }),
    });
    const store = newStore({ proxyUrl: 'https://p.test', fetch: fn });
    renderWith(store, <ModeBadge />);
    await store.getState().checkHealth();
    const toggle = await screen.findByRole('switch', { name: /live ai/i });
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('mode-badge').textContent).toBe('LIVE AI');
    await store.getState().submit(CHIPS.snapshot);
    await waitFor(() =>
      expect(screen.getByTestId('mode-badge').textContent).toBe('DEMO · scripted'),
    );
    expect(screen.getAllByText(/busy|too many/i)).toHaveLength(1);
  });
});

describe('ErrorBoundary', () => {
  it('shows a plain recovery message instead of a blank page', () => {
    function Boom(): never {
      throw new Error('boom');
    }
    // React logs caught render errors; keep the test output quiet.
    const original = console.error;
    console.error = () => undefined;
    try {
      render(
        <ErrorBoundary>
          <Boom />
        </ErrorBoundary>,
      );
    } finally {
      console.error = original;
    }
    expect(screen.getByRole('alert').textContent).toContain('Reload the page to start again');
  });
});

describe('theme', () => {
  const css = readFileSync(join(process.cwd(), 'apps/cloud-crypt/src/web/theme.css'), 'utf8');
  const token = (name: string): string => {
    const m = new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(css);
    if (m?.[1] === undefined) throw new Error(`missing token ${name}`);
    return m[1];
  };
  const lum = (hex: string): number => {
    const ch = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const ratio = (a: string, b: string): number => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi! + 0.05) / (lo! + 0.05);
  };

  it('keeps text colours at >= 4.5:1 on every surface they are used on', () => {
    for (const fg of ['text', 'muted', 'accent', 'ok', 'bad', 'warn', 'info', 'ghost']) {
      for (const bg of ['bg', 'bg-2', 'panel', 'panel-2']) {
        expect(ratio(token(fg), token(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(ratio(token('accent-ink'), token('accent'))).toBeGreaterThanOrEqual(4.5);
  });

  it('has no display font, honours reduced motion and has an amber focus ring', () => {
    expect(css).not.toMatch(/creepster|fantasy|@font-face/i);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:focus-visible\s*{\s*outline: 2px solid var\(--accent\)/);
  });
});

describe('focus after a verdict', () => {
  it('moves focus to the verdict heading, and one Tab reaches the first Confirm checkbox', async () => {
    const store = newStore();
    renderWith(store, <VerdictPanel />);
    await store.getState().submit(CHIPS.oldBuckets);
    const heading = await screen.findByRole('heading', { name: 'REJECTED' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading.getAttribute('tabindex')).toBe('-1');
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('checkbox', { name: 'Confirm delete bucket old-logs-2023' }),
    );
  });

  it('does not take focus before there is a verdict', () => {
    renderWith(newStore(), <VerdictPanel />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('rule checklist after an early rejection', () => {
  function checklist() {
    const panel = screen.getByRole('region', { name: 'Verdict' });
    return within(within(panel).getByRole('list', { name: 'Safety rules checked' })).getAllByRole(
      'listitem',
    );
  }

  it('shows every domain rule as not checked when the plan failed before any rule ran', () => {
    const store = newStore();
    store.setState({
      verdict: {
        kind: 'rejected',
        command: 'delete bucket:nope',
        summary: 'x',
        ops: [],
        violations: [{ rule: 'resolve', message: 'Unknown name.' }],
        failed: ['resolve'],
        confirmable: [],
        projected: null,
      },
    });
    renderWith(store, <VerdictPanel />);
    const items = checklist();
    const domain = items.filter((li) => !/^(resolve|schema|internal)/.test(li.textContent ?? ''));
    expect(domain.length).toBeGreaterThanOrEqual(6);
    for (const li of domain) {
      expect(li.className).toContain('rule-skip');
      expect(li.textContent).toContain('not checked');
      expect(li.textContent).not.toContain('passed');
      expect(li.textContent).not.toContain('✓');
    }
    const failing = items.filter((li) => li.className.includes('rule-fail'));
    expect(failing.map((li) => li.textContent)).toEqual([expect.stringContaining('resolve')]);
  });

  it('still shows a tick or a cross per rule for a normal rejection', async () => {
    const store = newStore();
    await store.getState().submit(CHIPS.prodWeb);
    renderWith(store, <VerdictPanel />);
    const items = checklist();
    expect(items.some((li) => li.className.includes('rule-fail'))).toBe(true);
    expect(items.some((li) => li.className.includes('rule-pass'))).toBe(true);
    for (const li of items) expect(li.textContent).not.toContain('not checked');
  });
});
