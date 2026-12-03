import * as THREE from 'three';
import type { Marking } from '../../../world';
import { yawOfFacing } from '../coords';
import { addTo, Batch } from '../instances';
import { addOutline, addRectQuad, addStrip, type PartContext } from './common';

const PAINT = { yellow: '#e2b425', white: '#e6e6e0', red: '#d33a2c' } as const;
/** Walkways are painted in the human-zone blue, darker so the floor still reads as floor. */
const WALKWAY = '#2f5f9e';

// Heights above the slab, lowest first, so overlapping paint never fights.
const Y_FILL = 0.004;
const Y_HATCH = 0.006;
const Y_LINE = 0.008;

/** An arrow shape pointing +X, 1.6 m long, lying flat. */
function arrowGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.8, -0.12);
  s.lineTo(0.2, -0.12);
  s.lineTo(0.2, -0.34);
  s.lineTo(0.8, 0);
  s.lineTo(0.2, 0.34);
  s.lineTo(0.2, 0.12);
  s.lineTo(-0.8, 0.12);
  s.closePath();
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
}

/**
 * Floor paint: lane lines (solid and dashed), stop lines at aisle mouths, blue pedestrian
 * walkways with yellow edges, zebra crossings, red and yellow hatching, direction arrows and the
 * packing drop square. Three meshes: solid paint, red hatch, yellow hatch, plus arrows.
 */
export function buildMarkings(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'markings';
  const fill = new Batch();
  const lines = new Batch();
  const hatchRed = new Batch();
  const hatchYellow = new Batch();
  const arrows = new Batch();

  const mark = (m: Marking) => {
    switch (m.kind) {
      case 'line': {
        const colour = PAINT[m.color];
        if (!m.dashed) {
          addStrip(lines, m.from[0], m.from[1], m.to[0], m.to[1], m.width, Y_LINE, colour);
          return;
        }
        const len = Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1]);
        const ux = (m.to[0] - m.from[0]) / len;
        const uz = (m.to[1] - m.from[1]) / len;
        for (let a = 0; a < len; a += 1.6) {
          const b = Math.min(len, a + 1.0);
          addStrip(
            lines,
            m.from[0] + ux * a,
            m.from[1] + uz * a,
            m.from[0] + ux * b,
            m.from[1] + uz * b,
            m.width,
            Y_LINE,
            colour,
          );
        }
        return;
      }
      case 'stop':
        addStrip(lines, m.from[0], m.from[1], m.to[0], m.to[1], 0.3, Y_LINE, PAINT.white);
        return;
      case 'hatch': {
        addRectQuad(m.color === 'red' ? hatchRed : hatchYellow, m.rect, Y_HATCH);
        addOutline(lines, m.rect, 0.1, Y_LINE, PAINT[m.color]);
        return;
      }
      case 'walkway':
        addRectQuad(fill, m.rect, Y_FILL, WALKWAY);
        addOutline(lines, m.rect, 0.1, Y_LINE, PAINT.yellow);
        return;
      case 'crossing': {
        const r = m.rect;
        addRectQuad(fill, r, Y_FILL, WALKWAY);
        // stripes across the walking direction, 0.4 m wide every 0.8 m
        const walkZ = m.facing === 'N' || m.facing === 'S';
        const len = walkZ ? r.z1 - r.z0 : r.x1 - r.x0;
        const n = Math.max(1, Math.floor((len - 0.2) / 0.8));
        const pad = (len - (n * 0.8 - 0.4)) / 2;
        for (let i = 0; i < n; i++) {
          const a = pad + i * 0.8;
          if (walkZ) {
            lines.add(
              (r.x0 + r.x1) / 2,
              Y_LINE,
              r.z0 + a + 0.2,
              r.x1 - r.x0 - 0.2,
              1,
              0.4,
              0,
              PAINT.white,
            );
          } else {
            lines.add(
              r.x0 + a + 0.2,
              Y_LINE,
              (r.z0 + r.z1) / 2,
              0.4,
              1,
              r.z1 - r.z0 - 0.2,
              0,
              PAINT.white,
            );
          }
        }
        return;
      }
      case 'arrow':
        arrows.add(m.x, Y_LINE, m.z, 1, 1, 1, yawOfFacing(m.facing), PAINT.white);
        return;
    }
  };
  for (const m of world.markings) mark(m);

  // the packing drop point: a yellow square with a cross
  const p = world.packingCell;
  addOutline(
    lines,
    { x0: p.x + 0.05, z0: p.y + 0.05, x1: p.x + 0.95, z1: p.y + 0.95 },
    0.08,
    Y_LINE,
    PAINT.yellow,
  );
  addStrip(lines, p.x + 0.2, p.y + 0.2, p.x + 0.8, p.y + 0.8, 0.06, Y_LINE, PAINT.yellow);
  addStrip(lines, p.x + 0.2, p.y + 0.8, p.x + 0.8, p.y + 0.2, 0.06, Y_LINE, PAINT.yellow);

  const arrow = arrowGeometry();
  ctx.owned.push(arrow);
  addTo(
    g,
    fill.build('walkway-paint', geo.quad, mats.floorPaint, { receiveShadow: true }),
    hatchRed.build('hatch-red', geo.quad, mats.hatchRed, { receiveShadow: true, renderOrder: 1 }),
    hatchYellow.build('hatch-yellow', geo.quad, mats.hatchYellow, {
      receiveShadow: true,
      renderOrder: 1,
    }),
    lines.build('floor-lines', geo.quad, mats.linePaint, { receiveShadow: true }),
    arrows.build('floor-arrows', arrow, mats.linePaint, { receiveShadow: true }),
  );
  return g;
}
