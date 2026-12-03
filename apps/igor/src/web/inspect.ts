import type { WarehouseState } from '../domain/types';
import type { ScenarioWorld, ZoneKind } from '../world';
import type { FieldReport, FleetRow } from './fleetView';
import type { Selection } from './pick';

/** What the INSPECTOR shows for a selection, pure. */
export interface InspectorFacts {
  kind: string;
  title: string;
  id: string;
  rows: { label: string; value: string; tone?: 'ok' | 'warn' | 'bad' }[];
  /** One plain sentence under the facts, when there is something to explain. */
  note?: string;
  colour?: string;
}

const ZONE_RULE: Readonly<Record<ZoneKind, string>> = {
  'no-go': 'S1: robots must never enter this zone at any tick.',
  human: 'S6: robots must never enter; a robot caught inside halts and leaves.',
  slow: 'S5: robots move at most one cell per tick here.',
};

const ZONE_KIND: Readonly<Record<ZoneKind, string>> = {
  'no-go': 'No-go zone',
  human: 'Human zone',
  slow: 'Slow zone',
};

const fmtCell = (c: { x: number; y: number }) => `(${c.x}, ${c.y})`;

/** The plain sentence for a field report: never reads as a bug. */
export function fieldSentence(r: FieldReport): string {
  const what =
    r.state === 'stopped'
      ? `Stopped by the safety field: ${r.cause} at ${r.distance.toFixed(1)} m.`
      : `Slowing for the safety field: ${r.cause} at ${r.distance.toFixed(1)} m.`;
  return `${what} The browser lidar shows what this robot's sensor sees; Leash already approved the plan, and the robot continues once the field is clear.`;
}

export function inspect(
  world: ScenarioWorld,
  state: WarehouseState,
  sel: Selection,
  fleet: readonly FleetRow[],
  fields: Readonly<Record<string, FieldReport>>,
): InspectorFacts | null {
  switch (sel.kind) {
    case 'robot': {
      const r = fleet.find((f) => f.id === sel.id);
      if (r === undefined) return null;
      const field = fields[r.id];
      const robotNo = Number(r.id.replace('robot-', ''));
      const facts: InspectorFacts = {
        kind: robotNo <= 2 ? 'Robot · lidar and camera' : 'Robot',
        title: `${r.short} · ${r.id}`,
        id: r.id,
        colour: r.colour,
        rows: [
          {
            label: 'Battery',
            value: `${r.battery} %`,
            tone: r.battery < 20 ? 'bad' : r.battery < 40 ? 'warn' : 'ok',
          },
          { label: 'Cell', value: fmtCell(r.cell) },
          { label: 'Task', value: r.task },
          { label: 'Carrying', value: r.carrying ? 'a pallet' : 'nothing' },
          {
            label: 'Safety field',
            value: field === undefined ? 'clear' : field.state,
            ...(field === undefined ? {} : { tone: field.state === 'stopped' ? 'bad' : 'warn' }),
          },
        ],
      };
      if (field !== undefined) facts.note = fieldSentence(field);
      return facts;
    }
    case 'aisle': {
      const a = world.aisles.find((e) => e.id === sel.id);
      if (a === undefined) return null;
      const pallets = state.aisles.find((e) => e.name === a.id)?.pallets ?? a.pallets;
      return {
        kind: 'Aisle',
        title: a.name,
        id: a.id,
        rows: [
          { label: 'Pallets waiting', value: String(pallets) },
          { label: 'Pick cell', value: fmtCell(a.pickCell) },
          { label: 'Racks', value: String(a.rackIds.length) },
        ],
      };
    }
    case 'rack': {
      const r = world.racks.find((e) => e.id === sel.id);
      if (r === undefined) return null;
      const full = r.slots.filter((s) => s.load !== 'empty').length;
      return {
        kind: 'Pallet racking',
        title: r.name,
        id: r.id,
        rows: [
          { label: 'Bays x levels', value: `${r.bays} x ${r.levels.length}` },
          { label: 'Slots in use', value: `${full} of ${r.slots.length}` },
          { label: 'Height', value: `${(r.levels[r.levels.length - 1] ?? 0).toFixed(1)} m` },
        ],
        note: 'Shelf cells: S4 keeps every robot off them.',
      };
    }
    case 'dock': {
      const d = world.docks.find((e) => e.id === sel.id);
      if (d === undefined) return null;
      return {
        kind: 'Dock door',
        title: d.name,
        id: d.id,
        rows: [
          { label: 'Door', value: String(d.number) },
          {
            label: 'Trailer',
            value:
              d.trailer === null
                ? 'none'
                : `${d.trailer.length.toFixed(1)} m, ${d.trailer.open ? 'door open' : 'door closed'}`,
          },
        ],
        note: 'The dock edge inside the door is a no-go zone (S1).',
      };
    }
    case 'staging': {
      const s = world.staging.find((e) => e.id === sel.id);
      if (s === undefined) return null;
      const dock = world.docks.find((d) => d.id === s.dockId);
      return {
        kind: 'Staging lane',
        title: s.name,
        id: s.id,
        rows: [
          { label: 'Pallets', value: String(s.pallets) },
          { label: 'Serves', value: dock?.name ?? s.dockId },
        ],
      };
    }
    case 'charger': {
      const c = world.chargers.find((e) => e.id === sel.id);
      if (c === undefined) return null;
      const here = fleet.find((f) => f.cell.x === c.cell.x && f.cell.y === c.cell.y);
      return {
        kind: 'Charger',
        title: c.name,
        id: c.id,
        rows: [
          { label: 'Cell', value: fmtCell(c.cell) },
          {
            label: 'Occupied by',
            value: here === undefined ? 'free' : `${here.short} (${here.battery} %)`,
          },
        ],
        note: 'S7 keeps enough battery for every robot to reach a charger.',
      };
    }
    case 'zone': {
      const z = world.zones.find((e) => e.id === sel.id);
      if (z === undefined) return null;
      return {
        kind: ZONE_KIND[z.kind],
        title: z.name,
        id: z.id,
        rows: [
          { label: 'Cells', value: String(z.cells.length) },
          { label: 'Derived from', value: z.derivedFrom },
        ],
        note: `${ZONE_RULE[z.kind]} ${z.reason}`.trim(),
      };
    }
    case 'room': {
      const r = world.rooms.find((e) => e.id === sel.id);
      if (r === undefined) return null;
      return {
        kind: r.kind === 'cold-room' ? 'Cold room' : r.kind === 'office' ? 'Office' : 'Break room',
        title: r.name,
        id: r.id,
        rows: [
          {
            label: 'Size',
            value: `${(r.rect.x1 - r.rect.x0).toFixed(0)} x ${(r.rect.z1 - r.rect.z0).toFixed(0)} m`,
          },
          { label: 'Doors', value: String(r.doors.length) },
        ],
      };
    }
    case 'conveyor':
    case 'workstation':
    case 'stack':
    case 'person':
    case 'forklift':
    case 'area': {
      const list =
        sel.kind === 'conveyor'
          ? world.conveyors
          : sel.kind === 'workstation'
            ? world.workstations
            : sel.kind === 'stack'
              ? world.stacks
              : sel.kind === 'person'
                ? world.people
                : sel.kind === 'forklift'
                  ? world.forklifts
                  : world.areas;
      const e = (list as readonly { id: string; name: string }[]).find((x) => x.id === sel.id);
      if (e === undefined) return null;
      const KIND: Record<typeof sel.kind, string> = {
        conveyor: 'Conveyor',
        workstation: 'Packing workstation',
        stack: 'Pallet stack',
        person: 'Person',
        forklift: 'Forklift',
        area: 'Area',
      };
      const note =
        sel.kind === 'person' || sel.kind === 'forklift'
          ? 'Always inside a human zone, which robots never enter (S6).'
          : sel.kind === 'conveyor' || sel.kind === 'workstation' || sel.kind === 'stack'
            ? 'A solid obstacle: robots plan around it.'
            : undefined;
      return {
        kind: KIND[sel.kind],
        title: e.name,
        id: e.id,
        rows: [],
        ...(note === undefined ? {} : { note }),
      };
    }
  }
}
