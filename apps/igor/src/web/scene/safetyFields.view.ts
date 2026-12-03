import * as THREE from 'three';
import { BANDS, LIDAR, type Band, type Poly } from '../../world/safetyFields';
import { beamAngle, type LidarSpec } from './browserLidar';
import { FIELD } from './fleet';

/**
 * Safety-field view (display only): the band for a robot's speed, its protective and warning
 * polygons placed on the floor, and whether a lidar hit falls inside them. Every number comes
 * from the shared field file `world/safetyFields.ts`, the same one the ROS exporter turns into
 * the collision monitor's YAML.
 */

const FORWARD = BANDS.filter((b) => b.vMin >= 0);
const REVERSE = BANDS.find((b) => b.vMax <= 0 && b.vMin < 0);

/** The band whose speed range holds `v` (m/s); faster than every band uses the fastest one. */
export function bandFor(v: number): Band {
  if (v < 0 && REVERSE !== undefined) return REVERSE;
  for (const b of FORWARD) if (v >= b.vMin && v <= b.vMax) return b;
  const last = FORWARD[FORWARD.length - 1];
  if (last === undefined) throw new Error('safetyFields: no forward band');
  return last;
}

/** Point-in-polygon (crossing number), polygon in the robot's base_link frame. */
export function insidePoly(p: Poly, x: number, y: number): boolean {
  let inside = false;
  const pts = p.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a === undefined || b === undefined) continue;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
  }
  return inside;
}

/**
 * "stopped" when any lidar return lies inside the protective field, "slowing" when one lies in
 * the warning field, otherwise clear. Returns a `FIELD` code.
 */
export function fieldState(ranges: Float32Array, band: Band, spec: LidarSpec = LIDAR): number {
  const mx = spec.mount[0] ?? 0;
  const my = spec.mount[1] ?? 0;
  let state: number = FIELD.clear;
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i] ?? spec.rangeMax;
    if (r >= spec.rangeMax || r < spec.rangeMin) continue;
    const a = beamAngle(i, spec);
    const x = mx + r * Math.cos(a);
    const y = my + r * Math.sin(a);
    if (insidePoly(band.protective, x, y)) return FIELD.stopped;
    if (insidePoly(band.warning, x, y)) state = FIELD.slowing;
  }
  return state;
}

export const FIELD_WORD: readonly string[] = ['', 'slowing', 'stopped'];

/** Longest forward reach of a polygon in base_link (for tests and labels). */
export function reach(p: Poly): number {
  return p.points.reduce((m, q) => Math.max(m, q[0]), -Infinity);
}

/** Write one base_link point, placed at a robot pose, into a position buffer at offset o. */
function put(
  out: Float32Array,
  o: number,
  ox: number,
  oz: number,
  fx: number,
  fz: number,
  lx: number,
  lz: number,
  pt: readonly [number, number] | undefined,
  y: number,
): void {
  const px = pt?.[0] ?? 0;
  const py = pt?.[1] ?? 0;
  out[o] = ox + fx * px + lx * py;
  out[o + 1] = y;
  out[o + 2] = oz + fz * px + lz * py;
}

const MAX_POINTS = Math.max(
  ...BANDS.flatMap((b) => [b.protective.points.length, b.warning.points.length]),
);

/** Poses the overlay reads: the shared Fleet satisfies this. */
export interface FieldPoses {
  n: number;
  x: ArrayLike<number>;
  z: ArrayLike<number>;
  yaw: ArrayLike<number>;
  speed: ArrayLike<number>;
}

/**
 * The field polygons of every robot as two translucent floor meshes (warning amber, protective
 * red) and one outline, rewritten in place each frame (buffers allocated once).
 */
export class FieldOverlay {
  readonly group = new THREE.Group();
  private readonly fills: { mesh: THREE.Mesh; pos: Float32Array }[] = [];
  private readonly outline: THREE.LineSegments;
  private readonly outlinePos: Float32Array;
  private readonly outlineCol: Float32Array;
  private readonly counts = new Int32Array(2);

  constructor(robots: number) {
    this.group.name = 'safety-fields';
    const colours = ['#ffb454', '#ff4d4d'];
    const opacity = [0.16, 0.3];
    for (let k = 0; k < 2; k++) {
      const pos = new Float32Array(robots * (MAX_POINTS - 2) * 9);
      const g = new THREE.BufferGeometry();
      g.setAttribute(
        'position',
        new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage),
      );
      const mesh = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({
          color: colours[k],
          transparent: true,
          opacity: opacity[k],
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -8 - k,
          polygonOffsetUnits: -8 - k,
        }),
      );
      mesh.name = k === 0 ? 'warning-fields' : 'protective-fields';
      mesh.frustumCulled = false;
      mesh.renderOrder = 7 + k;
      this.fills.push({ mesh, pos });
      this.group.add(mesh);
    }
    this.outlinePos = new Float32Array(robots * 2 * MAX_POINTS * 6);
    this.outlineCol = new Float32Array(robots * 2 * MAX_POINTS * 6);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute(
      'position',
      new THREE.BufferAttribute(this.outlinePos, 3).setUsage(THREE.DynamicDrawUsage),
    );
    lg.setAttribute(
      'color',
      new THREE.BufferAttribute(this.outlineCol, 3).setUsage(THREE.DynamicDrawUsage),
    );
    this.outline = new THREE.LineSegments(
      lg,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.outline.name = 'field-outlines';
    this.outline.frustumCulled = false;
    this.outline.renderOrder = 9;
    this.group.add(this.outline);
  }

  /** Draw the fields for the robots' current speeds; `visible` is the "Safety fields" layer. */
  update(p: FieldPoses, visible: boolean, highlight?: ArrayLike<number>): void {
    this.group.visible = visible;
    if (!visible) return;
    this.counts[0] = 0;
    this.counts[1] = 0;
    let lines = 0;
    for (let i = 0; i < p.n; i++) {
      const band = bandFor(p.speed[i] ?? 0);
      const yaw = p.yaw[i] ?? 0;
      const fx = Math.cos(yaw);
      const fz = -Math.sin(yaw);
      const lx = -Math.sin(yaw);
      const lz = -Math.cos(yaw);
      const ox = p.x[i] ?? 0;
      const oz = p.z[i] ?? 0;
      const state = highlight?.[i] ?? FIELD.clear;
      for (let k = 0; k < 2; k++) {
        const poly = k === 0 ? band.warning : band.protective;
        const fill = this.fills[k];
        if (fill === undefined) continue;
        const pts = poly.points;
        const y = 0.016 + k * 0.002;
        for (let j = 1; j + 1 < pts.length; j++) {
          const o = (this.counts[k] ?? 0) * 9;
          put(fill.pos, o, ox, oz, fx, fz, lx, lz, pts[0], y);
          put(fill.pos, o + 3, ox, oz, fx, fz, lx, lz, pts[j], y);
          put(fill.pos, o + 6, ox, oz, fx, fz, lx, lz, pts[j + 1], y);
          this.counts[k] = (this.counts[k] ?? 0) + 1;
        }
        // outline: amber warning, red protective; brighter when the lidar sees something in it
        const hot = (k === 1 && state === FIELD.stopped) || (k === 0 && state !== FIELD.clear);
        const r = 1;
        const gC = k === 0 ? (hot ? 0.8 : 0.6) : hot ? 0.45 : 0.3;
        const bC = k === 0 ? (hot ? 0.45 : 0.25) : hot ? 0.45 : 0.3;
        for (let j = 0; j < pts.length; j++) {
          const n = (j + 1) % pts.length;
          const o = lines * 6;
          put(this.outlinePos, o, ox, oz, fx, fz, lx, lz, pts[j], y + 0.001);
          put(this.outlinePos, o + 3, ox, oz, fx, fz, lx, lz, pts[n], y + 0.001);
          for (let c = 0; c < 2; c++) {
            this.outlineCol[o + c * 3] = r;
            this.outlineCol[o + c * 3 + 1] = gC;
            this.outlineCol[o + c * 3 + 2] = bC;
          }
          lines++;
        }
      }
    }
    for (let k = 0; k < 2; k++) {
      const f = this.fills[k];
      if (f === undefined) continue;
      const g = f.mesh.geometry;
      g.setDrawRange(0, (this.counts[k] ?? 0) * 3);
      (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
    const lg = this.outline.geometry;
    lg.setDrawRange(0, lines * 2);
    (lg.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (lg.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }

  /** Floor area drawn for robot i's warning field (metres along its heading), for tests. */
  drawnTriangles(kind: 'warning' | 'protective'): number {
    const g = this.fills[kind === 'warning' ? 0 : 1]?.mesh.geometry;
    return g === undefined ? 0 : g.drawRange.count / 3;
  }

  /** Vertex k of the drawn fill (x, z), for tests. */
  vertex(kind: 'warning' | 'protective', k: number): [number, number] {
    const f = this.fills[kind === 'warning' ? 0 : 1];
    return [f?.pos[k * 3] ?? 0, f?.pos[k * 3 + 2] ?? 0];
  }

  dispose(): void {
    for (const f of this.fills) {
      f.mesh.geometry.dispose();
      (f.mesh.material as THREE.Material).dispose();
    }
    this.outline.geometry.dispose();
    (this.outline.material as THREE.Material).dispose();
  }
}
