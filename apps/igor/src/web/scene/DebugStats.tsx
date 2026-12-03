import { useFrame } from '@react-three/fiber';
import { useRef, type RefObject } from 'react';

/** Draw calls the scene should stay under (igor-world design 5: "at most 200 draw calls"). */
export const DRAW_CALL_BUDGET = 200;

/** One line per figure of `renderer.info` plus the budget verdict, in words. */
export function debugText(info: {
  calls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  meshes: number;
}): string {
  const verdict = info.calls <= DRAW_CALL_BUDGET ? 'within budget' : 'OVER BUDGET';
  return [
    `draw calls  ${info.calls} / ${DRAW_CALL_BUDGET}  ${verdict}`,
    `triangles   ${info.triangles.toLocaleString('en-US')}`,
    `meshes      ${info.meshes}`,
    `geometries  ${info.geometries}   textures ${info.textures}   programs ${info.programs}`,
  ].join('\n');
}

/**
 * `?debug=1`: writes `renderer.info` into a DOM overlay twice a second. Mounted only when
 * asked for, so the normal console pays nothing. `info.render` describes the previous frame
 * (it resets on each render call), which is what a steady scene needs.
 */
export function DebugStats(props: { target: RefObject<HTMLPreElement | null> }) {
  const last = useRef(-1);
  useFrame(({ gl, scene, clock }) => {
    // twice a second at most, and never before the first frame has been drawn
    if (gl.info.render.frame < 1 || clock.elapsedTime - last.current < 0.5) return;
    last.current = clock.elapsedTime;
    const el = props.target.current;
    if (el === null) return;
    let meshes = 0;
    scene.traverseVisible((o) => {
      if ('isMesh' in o || 'isLine' in o || 'isPoints' in o) meshes++;
    });
    el.textContent = debugText({
      calls: gl.info.render.calls,
      triangles: gl.info.render.triangles,
      geometries: gl.info.memory.geometries,
      textures: gl.info.memory.textures,
      programs: gl.info.programs?.length ?? 0,
      meshes,
    });
  });
  return null;
}
