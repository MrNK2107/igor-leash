import { describe, expect, it } from 'vitest';
import type { Tick, WarehouseState } from '../../../apps/igor/src/domain';
import { canonicalBody, planBody } from '../src/body';
import { heartbeatMsg } from '../src/heartbeat';
import { resetMsg } from '../src/reset';
import { Secret } from '../src/secret';
import { heartbeatText, hmacHex, planId, resetText } from '../src/sign';
import { golden, initialState } from './fakes';

const key = new Secret(golden.key);

interface GoldenBody {
  carrying: string[];
  issuedAtMs: number;
  map: string;
  robots: [string, number, number][];
  scenario: string;
  seq: number;
  session: string;
  ticks: [string, number, number, number, number][][];
  worldHash: string;
}

describe('shared signing goldens (ros/igor_gate/test/golden.json)', () => {
  it('signs the golden plan body with the golden signature and plan id', () => {
    expect(hmacHex(key, golden.plan.canonical)).toBe(golden.plan.signature);
    expect(planId(golden.plan.canonical)).toBe(golden.plan.planId);
  });

  it('rebuilds the golden canonical body byte for byte from a state and ticks', () => {
    const doc = JSON.parse(golden.plan.canonical) as GoldenBody;
    const base = initialState();
    const cells = new Map(doc.robots.map(([id, x, y]) => [id, { x, y }]));
    const state: WarehouseState = {
      ...base,
      robots: base.robots.map((r) => ({
        ...r,
        cell: cells.get(r.id) ?? r.cell,
        carrying: doc.carrying.includes(r.id),
      })),
    };
    expect(doc.carrying.length).toBeGreaterThan(0);
    // Moves deliberately out of state order: the body sorts them back.
    const ticks: Tick[] = doc.ticks.map((t) => ({
      moves: [...t].reverse().map(([robot, x, y, gx, gy]) => ({
        robot: robot as Tick['moves'][number]['robot'],
        to: { x, y },
        ...(gx === -1 && gy === -1 ? {} : { goal: { x: gx, y: gy } }),
      })),
    }));
    const body = planBody(
      {
        mapId: doc.map,
        scenarioId: doc.scenario,
        worldHash: doc.worldHash,
        session: doc.session,
        seq: doc.seq,
        issuedAtMs: doc.issuedAtMs,
      },
      state,
      ticks,
    );
    expect(canonicalBody(body)).toBe(golden.plan.canonical);
  });

  it('matches the golden heartbeat and reset MACs (domain-separated texts)', () => {
    const hb = golden.heartbeat.fields;
    expect(heartbeatText(hb.session, hb.seq, hb.stampMs)).toBe(golden.heartbeat.text);
    expect(heartbeatMsg(key, hb.session, hb.seq, hb.stampMs).mac).toBe(golden.heartbeat.mac);
    const r = golden.reset.fields;
    expect(resetText(r.target, r.reason, r.session, r.seq)).toBe(golden.reset.text);
    expect(resetMsg(key, { target: r.target, reason: r.reason }, r.session, r.seq).mac).toBe(
      golden.reset.mac,
    );
  });

  it('a plan signature never verifies as a heartbeat', () => {
    const hb = golden.heartbeat.fields;
    expect(golden.plan.signature).not.toBe(heartbeatMsg(key, hb.session, hb.seq, hb.stampMs).mac);
    expect(golden.heartbeat.text.startsWith('{')).toBe(false);
  });

  it('never prints the key', () => {
    expect(String(key)).toBe('[redacted]');
    expect(JSON.stringify({ key })).not.toContain(golden.key);
    expect(key.scrub(`x${golden.key}y`)).toBe('x[redacted]y');
  });
});
