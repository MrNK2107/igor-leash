/* Building shell: outer walls with openings, columns, roof trusses, skylights and high-bay lights. */

import { rect, roundMm, sideRect } from '../geom';
import type { MapSpec } from '../layout';
import { dockName, toId } from '../names';
import type { Column, Facing, Light, Rect, Skylight, Truss, Wall, WallOpening } from '../types';

export interface ShellParts {
  walls: Wall[];
  columns: Column[];
  trusses: Truss[];
  skylights: Skylight[];
  lights: Light[];
}

const SIDE_NAMES: Record<Facing, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
const SIDES: Facing[] = ['N', 'E', 'S', 'W'];

export const wallId = (side: Facing): string => `${SIDE_NAMES[side].toLowerCase()}-wall`;

function wallLength(side: Facing, spec: MapSpec): number {
  return side === 'N' || side === 'S' ? spec.width : spec.depth;
}

function openingsFor(side: Facing, spec: MapSpec): WallOpening[] {
  const openings: WallOpening[] = [];
  for (const bank of spec.docks.filter((b) => b.side === side)) {
    bank.starts.forEach((along, i) => {
      openings.push({
        id: `${toId(dockName(bank.firstNumber + i))}-opening`,
        kind: 'dock',
        along,
        width: bank.doorWidth,
        height: bank.doorHeight,
        sill: 0,
      });
    });
  }
  for (const door of spec.shell.doors.filter((d) => d.side === side)) {
    openings.push({
      id: toId(door.name),
      kind: door.kind,
      along: door.along,
      width: door.width,
      height: door.height,
      sill: 0,
    });
  }
  spec.shell.windows
    .filter((w) => w.side === side)
    .forEach((w, i) => {
      openings.push({
        id: `${wallId(side)}-window-${i + 1}`,
        kind: 'window',
        along: w.along,
        width: w.width,
        height: w.height,
        sill: w.sill,
      });
    });
  return openings.sort((a, b) => a.along - b.along || a.id.localeCompare(b.id));
}

/** The solid footprint of a wall: its rectangle minus every floor-level opening. */
export function wallSolids(wall: Wall): Rect[] {
  const horizontal = wall.side === 'N' || wall.side === 'S';
  const start = horizontal ? wall.rect.x0 : wall.rect.z0;
  const end = horizontal ? wall.rect.x1 : wall.rect.z1;
  const gaps = wall.openings
    .filter((o) => o.sill === 0)
    .map((o) => [start + o.along, start + o.along + o.width] as const)
    .sort((a, b) => a[0] - b[0]);
  const pieces: Rect[] = [];
  let cursor = start;
  const push = (a: number, b: number) => {
    if (b - a <= 0.001) return;
    pieces.push(
      horizontal ? rect(a, wall.rect.z0, b, wall.rect.z1) : rect(wall.rect.x0, a, wall.rect.x1, b),
    );
  };
  for (const [g0, g1] of gaps) {
    push(cursor, g0);
    cursor = Math.max(cursor, g1);
  }
  push(cursor, end);
  return pieces;
}

export function buildShell(spec: MapSpec): ShellParts {
  const { shell } = spec;
  const walls: Wall[] = SIDES.map((side) => ({
    id: wallId(side),
    name: `${SIDE_NAMES[side]} wall`,
    kind: 'wall',
    side,
    rect: sideRect(side, 0, wallLength(side, spec), 0, shell.wallThickness, spec.width, spec.depth),
    height: shell.wallHeight,
    openings: openingsFor(side, spec),
  }));

  const columns: Column[] = shell.columns.map(([x, z], i) => ({
    id: `column-${i + 1}`,
    name: `Column ${i + 1}`,
    kind: 'column',
    x,
    z,
    size: shell.columnSize,
    height: shell.wallHeight,
  }));

  const trussZs: number[] = [];
  for (let z = shell.trussSpacing; z < spec.depth - 0.5; z += shell.trussSpacing) {
    trussZs.push(roundMm(z));
  }
  const trusses: Truss[] = trussZs.map((z, i) => ({
    id: `truss-${i + 1}`,
    z,
    x0: 0,
    x1: spec.width,
    y: shell.trussY,
  }));

  const bays = [0, ...trussZs, spec.depth];
  const skylights: Skylight[] = [];
  for (let k = 1; k + 1 < bays.length; k += 2) {
    const z0 = (bays[k] ?? 0) + 1.5;
    const z1 = (bays[k + 1] ?? 0) - 1.5;
    if (z1 - z0 < 1) continue;
    skylights.push({
      id: `skylight-${skylights.length + 1}`,
      rect: rect(shell.skylightInset, roundMm(z0), spec.width - shell.skylightInset, roundMm(z1)),
      y: shell.trussY + 0.6,
    });
  }

  const [dx, dz] = shell.lightSpacing;
  const lights: Light[] = [];
  for (let z = dz / 2; z < spec.depth; z += dz) {
    for (let x = dx / 2; x < spec.width; x += dx) {
      lights.push({
        id: `light-${lights.length + 1}`,
        x: roundMm(x),
        z: roundMm(z),
        y: shell.lightY,
      });
    }
  }

  return { walls, columns, trusses, skylights, lights };
}
