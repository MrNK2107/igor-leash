// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { applyEvents, buildWorld, scenarioById } from '../../world';
import { DEFAULT_LAYERS } from '../layers';
import { hideOverBodies } from './labelLayout';
import { applyLayers, buildStaticScene } from './staticScene';

describe('LAYERS hide scene parts', () => {
  it('turning Racking off hides the racking group and nothing else', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null);
    const scenario = scenarioById('fulfilment', 'night-pick');
    if (scenario === undefined) throw new Error('no scenario');
    const statics = buildStaticScene(applyEvents(buildWorld('fulfilment', 1), scenario));
    applyLayers(statics, DEFAULT_LAYERS);
    expect(statics.layers.racking?.visible).toBe(true);
    expect(statics.layers.nav?.visible).toBe(false);
    applyLayers(statics, { ...DEFAULT_LAYERS, racking: false, people: false });
    expect(statics.layers.racking?.visible).toBe(false);
    expect(statics.layers.people?.visible).toBe(false);
    expect(statics.layers.markings?.visible).toBe(true);
    expect(statics.root.getObjectByName('site')?.visible).toBe(true);
    statics.dispose();
  });
});

describe('robots win label collisions', () => {
  it('hides a static label drawn over a robot body, keeps one beside it', () => {
    // two static labels (x, y, w, h) and one robot body at (100, 100), 30 px wide
    const boxes = new Float32Array([100, 104, 60, 18, 300, 100, 60, 18]);
    const shown = new Uint8Array([1, 1]);
    hideOverBodies(boxes, shown, 2, new Float32Array([100, 100, 30, 30]), 1);
    expect([...shown]).toEqual([0, 1]);
  });
});
