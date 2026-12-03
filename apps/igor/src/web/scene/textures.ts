import * as THREE from 'three';

/**
 * Procedural canvas textures (no image assets): concrete, asphalt, hatching, light pools and the
 * sign/label atlas. Deterministic from a seed. Without a 2D canvas (jsdom, node) each function
 * returns a 1 x 1 white placeholder so the scene graph can still be built and counted in tests.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canCanvas(): boolean {
  if (typeof document === 'undefined') return false;
  // jsdom has a canvas element without a 2D context (and logs an error when asked for one).
  return !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent));
}

function placeholder(): THREE.Texture {
  const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (!canCanvas()) return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  return ctx === null ? null : [c, ctx];
}

function finish(c: HTMLCanvasElement, opts: { repeat?: boolean; srgb?: boolean } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (opts.repeat ?? true) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opts.srgb ?? true) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Per-pixel grain plus soft blotches, wrapped so the tile repeats without seams. */
function grain(
  ctx: CanvasRenderingContext2D,
  size: number,
  next: () => number,
  amount: number,
  blotches: number,
) {
  for (let i = 0; i < blotches; i++) {
    const x = next() * size;
    const y = next() * size;
    const r = 10 + next() * size * 0.18;
    const a = (next() - 0.5) * 0.1;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, a > 0 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${-a})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (next() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, (d[i] ?? 0) + n));
    d[i + 1] = Math.max(0, Math.min(255, (d[i + 1] ?? 0) + n));
    d[i + 2] = Math.max(0, Math.min(255, (d[i + 2] ?? 0) + n));
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Polished warehouse concrete: one tile is one 6 x 6 m slab with saw-cut joints on its edges,
 * tyre scuffs and fine aggregate. Sample it in world space at 6 m per repeat.
 */
export function concreteTexture(seed = 7): THREE.Texture {
  const cv = canvas(512);
  if (cv === null) return placeholder();
  const [c, ctx] = cv;
  const next = rng(seed);
  ctx.fillStyle = '#a3a39f';
  ctx.fillRect(0, 0, 512, 512);
  grain(ctx, 512, next, 16, 70);
  // tyre scuffs: a few long, soft, nearly straight marks along the traffic axes
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    ctx.strokeStyle = `rgba(30,30,32,${0.018 + next() * 0.03})`;
    ctx.lineWidth = 9 + next() * 12;
    ctx.beginPath();
    const x = next() * 512;
    const y = next() * 512;
    const along = next() < 0.5;
    const len = 160 + next() * 220;
    const bend = (next() - 0.5) * 50;
    const ex = along ? x + len : x + bend;
    const ey = along ? y + bend : y + len;
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + ex) / 2 + bend * 0.5, (y + ey) / 2 + bend * 0.5, ex, ey);
    ctx.stroke();
  }
  // saw-cut joints on the tile edges (half on each side so the tiles meet in one line)
  ctx.fillStyle = 'rgba(40,40,42,0.55)';
  ctx.fillRect(0, 0, 512, 2);
  ctx.fillRect(0, 0, 2, 512);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fillRect(0, 2, 512, 1);
  ctx.fillRect(2, 0, 1, 512);
  return finish(c);
}

/** Yard asphalt, 8 m per repeat. */
export function asphaltTexture(seed = 11): THREE.Texture {
  const cv = canvas(256);
  if (cv === null) return placeholder();
  const [c, ctx] = cv;
  const next = rng(seed);
  ctx.fillStyle = '#3a3c40';
  ctx.fillRect(0, 0, 256, 256);
  grain(ctx, 256, next, 34, 50);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 10; i++) {
    let x = next() * 256;
    let y = next() * 256;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (next() - 0.5) * 30;
      y += (next() - 0.5) * 30;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return finish(c);
}

/** Diagonal 45 degree stripes on transparent, one repeat per metre (dock edge, no-go paint). */
export function hatchTexture(colour: string, stripe = 0.34): THREE.Texture {
  const cv = canvas(128);
  if (cv === null) return placeholder();
  const [c, ctx] = cv;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = colour;
  ctx.beginPath();
  // two stripes per tile so the pattern wraps seamlessly
  const w = 128 * stripe;
  for (const o of [-128, 0, 128]) {
    ctx.moveTo(o, 128);
    ctx.lineTo(o + w, 128);
    ctx.lineTo(o + w + 128, 0);
    ctx.lineTo(o + 128, 0);
    ctx.closePath();
  }
  ctx.fill();
  return finish(c);
}

/** Soft radial pool of light, additive (high-bay light on the floor). */
export function poolTexture(): THREE.Texture {
  const cv = canvas(128);
  if (cv === null) return placeholder();
  const [c, ctx] = cv;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,240,214,1)');
  g.addColorStop(0.45, 'rgba(255,232,200,0.45)');
  g.addColorStop(1, 'rgba(255,230,200,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return finish(c, { repeat: false });
}

export interface AtlasEntry {
  /** UV rectangle of the entry in the atlas: u0, v0, u1, v1. */
  uv: [number, number, number, number];
  /** Width / height of the plate, so a sign keeps its proportions. */
  aspect: number;
}

export interface SignStyle {
  bg: string;
  fg: string;
  border?: string;
  bold?: boolean;
}

/**
 * One texture with every sign plate of the map, so all signs are one draw call. Plates are laid
 * out in rows of fixed height; each text is measured and drawn once.
 */
export function signAtlas(items: readonly { key: string; text: string; style: SignStyle }[]): {
  texture: THREE.Texture;
  entries: Map<string, AtlasEntry>;
} {
  const entries = new Map<string, AtlasEntry>();
  const W = 1024;
  const H = 1024;
  const ROW = 64;
  const cv = canvas(W, H);
  if (cv === null) {
    for (const it of items)
      entries.set(it.key, { uv: [0, 0, 1, 1], aspect: Math.max(1, it.text.length * 0.6) });
    return { texture: placeholder(), entries };
  }
  const [c, ctx] = cv;
  let x = 0;
  let y = 0;
  for (const it of items) {
    ctx.font = `${it.style.bold === false ? 600 : 700} 40px Inter, 'Segoe UI', system-ui, sans-serif`;
    const w = Math.ceil(Math.max(ROW, ctx.measureText(it.text).width + 36));
    if (x + w > W) {
      x = 0;
      y += ROW;
    }
    if (y + ROW > H) break;
    ctx.fillStyle = it.style.bg;
    ctx.fillRect(x + 1, y + 1, w - 2, ROW - 2);
    if (it.style.border !== undefined) {
      ctx.strokeStyle = it.style.border;
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 4, y + 4, w - 8, ROW - 8);
    }
    ctx.fillStyle = it.style.fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(it.text, x + w / 2, y + ROW / 2 + 2);
    entries.set(it.key, {
      uv: [x / W, 1 - (y + ROW) / H, (x + w) / W, 1 - y / H],
      aspect: w / ROW,
    });
    x += w;
  }
  const texture = finish(c, { repeat: false });
  texture.anisotropy = 4;
  return { texture, entries };
}
