import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { TEST_KEY } from './fakes';

describe('loadConfig', () => {
  it('refuses to start without LEASH_GATE_KEY', () => {
    const r = loadConfig({});
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.error).toMatch(/LEASH_GATE_KEY is not set; the leash-bridge refuses to start/);
  });

  it('refuses a short or non-printable key without echoing it', () => {
    for (const bad of ['too-short-key', `${TEST_KEY} with spaces`]) {
      const r = loadConfig({ LEASH_GATE_KEY: bad });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).not.toContain(bad);
    }
  });

  it('reads defaults and keeps the key wrapped', () => {
    const r = loadConfig({ LEASH_GATE_KEY: TEST_KEY });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.rosbridgeUrl).toBe('ws://127.0.0.1:9090');
    expect(r.value.port).toBe(8787);
    expect(r.value.mapId).toBe('fulfilment');
    expect(r.value.scenarioId).toBe('night-pick');
    expect(JSON.stringify(r.value)).not.toContain(TEST_KEY);
  });

  it('refuses a non-local rosbridge URL and an unknown scenario', () => {
    expect(loadConfig({ LEASH_GATE_KEY: TEST_KEY, ROSBRIDGE_URL: 'ws://10.0.0.5:9090' }).ok).toBe(
      false,
    );
    const r = loadConfig({ LEASH_GATE_KEY: TEST_KEY, IGOR_SCENARIO: 'no-such-shift' });
    expect(r.ok).toBe(false);
  });
});
