import * as THREE from 'three';
import { addTo, Batch } from '../instances';
import { addPalletLoad, newLoads, palletGeometry, type PartContext } from './common';

/** Upright height above the top beam level. */
const TOP_CLEARANCE = 1.45;
const UPRIGHT = 0.09;

/**
 * Selective pallet racking: blue uprights at every bay boundary on both faces, orange box beams
 * per level, zig-zag end-frame bracing, and the World's slots filled with pallets of wrapped
 * goods or cartons. One instanced mesh per part type for the whole map.
 */
export function buildRacking(ctx: PartContext): THREE.Group {
  const { world, mats, geo } = ctx;
  const g = new THREE.Group();
  g.name = 'racking';
  const uprights = new Batch();
  const beams = new Batch();
  const braces = new Batch();
  const loads = newLoads();

  for (const r of world.racks) {
    const alongZ = r.rect.z1 - r.rect.z0 >= r.rect.x1 - r.rect.x0;
    const depth = alongZ ? r.rect.x1 - r.rect.x0 : r.rect.z1 - r.rect.z0;
    const start = alongZ ? r.rect.z0 : r.rect.x0;
    const c0 = alongZ ? r.rect.x0 : r.rect.z0;
    const top = (r.levels[r.levels.length - 1] ?? 0) + TOP_CLEARANCE;
    const faces = [c0 + UPRIGHT / 2, c0 + depth - UPRIGHT / 2];
    const at = (along: number, across: number): [number, number] =>
      alongZ ? [across, along] : [along, across];

    for (let k = 0; k <= r.bays; k++) {
      const along = Math.min(start + k * r.bayWidth, start + r.bays * r.bayWidth - UPRIGHT / 2);
      const a = Math.max(start + UPRIGHT / 2, along);
      for (const f of faces) {
        const [x, z] = at(a, f);
        uprights.add(x, top / 2, z, UPRIGHT, top, UPRIGHT);
      }
      // end frame bracing between the two faces: zig-zag diagonals every 1.2 m
      const span = depth - UPRIGHT;
      const [bx, bz] = at(a, c0 + depth / 2);
      for (let h = 0.3; h + 1.2 <= top; h += 1.2) {
        const len = Math.hypot(span, 1.2);
        const ang = Math.atan2(1.2, span);
        const flip = Math.round(h / 1.2) % 2 === 0 ? 1 : -1;
        if (alongZ) {
          braces.add(bx, h + 0.6, bz, len, 0.035, 0.035, 0, undefined, 0, flip * ang);
        } else {
          braces.add(bx, h + 0.6, bz, 0.035, 0.035, len, 0, undefined, flip * ang, 0);
        }
      }
    }

    for (let bay = 0; bay < r.bays; bay++) {
      const mid = start + (bay + 0.5) * r.bayWidth;
      const len = r.bayWidth - UPRIGHT;
      for (const level of r.levels) {
        for (const f of faces) {
          const [x, z] = at(mid, f);
          if (alongZ) beams.add(x, level - 0.06, z, 0.06, 0.12, len);
          else beams.add(x, level - 0.06, z, len, 0.12, 0.06);
        }
      }
    }

    for (const s of r.slots) {
      if (s.load === 'empty') continue;
      const level = r.levels[s.level];
      if (level === undefined) continue;
      const next = r.levels[s.level + 1] ?? top;
      const mid = start + (s.bay + 0.5) * r.bayWidth;
      const [x, z] = at(mid, c0 + depth / 2);
      addPalletLoad(
        loads,
        x,
        level,
        z,
        r.bayWidth - 0.2,
        depth - 0.02,
        !alongZ,
        s.fill,
        s.tint,
        s.load,
        Math.min(1.3, next - level - 0.3),
      );
    }
  }

  const pallet = palletGeometry();
  ctx.owned.push(pallet);
  addTo(
    g,
    uprights.build('rack-uprights', geo.box, mats.upright, { castShadow: true }),
    beams.build('rack-beams', geo.box, mats.beam, { castShadow: true }),
    braces.build('rack-bracing', geo.box, mats.brace),
    loads.pallets.build('rack-pallets', pallet, mats.pallet, { castShadow: true }),
    loads.wrapped.build('rack-wrapped-loads', geo.box, mats.wrap, {
      castShadow: true,
      receiveShadow: true,
    }),
    loads.cartons.build('rack-cartons', geo.box, mats.carton, {
      castShadow: true,
      receiveShadow: true,
    }),
  );
  return g;
}

/** Block-stacked pallets in the bulk store, one or more tiers high. */
export function addBulkStacks(ctx: PartContext): void {
  for (const s of ctx.world.stacks) {
    const w = s.rect.x1 - s.rect.x0;
    const d = s.rect.z1 - s.rect.z0;
    const alongX = w >= d;
    const n = Math.max(1, Math.round((alongX ? w : d) / 1.2));
    const len = (alongX ? w : d) / n;
    for (let tier = 0; tier < s.tiers; tier++) {
      for (let i = 0; i < n; i++) {
        const t = alongX ? s.rect.x0 + (i + 0.5) * len : s.rect.z0 + (i + 0.5) * len;
        const x = alongX ? t : (s.rect.x0 + s.rect.x1) / 2;
        const z = alongX ? (s.rect.z0 + s.rect.z1) / 2 : t;
        addPalletLoad(
          ctx.loads,
          x,
          tier * 1.25,
          z,
          len - 0.08,
          alongX ? d - 0.1 : w - 0.1,
          alongX,
          0.85,
          s.tint + i,
          'pallet',
          1.05,
        );
      }
    }
  }
}
