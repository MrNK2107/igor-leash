/* Dock doors with aprons (dock levellers), staging lanes, and trailers backed in from the yard. */

import { rect, sideRect } from '../geom';
import type { MapSpec } from '../layout';
import { dockName, stagingName, toId } from '../names';
import type { Rng } from '../rng';
import type { Area, DockDoor, Rect, StagingLane } from '../types';
import { wallId } from './shell';

export interface DockParts {
  docks: DockDoor[];
  staging: StagingLane[];
  areas: Area[];
}

export const LIVERIES = 6;

function bounds(rects: Rect[]): Rect {
  return rect(
    Math.min(...rects.map((r) => r.x0)),
    Math.min(...rects.map((r) => r.z0)),
    Math.max(...rects.map((r) => r.x1)),
    Math.max(...rects.map((r) => r.z1)),
  );
}

export function buildDocks(spec: MapSpec, rng: Rng): DockParts {
  const parts: DockParts = { docks: [], staging: [], areas: [] };
  spec.docks.forEach((bank, b) => {
    const bankRng = rng.fork(`bank:${b}`);
    const n = bank.starts.length;
    const count = bankRng.int(Math.min(bank.minTrailers, n), n);
    const withTrailer = new Set(bankRng.shuffle(bank.starts.map((_, i) => i)).slice(0, count));
    const footprint: Rect[] = [];
    bank.starts.forEach((along, i) => {
      const number = bank.firstNumber + i;
      const name = dockName(number);
      const id = toId(name);
      const a0 = along;
      const a1 = along + bank.doorWidth;
      const apron = sideRect(bank.side, a0, a1, 0, bank.apronDepth, spec.width, spec.depth);
      parts.docks.push({
        id,
        name,
        kind: 'dock',
        number,
        wallId: wallId(bank.side),
        facing: bank.side,
        doorRect: sideRect(bank.side, a0, a1, 0, spec.shell.wallThickness, spec.width, spec.depth),
        apron,
        trailer: withTrailer.has(i)
          ? {
              id: `trailer-${number}`,
              length: bank.trailerLength,
              livery: bankRng.int(0, LIVERIES - 1),
              open: bankRng.chance(0.6),
              tractor: bankRng.chance(0.4),
            }
          : null,
      });
      const laneName = stagingName(number);
      const lane = sideRect(
        bank.side,
        a0,
        a0 + bank.staging.width,
        bank.staging.inward,
        bank.staging.inward + bank.staging.length,
        spec.width,
        spec.depth,
      );
      parts.staging.push({
        id: toId(laneName),
        name: laneName,
        kind: 'staging',
        dockId: id,
        rect: lane,
        pallets: bank.staging.pallets[i] ?? 0,
      });
      footprint.push(apron, lane);
    });
    if (footprint.length > 0) {
      const name = spec.docks.length > 1 ? `Dock area ${b + 1}` : 'Dock area';
      parts.areas.push({ id: toId(name), name, kind: 'docks', rect: bounds(footprint) });
    }
  });
  return parts;
}
