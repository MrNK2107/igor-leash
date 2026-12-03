import { describe, expect, it } from 'vitest';
import { debugText, DRAW_CALL_BUDGET } from './DebugStats';

const info = {
  calls: 120,
  triangles: 250000,
  geometries: 90,
  textures: 12,
  programs: 9,
  meshes: 110,
};

describe('?debug=1 overlay text', () => {
  it('names the draw calls against the budget in words', () => {
    expect(debugText(info)).toContain(`draw calls  120 / ${DRAW_CALL_BUDGET}  within budget`);
    expect(debugText({ ...info, calls: DRAW_CALL_BUDGET })).toContain('within budget');
    expect(debugText({ ...info, calls: DRAW_CALL_BUDGET + 1 })).toContain('OVER BUDGET');
  });

  it('lists triangles, meshes, geometries, textures and programs', () => {
    const text = debugText(info);
    expect(text).toContain('triangles   250,000');
    expect(text).toContain('meshes      110');
    expect(text).toContain('geometries  90   textures 12   programs 9');
  });
});
