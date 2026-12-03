/*
 * FNV-1a hashes over UTF-8 bytes, without BigInt: the 64-bit state is kept as four 16-bit limbs.
 * The world hash covers only what the verifier and Gazebo depend on (requirement 3.2): two seeds
 * of one map hash the same, because seeds change decoration only.
 */

import { canonicalJson, type CanonicalValue } from './canonical';
import type { World } from './types';

function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return bytes;
}

/** FNV-1a 32-bit. */
export function fnv1a32(text: string): number {
  let h = 0x811c9dc5;
  for (const b of utf8(text)) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** FNV-1a 64-bit as 16 lowercase hex characters. */
export function fnv1a64(text: string): string {
  // Offset basis 0xcbf29ce484222325, least significant limb first.
  let h0 = 0x2325;
  let h1 = 0x8422;
  let h2 = 0x9ce4;
  let h3 = 0xcbf2;
  for (const b of utf8(text)) {
    h0 ^= b;
    // Multiply by the prime 2^40 + 0x1b3: 0x1b3 on every limb, plus limbs shifted up by 40 bits
    // (two limbs and 8 bits).
    const t0 = h0 * 0x1b3;
    let t1 = h1 * 0x1b3;
    let t2 = h2 * 0x1b3 + (h0 << 8);
    let t3 = h3 * 0x1b3 + (h1 << 8);
    t1 += t0 >>> 16;
    t2 += t1 >>> 16;
    t3 += t2 >>> 16;
    h0 = t0 & 0xffff;
    h1 = t1 & 0xffff;
    h2 = t2 & 0xffff;
    h3 = t3 & 0xffff;
  }
  return [h3, h2, h1, h0].map((x) => x.toString(16).padStart(4, '0')).join('');
}

const mm = (m: number): number => Math.round(m * 1000);

/** The hashed part of a World (requirement 3.2). */
export function hashPayload(w: World): CanonicalValue {
  const solids = [
    ...w.walls,
    ...w.racks,
    ...w.stacks,
    ...w.conveyors,
    ...w.workstations,
    ...w.rooms,
  ];
  return {
    v: 1,
    map: w.mapId,
    w: w.nav.width,
    h: w.nav.height,
    blocked: w.nav.blocked,
    zones: w.zones.map((z) => [z.id, z.kind, z.cells.map((c) => [c.x, c.y])]),
    chargers: w.chargers.map((c) => [c.id, c.cell.x, c.cell.y]),
    aisles: w.aisles.map((a) => [a.id, a.pickCell.x, a.pickCell.y]),
    packing: [w.packingCell.x, w.packingCell.y],
    places: w.places.map((p) => [p.id, p.cells.map((c) => [c.x, c.y])]),
    solids: solids.map((e) => [e.id, mm(e.rect.x0), mm(e.rect.z0), mm(e.rect.x1), mm(e.rect.z1)]),
    columns: w.columns.map((c) => [c.id, mm(c.x), mm(c.z), mm(c.size)]),
  };
}

export function worldHash(w: World): string {
  return fnv1a64(canonicalJson(hashPayload(w)));
}
