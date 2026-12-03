import { buildSystemPrompt } from 'leash/llm';
import { describe, expect, it } from 'vitest';
import { isLeashSystemPrompt, MAX_LINE_CHARS } from '../../../deploy/proxy/src/guard';
import { catalog } from '../src/domain/catalog';
import { describeCell } from '../src/domain/describe';
import { toWarehouseState } from '../src/domain/fromWorld';
import { buildWorld, MAP_IDS, scenariosFor } from '../src/world';
import { classicState } from './fixtures/classic';

// igor-world requirement 4.7: per map, the catalog names robots, aisles, zones and places with
// summaries that carry facts and never coordinates, and every line passes the proxy's guard.
const CASES = [
  { id: 'classic', state: classicState(1) },
  ...MAP_IDS.flatMap((mapId) => {
    const world = buildWorld(mapId, 1);
    return scenariosFor(mapId).map((sc) => ({
      id: `${mapId}/${sc.id}`,
      state: toWarehouseState(world, sc, 1),
    }));
  }),
];

describe('catalog on every map x scenario', () => {
  for (const { id, state } of CASES) {
    const cat = catalog(state);
    const prompt = buildSystemPrompt(cat);

    it(`${id}: the system prompt passes the proxy guard, line by line`, () => {
      expect(isLeashSystemPrompt(prompt)).toBe(true);
      for (const line of prompt.split('\n'))
        expect(line.length).toBeLessThanOrEqual(MAX_LINE_CHARS);
    });

    it(`${id}: lists every robot, aisle, zone and place, with summaries free of coordinates`, () => {
      expect(cat.entities['robot']?.map((e) => e.name)).toEqual(state.robots.map((r) => r.id));
      expect(cat.entities['aisle']?.map((e) => e.name)).toEqual(state.aisles.map((a) => a.name));
      expect(cat.entities['zone']?.map((e) => e.name)).toEqual(state.zones.map((z) => z.name));
      expect(cat.entities['place']?.map((e) => e.name)).toEqual(state.places.map((p) => p.name));
      for (const list of Object.values(cat.entities)) {
        for (const e of list)
          expect(e.summary, e.name).not.toMatch(/\(\s*\d+\s*,\s*\d+\s*\)|\bx\s*=|\by\s*=/);
      }
    });
  }

  it('fulfilment summaries carry facts: battery, pallets and a nearby landmark', () => {
    const state = toWarehouseState(buildWorld('fulfilment', 1), scenariosFor('fulfilment')[0]!, 1);
    const cat = catalog(state);
    const robot3 = cat.entities['robot']?.find((e) => e.name === 'robot-3')?.summary;
    expect(robot3).toBe('warehouse robot, battery 76%, near the packer stand at workstation 1');
    const aisleH = cat.entities['aisle']?.find((e) => e.name === 'aisle-h')?.summary;
    expect(aisleH).toMatch(
      /^shelf aisle holding 2 pallets, a \d+-cell drive from the packing station, next to the racking walkway$/,
    );
    for (const e of cat.entities['aisle'] ?? []) {
      expect(e.summary).toMatch(/, a \d+-cell drive from the packing station/);
    }
  });
});

describe('describeCell on fulfilment', () => {
  const state = toWarehouseState(buildWorld('fulfilment', 1), scenariosFor('fulfilment')[0]!, 1);
  const place = (name: string) => state.places.find((p) => p.name === name)!.cells[0]!;

  it('names dock edges, aisle ends and staging lanes', () => {
    expect(describeCell(state, place('dock-door-3'))).toMatch(/^the dock edge at dock door 3 \(/);
    expect(describeCell(state, state.aisles.find((a) => a.name === 'aisle-c')!.end)).toMatch(
      /^the end of aisle C \(/,
    );
    expect(describeCell(state, place('staging-lane-6'))).toMatch(/^staging lane 6 \(/);
    expect(describeCell(state, place('marshalling-area'))).toMatch(/^the marshalling area \(/);
    expect(describeCell(state, state.packingStation)).toBe('the packing station');
  });
});
