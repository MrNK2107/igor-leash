// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { StoreProvider } from './context';
import type { IgorStore } from './store';
import { CHIPS, newStore } from './testing';
import { LowerPanel } from './ui/LowerPanel';
import { RosPill, ROS_LOCAL_ONLY } from './ui/RosPill';
import { ScopePanel } from './ui/ScopePanel';
import { TaskBoard } from './ui/TaskBoard';

vi.mock('./scene/Scene', () => ({ default: () => <div data-testid="scene-stub" /> }));

afterEach(cleanup);

function renderWith(store: IgorStore, ui: React.ReactNode) {
  return render(<StoreProvider store={store}>{ui}</StoreProvider>);
}

const statusOf = (id: string) =>
  document.querySelector(`[data-task="${id}"]`)?.getAttribute('data-status');

describe('TASK board', () => {
  it('says what it is for before a plan exists, and lists the open pallets', () => {
    renderWith(newStore(), <TaskBoard />);
    expect(screen.getByText(/No plan yet/)).toBeTruthy();
    expect(screen.getByText('Open pallets')).toBeTruthy();
  });

  it('lists the legs of clear aisle H and flips their status with the playback tick', async () => {
    const store = newStore();
    renderWith(store, <TaskBoard />);
    await act(async () => {
      await store.getState().submit(CHIPS.headline);
    });
    const tasks = [...document.querySelectorAll('[data-task]')];
    expect(tasks).toHaveLength(6);
    expect(screen.getAllByText('Pick up a pallet at aisle H')).toHaveLength(2);
    expect(screen.getAllByText('Deliver the pallet to the packing station')).toHaveLength(2);
    expect(statusOf('robot-1:1')).toBe('active');
    expect(statusOf('robot-1:2')).toBe('queued');
    expect(screen.getByTestId('task-summary').textContent).toBe('2 active · 4 queued · 0 done');
    // every status carries a word, never colour alone
    expect(within(tasks[0] as HTMLElement).getByText('ACTIVE')).toBeTruthy();

    // jump to the end of robot 1's pick: it is done, the delivery is active
    const p = store.getState().playback;
    const robot1Pick = 28;
    await act(async () => {
      store.setState({
        playback: p === null ? null : { ...p, position: robot1Pick, playing: false },
      });
    });
    expect(statusOf('robot-1:1')).toBe('done');
    expect(statusOf('robot-1:2')).toBe('active');
    await act(async () => {
      store.getState().finish();
    });
    expect(screen.getByTestId('task-summary').textContent).toBe('0 active · 0 queued · 6 done');
  });
});

describe('TASKS and HISTORY tabs', () => {
  it('shows HISTORY until a plan runs, then TASKS; the other tab is one click away', async () => {
    const store = newStore();
    renderWith(store, <LowerPanel />);
    expect(screen.getByRole('tab', { name: /History/, selected: true })).toBeTruthy();
    await act(async () => {
      await store.getState().submit(CHIPS.charge);
    });
    expect(screen.getByRole('tab', { name: 'Tasks', selected: true })).toBeTruthy();
    expect(screen.getByRole('tabpanel').textContent).toContain('Charge at charger');
    await userEvent.click(screen.getByRole('tab', { name: /History/ }));
    expect(screen.getByRole('tab', { name: /History/, selected: true })).toBeTruthy();
    expect(screen.getByRole('tabpanel').textContent).toContain(CHIPS.charge);
    // arrow keys move between the tabs
    screen.getByRole('tab', { name: /History/ }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('tab', { name: 'Tasks', selected: true })).toBeTruthy();
  });

  it('the console has VERDICT, TELEMETRY, the tabs and no serious accessibility violations', async () => {
    const store = newStore();
    const { container } = render(<App store={store} speech={null} />);
    await act(async () => {
      await store.getState().submit(CHIPS.headline);
    });
    expect(screen.getByRole('region', { name: 'Telemetry' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Tasks and history' })).toBeTruthy();
    // the inspector is a one-line prompt until something is selected
    expect(container.querySelector('.inspector-empty')).not.toBeNull();
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(' | ')}`)).toEqual([]);
  });
});

describe('ROS pill and SCOPE', () => {
  it('reads "ROS · local only" in the deployed build, with an icon and an explanation', () => {
    renderWith(newStore(), <RosPill />);
    const pill = screen.getByTestId('ros-pill');
    expect(pill.textContent).toBe(ROS_LOCAL_ONLY);
    expect(ROS_LOCAL_ONLY).toBe('ROS · local only');
    // not colour alone: the words say it, an icon backs them, the title explains
    expect(pill.querySelector('svg')).not.toBeNull();
    expect(pill.getAttribute('title')).toMatch(/Gazebo/);
  });

  it('is in the top bar of the app', () => {
    render(<App store={newStore()} speech={null} />);
    const bar = screen.getByRole('banner');
    expect(within(bar).getByTestId('ros-pill').textContent).toBe('ROS · local only');
  });

  it('SCOPE explains ROS mode and points to ros/README.md', () => {
    renderWith(newStore(), <ScopePanel />);
    const line = screen.getByTestId('scope-ros').textContent ?? '';
    expect(line).toMatch(/ROS 2 Jazzy and Gazebo/);
    expect(line).toMatch(/local only/);
    expect(line).toContain('ros/README.md');
  });
});
