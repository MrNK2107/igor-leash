import { describe, expect, it } from 'vitest';
import { applyEvents, buildWorld, scenarioById } from '../../world';
import {
  declutter,
  hideOverRects,
  labelSize,
  MAX_LABELS,
  priorityOrder,
  worldLabels,
} from './labelLayout';

const scenario = scenarioById('fulfilment', 'night-pick');
if (scenario === undefined) throw new Error('no scenario');
const world = applyEvents(buildWorld('fulfilment', 1), scenario);

describe('scene labels', () => {
  const labels = worldLabels(world);

  it('names aisles and docks in full, never truncated', () => {
    const texts = labels.map((l) => l.text);
    for (const a of world.aisles) expect(texts).toContain(a.name);
    for (const d of world.docks) expect(texts).toContain(d.name);
    expect(texts.some((t) => t.includes('‹') || t.endsWith('…'))).toBe(false);
  });

  it('stays under the label cap and has no no-go zone labels (the floor hatching shows those)', () => {
    expect(labels.length).toBeLessThanOrEqual(MAX_LABELS);
    expect(labels.some((l) => l.text.startsWith('Dock edge'))).toBe(false);
    expect(new Set(labels.map((l) => l.id)).size).toBe(labels.length);
  });

  it('hides the lower-priority label when two collide, keeps both when apart', () => {
    const specs = [{ priority: 10 }, { priority: 90 }, { priority: 40 }];
    const order = priorityOrder(specs);
    expect(Array.from(order)).toEqual([1, 2, 0]);
    const s = labelSize('Aisle A');
    // 0 and 1 overlap; 2 is far away
    const boxes = new Float32Array([100, 100, s.w, s.h, 104, 102, s.w, s.h, 400, 300, s.w, s.h]);
    const shown = new Uint8Array(3);
    declutter(boxes, new Uint8Array([1, 1, 1]), order, shown);
    expect(Array.from(shown)).toEqual([0, 1, 1]);
    // off screen labels are never shown and never block others
    declutter(boxes, new Uint8Array([1, 0, 1]), order, shown);
    expect(Array.from(shown)).toEqual([1, 0, 1]);
    // pinned labels (robots) are always shown; an overlapping one slides to the right
    const pinnedBoxes = new Float32Array([100, 100, 40, 18, 104, 102, 40, 18]);
    declutter(pinnedBoxes, new Uint8Array([1, 1]), Int32Array.from([0, 1]), shown, 2);
    expect(shown[0]).toBe(1);
    expect(shown[1]).toBe(1);
    expect(pinnedBoxes[4]).toBeGreaterThanOrEqual(140);
  });
});

describe('labels keep clear of the stage controls', () => {
  it('hides a static label under the 3D/2D toggle, keeps one beside it and never touches the tail', () => {
    // toggle at x 1100..1210, y 12..46; labels are centred (x, y) with w, h
    const rects = new Float32Array([1100, 12, 110, 34]);
    const boxes = new Float32Array([1150, 40, 90, 18, 700, 40, 90, 18, 1150, 40, 90, 18]);
    const shown = new Uint8Array([1, 1, 1]);
    hideOverRects(boxes, shown, 2, rects, 1);
    expect([...shown]).toEqual([0, 1, 1]);
  });

  it('a label just outside the margin stays', () => {
    const rects = new Float32Array([100, 100, 50, 30]);
    // box right edge 95 + margin 4 = 99 < 100
    const boxes = new Float32Array([50, 115, 90, 18]);
    const shown = new Uint8Array([1]);
    hideOverRects(boxes, shown, 1, rects, 1);
    expect([...shown]).toEqual([1]);
  });
});
