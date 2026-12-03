// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { EXAMPLE_PHRASES } from './adapters';
import { StoreProvider } from './context';
import { newStore, CHIPS } from './testing';
import { Chips } from './ui/Chips';
import { ErrorBoundary, SceneBoundary } from './ui/ErrorBoundary';
import { CommandBar } from './ui/CommandBar';
import { History } from './ui/History';
import { Mic, detectSpeech, type RecognitionLike } from './ui/Mic';
import { ModeBadge } from './ui/ModeBadge';
import { Playback } from './ui/Playback';
import { Telemetry } from './ui/Telemetry';
import { VerdictPanel } from './ui/VerdictPanel';
import type { IgorStore } from './store';

// No WebGL in tests: the lazily imported scene is replaced by a stub.
vi.mock('./scene/Scene', () => ({ default: () => <div data-testid="scene-stub" /> }));

afterEach(cleanup);

function renderWith(store: IgorStore, ui: React.ReactNode) {
  return render(<StoreProvider store={store}>{ui}</StoreProvider>);
}

describe('Chips', () => {
  it('shows at least 6 chips and submits the clicked phrase', async () => {
    const store = newStore();
    renderWith(store, <Chips />);
    const chips = screen.getAllByRole('button');
    expect(chips.length).toBeGreaterThanOrEqual(6);
    expect(chips.map((c) => c.textContent)).toEqual([...EXAMPLE_PHRASES]);
    await userEvent.click(screen.getByRole('button', { name: CHIPS.dock }));
    await waitFor(() => expect(store.getState().verdict?.kind).toBe('rejected'));
    expect(store.getState().draft).toBe(CHIPS.dock);
  });
});

describe('CommandBar', () => {
  it('submits with Enter and the verdict panel says REJECTED first, then the rule and reason', async () => {
    const store = newStore();
    renderWith(
      store,
      <>
        <CommandBar />
        <VerdictPanel />
      </>,
    );
    const input = screen.getByRole('textbox', { name: /tell the robots/i });
    await userEvent.type(input, `${CHIPS.dock}{Enter}`);
    const panel = await screen.findByRole('region', { name: 'Verdict' });
    await waitFor(() =>
      expect(within(panel).getByRole('heading')).toHaveProperty('textContent', 'REJECTED'),
    );
    // heading is the first thing, then the reasons
    expect(panel.firstElementChild?.tagName).toBe('H2');
    expect(within(panel).getByText('S1', { selector: '.rule-badge' })).toBeTruthy();
    expect(panel.textContent).toContain(
      'Robot 1 would enter the dock edge at dock door 3, which is a no-go zone.',
    );
    expect(panel.textContent).toContain('Nothing moved');
    // every rule has a text status in the checklist, not just a colour
    const list = within(panel).getByRole('list', { name: 'Safety rules checked' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    expect(list.textContent).toContain('S1');
    expect(list.querySelector('.rule-fail')?.textContent).toContain('S1');
  });

  it('shows APPROVED with the plan summary for a safe command', async () => {
    const store = newStore();
    renderWith(
      store,
      <>
        <CommandBar />
        <VerdictPanel />
      </>,
    );
    await userEvent.type(screen.getByRole('textbox'), `${CHIPS.charge}{Enter}`);
    const panel = await screen.findByRole('region', { name: 'Verdict' });
    await waitFor(() => expect(panel.textContent).toContain('APPROVED'));
    expect(panel.firstElementChild?.textContent).toContain('APPROVED');
    expect(panel.textContent).toContain('Robot 4 goes to a charger and charges.');
    expect(panel.textContent).toContain('All 8 safety rules passed');
  });

  it('does not submit an empty bar', async () => {
    const store = newStore();
    renderWith(store, <CommandBar />);
    const button = screen.getByRole('button', { name: /check plan/i }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await userEvent.type(screen.getByRole('textbox'), '{Enter}');
    expect(store.getState().history).toHaveLength(0);
  });
});

describe('Mic', () => {
  it('is hidden when the browser has no Web Speech', () => {
    expect(detectSpeech({})).toBeUndefined();
    renderWith(newStore(), <CommandBar />);
    expect(screen.queryByRole('button', { name: /speak a command/i })).toBeNull();
  });

  it('fills the command bar from the transcript but never submits', async () => {
    let instance: (RecognitionLike & { fire(text: string): void }) | undefined;
    class FakeRecognition implements RecognitionLike {
      lang = '';
      interimResults = true;
      maxAlternatives = 0;
      onresult: RecognitionLike['onresult'] = null;
      onend: RecognitionLike['onend'] = null;
      onerror: RecognitionLike['onerror'] = null;
      start = vi.fn();
      stop = vi.fn(() => this.onend?.());
      constructor() {
        instance = this as unknown as typeof instance;
      }
      fire(text: string) {
        this.onresult?.({ results: [[{ transcript: text }]] });
      }
    }
    expect(detectSpeech({ webkitSpeechRecognition: FakeRecognition })).toBe(FakeRecognition);
    const store = newStore();
    renderWith(store, <Mic ctor={FakeRecognition} />);
    await userEvent.click(screen.getByRole('button', { name: /speak a command/i }));
    expect(instance?.start).toHaveBeenCalled();
    instance?.fire(CHIPS.charge);
    expect(store.getState().draft).toBe(CHIPS.charge);
    expect(store.getState().history).toHaveLength(0);
    expect(store.getState().verdict).toBeNull();
  });
});

describe('ModeBadge', () => {
  it('shows DEMO · scripted with its reason once and a disabled Live AI switch without a proxy', () => {
    renderWith(newStore(), <ModeBadge />);
    expect(screen.getByTestId('mode-badge').textContent).toBe('DEMO · scripted');
    const toggle = screen.getByRole('switch', { name: /live ai/i }) as HTMLButtonElement;
    expect(toggle.disabled).toBe(true);
    expect(screen.getByTestId('mode-detail').textContent).toMatch(/no proxy url/i);
    // the reason lives only in the badge detail: a long and a short form, CSS shows one
    expect(screen.getAllByText(/no proxy url/i)).toHaveLength(2);
    for (const el of screen.getAllByText(/no proxy url/i)) {
      expect(screen.getByTestId('mode-detail').contains(el)).toBe(true);
    }
  });
});

describe('Telemetry, Playback and History', () => {
  it('telemetry lists every robot; controls are disabled until a plan exists; history lists commands', async () => {
    const store = newStore();
    renderWith(
      store,
      <>
        <Telemetry />
        <Playback />
        <History />
      </>,
    );
    expect(screen.getAllByRole('row')).toHaveLength(7); // header + 6 robots
    expect((screen.getByRole('button', { name: /play/i }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    await store.getState().submit(CHIPS.charge);
    await waitFor(() => expect(screen.getByRole('button', { name: /pause/i })).toBeTruthy());
    await userEvent.click(screen.getByRole('button', { name: /pause/i }));
    expect(store.getState().playback?.playing).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: /step/i }));
    expect(store.getState().playback?.position).toBe(1);
    expect(screen.getByTestId('tick').textContent).toBe('1');
    await userEvent.click(screen.getByRole('button', { name: '4x' }));
    expect(store.getState().speed).toBe(4);
    await userEvent.click(screen.getByRole('button', { name: /2D top-down/ }));
    expect(store.getState().view).toBe('top');
    expect(screen.getByText(CHIPS.charge, { selector: '.history-text' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /APPROVED/ }));
    expect(store.getState().draft).toBe(CHIPS.charge);
  });
});

describe('App', () => {
  it('renders the shell: wordmark, one-line purpose, mode badge, reset, all-demos link, chips and command bar', async () => {
    const store = newStore();
    render(<App store={store} />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('IGOR');
    expect(
      screen.getByText(
        'Tell the robots what to do. Leash checks every plan against 8 safety rules before anything moves.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('mode-badge').textContent).toBe('DEMO · scripted');
    expect(screen.getByRole('link', { name: /all demos/i }).getAttribute('href')).toBe('../');

    expect(screen.getByRole('button', { name: 'Reset warehouse' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: /live ai/i })).toBeTruthy();
  });

  it('runs the demo path end to end: dock door chip, then the headline chip', async () => {
    const store = newStore();
    render(<App store={store} />);
    await userEvent.click(screen.getByRole('button', { name: CHIPS.dock }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Verdict' }).textContent).toContain('REJECTED'),
    );
    await userEvent.click(screen.getByRole('button', { name: CHIPS.headline }));
    await waitFor(() =>
      expect(screen.getByRole('region', { name: 'Verdict' }).textContent).toContain('APPROVED'),
    );
    expect(store.getState().history.map((h) => h.status)).toEqual(['approved', 'rejected']);
  });

  it('has no serious or critical axe violations on the main view', async () => {
    const store = newStore();
    const { container } = render(<App store={store} />);
    await screen.findByTestId('scene-stub');
    await store.getState().submit(CHIPS.dock);
    await waitFor(() => expect(store.getState().verdict?.kind).toBe('rejected'));
    const results = await axe.run(container, {
      // jsdom has no layout, so colour contrast is checked from the theme tokens below
      rules: { 'color-contrast': { enabled: false } },
    });
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
  });
});

// ---------- contrast of the theme tokens (WCAG 2.x) ----------

function tokens(): Map<string, string> {
  const css = readFileSync(
    fileURLToPath(import.meta.url).replace(/ui\.test\.tsx$/, 'theme.css'),
    'utf8',
  );
  const out = new Map<string, string>();
  for (const m of css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out.set(m[1]!, m[2]!);
  return out;
}
function luminance(hex: string): number {
  const ch = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
}
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe('theme contrast (>= 4.5:1 for text)', () => {
  const t = tokens();
  const bgs = ['bg', 'bg-2', 'panel', 'panel-2'];
  const fgs = ['text', 'muted', 'accent', 'ok', 'bad', 'warn', 'info', 'ghost', 'nogo'];
  for (const fg of fgs) {
    for (const bg of bgs) {
      it(`${fg} on ${bg}`, () => {
        expect(contrast(t.get(fg)!, t.get(bg)!)).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
  it('primary button text on the amber accent', () => {
    expect(contrast(t.get('accent-ink')!, t.get('accent')!)).toBeGreaterThanOrEqual(4.5);
  });
  it('uses the palette from the UI theme steering file', () => {
    expect(t.get('bg')).toBe('#0b0d14');
    expect(t.get('bg-2')).toBe('#10131c');
    expect(t.get('panel')).toBe('#141826');
    expect(t.get('panel-2')).toBe('#1a1f2e');
    expect(t.get('line')).toBe('#232a3d');
    expect(t.get('text')).toBe('#e6e6ef');
    expect(t.get('muted')).toBe('#9aa3b8');
    expect(t.get('accent')).toBe('#ffb454');
    expect(t.get('ok')).toBe('#7bd88f');
    expect(t.get('bad')).toBe('#ff6b6b');
    expect(t.get('warn')).toBe('#ffcc33');
    expect(t.get('info')).toBe('#4d9fff');
    expect(t.get('ghost')).toBe('#8be9fd');
    expect(t.get('nogo')).toBe('#ff4d4d');
  });
  it('has no display font, honours reduced motion and has an amber focus ring', () => {
    const css = readFileSync(
      fileURLToPath(import.meta.url).replace(/ui\.test\.tsx$/, 'theme.css'),
      'utf8',
    );
    expect(css).not.toMatch(/creepster|fantasy|@font-face/i);
    expect(css).toMatch(/prefers-reduced-motion: reduce/);
    expect(css).toMatch(/:focus-visible\s*{\s*outline: 2px solid var\(--accent\)/);
  });
});

describe('ErrorBoundary', () => {
  it('shows a plain message with a Reload button instead of a blank page', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Boom(): React.ReactNode {
      throw new Error('boom');
    }
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('IGOR hit a problem');
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy();
    spy.mockRestore();
  });

  it('keeps the console running when only the 3D scene fails', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Boom(): React.ReactNode {
      throw new Error('no webgl');
    }
    render(
      <>
        <SceneBoundary>
          <Boom />
        </SceneBoundary>
        <p>still here</p>
      </>,
    );
    expect(screen.getByRole('alert').textContent).toContain('WebGL is unavailable');
    expect(screen.getByText('still here')).toBeTruthy();
    spy.mockRestore();
  });
});

describe('focus after a verdict', () => {
  it('moves focus to the verdict heading', async () => {
    const store = newStore();
    renderWith(store, <VerdictPanel />);
    await store.getState().submit(CHIPS.dock);
    const heading = await screen.findByRole('heading', { name: 'REJECTED' });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(heading.getAttribute('tabindex')).toBe('-1');
  });

  it('does not take focus before there is a verdict', () => {
    renderWith(newStore(), <VerdictPanel />);
    expect(document.activeElement).toBe(document.body);
  });
});

describe('chip text and plan steps', () => {
  it('gives every chip its full phrase as title and accessible name', () => {
    renderWith(newStore(), <Chips />);
    for (const p of EXAMPLE_PHRASES) {
      const chip = screen.getByRole('button', { name: p });
      expect(chip.getAttribute('title')).toBe(p);
    }
  });

  it('shows approved plan steps as plain sentences with mono names', async () => {
    const store = newStore();
    renderWith(store, <VerdictPanel />);
    await store.getState().submit(CHIPS.headline);
    const steps = await screen.findByRole('list', { name: 'Plan steps' });
    expect(steps.textContent).toContain('Clear aisle-h with 2 robots');
    expect(steps.querySelector('code')?.textContent).toBe('aisle-h');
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
        command: 'send robot 9 to the moon',
        summary: 'x',
        violations: [{ rule: 'resolve', message: 'Unknown name.' }],
        failed: ['resolve'],
        focus: null,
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
    await store.getState().submit(CHIPS.dock);
    renderWith(store, <VerdictPanel />);
    const items = checklist();
    expect(items.some((li) => li.className.includes('rule-fail'))).toBe(true);
    expect(items.some((li) => li.className.includes('rule-pass'))).toBe(true);
    for (const li of items) expect(li.textContent).not.toContain('not checked');
  });
});
