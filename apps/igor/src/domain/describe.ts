import { sameCell } from './geometry';
import type { Cell, WarehouseState } from './types';

/** "robot-2" -> "Robot 2". */
export function robotLabel(id: string): string {
  const m = /^robot-(\d+)$/.exec(id);
  return m === null ? id : `Robot ${m[1]}`;
}

export function cellText(c: Cell): string {
  return `(${c.x}, ${c.y})`;
}

/** "aisle-h" -> "aisle H", "aisle-4" -> "aisle 4". */
export function aisleLabel(name: string): string {
  const m = /^aisle-([a-z0-9]+)$/.exec(name);
  return m === null ? name : `aisle ${(m[1] as string).toUpperCase()}`;
}

/** "dock-door-3" -> "dock door 3", "marshalling-area" -> "the marshalling area". */
export function placeLabel(name: string): string {
  const words = name.replace(/-/g, ' ');
  return /\d$/.test(name) ? words : `the ${words}`;
}

/**
 * Plain-English name for a cell: a landmark if there is one (packing station, charger, zone,
 * aisle end, named place such as a dock door or staging lane), else its coordinates.
 */
export function describeCell(state: WarehouseState, c: Cell): string {
  if (sameCell(state.packingStation, c)) return 'the packing station';
  const charger = state.chargers.findIndex((ch) => sameCell(ch, c));
  if (charger >= 0) return `charger ${charger + 1}`;
  for (const z of state.zones) {
    if (z.cells.some((zc) => sameCell(zc, c))) return `the ${z.label} ${cellText(c)}`;
  }
  const aisle = state.aisles.find((a) => sameCell(a.end, c));
  if (aisle !== undefined) return `the end of ${aisleLabel(aisle.name)} ${cellText(c)}`;
  for (const p of state.places) {
    if (p.cells.some((pc) => sameCell(pc, c))) return `${placeLabel(p.name)} ${cellText(c)}`;
  }
  return `cell ${cellText(c)}`;
}

/** A landmark name and its cells, for "near ..." summaries. */
interface Landmark {
  text: string;
  cells: readonly Cell[];
}

function landmarksOf(state: WarehouseState): Landmark[] {
  const zoneNames = new Set(state.zones.map((z) => z.name));
  return [
    { text: 'the packing station', cells: [state.packingStation] },
    ...state.chargers.map((ch, i) => ({ text: `charger ${i + 1}`, cells: [ch] })),
    ...state.zones.map((z) => ({ text: `the ${z.label}`, cells: z.cells })),
    // Places that are only a zone under another name, or a charger / the packing station
    // listed above, would repeat a landmark.
    ...state.places
      .filter(
        (p) =>
          !zoneNames.has(p.name) &&
          !zoneNames.has(`zone-${p.name}`) &&
          p.name !== 'packing-station' &&
          !/^charger-\d+$/.test(p.name),
      )
      .map((p) => ({ text: placeLabel(p.name), cells: p.cells })),
  ];
}

const manhattanTo = (a: Cell, b: Cell): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

/**
 * The nearest landmark within `maxDistance` cells (Manhattan) of `c`, skipping `exclude`
 * (texts). Ties go to the earlier landmark (packing station, chargers, zones, places).
 */
export function nearestLandmark(
  state: WarehouseState,
  c: Cell,
  maxDistance: number,
  exclude: readonly string[] = [],
): string | undefined {
  let best: { text: string; d: number } | undefined;
  for (const l of landmarksOf(state)) {
    if (exclude.includes(l.text)) continue;
    let d = Infinity;
    for (const lc of l.cells) d = Math.min(d, manhattanTo(lc, c));
    if (d <= maxDistance && (best === undefined || d < best.d)) best = { text: l.text, d };
  }
  return best?.text;
}

/** Ticks are shown to operators counting from 1 (`Violation.step` counts from 0). */
export function atTick(stepIndex: number): string {
  return `This happens at tick ${stepIndex + 1}.`;
}
