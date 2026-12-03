import { describe, expect, it } from 'vitest';
import { modeSearch, parseWorldUrl, worldSearch } from './url';

describe('parseWorldUrl', () => {
  it('defaults to fulfilment / night-pick / seed 1 with no reason', () => {
    expect(parseWorldUrl('')).toEqual({
      mapId: 'fulfilment',
      scenarioId: 'night-pick',
      seed: 1,
      reason: null,
      debug: false,
      ros: false,
      mode: 'scripted',
    });
  });

  it('reads a valid map, scenario, seed and debug flag', () => {
    expect(parseWorldUrl('?map=fulfilment&scenario=blocked-aisle&seed=7&debug=1')).toEqual({
      mapId: 'fulfilment',
      scenarioId: 'blocked-aisle',
      seed: 7,
      reason: null,
      debug: true,
      ros: false,
      mode: 'scripted',
    });
  });

  it('falls back on bad values and reports only the first problem', () => {
    const r = parseWorldUrl('?map=moon&scenario=%3Cscript%3E&seed=-3');
    expect([r.mapId, r.scenarioId, r.seed]).toEqual(['fulfilment', 'night-pick', 1]);
    expect(r.reason).toBe('Unknown map in the link, showing fulfilment instead.');
    expect(parseWorldUrl('?seed=1.5').reason).toMatch(/whole number/);
    expect(parseWorldUrl('?scenario=freezer-run').reason).toMatch(/Unknown scenario/);
  });
});

describe('worldSearch', () => {
  it('writes map, scenario and seed and keeps every other parameter', () => {
    const s = worldSearch('?debug=1&map=moon&ros=1', {
      mapId: 'fulfilment',
      scenarioId: 'blocked-aisle',
      seed: 3,
    });
    expect(s).toBe('?map=fulfilment&scenario=blocked-aisle&seed=3&debug=1&ros=1');
    expect(parseWorldUrl(s)).toMatchObject({ scenarioId: 'blocked-aisle', seed: 3, ros: true });
  });
});

describe('mode in the URL', () => {
  it('opens the Gazebo recording with ?mode=recording, anything else is scripted', () => {
    expect(parseWorldUrl('?mode=recording').mode).toBe('recording');
    expect(parseWorldUrl('?mode=gazebo').mode).toBe('scripted');
    expect(parseWorldUrl('').mode).toBe('scripted');
  });
  it('writes and removes mode, keeping the other parameters', () => {
    expect(modeSearch('?map=fulfilment&seed=1', 'recording')).toBe(
      '?map=fulfilment&seed=1&mode=recording',
    );
    expect(modeSearch('?map=fulfilment&mode=recording', 'scripted')).toBe('?map=fulfilment');
    expect(modeSearch('?mode=recording', 'scripted')).toBe('');
  });
});
