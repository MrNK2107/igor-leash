/**
 * Camera framing, pure maths (no three.js): the default three-quarter view and the 2D top-down
 * view both fit a box around the building and the truck yard, for any canvas aspect.
 */

export type Vec3 = [number, number, number];

export interface Box3 {
  min: Vec3;
  max: Vec3;
}

export interface Framing {
  position: Vec3;
  target: Vec3;
  /** Distance from the camera to the target. */
  distance: number;
}

/** Default view: from the south-east, looking down at 43 degrees, 34 degree vertical field of view. */
export const VIEW = {
  fovDeg: 34,
  /** Radians, 0 = camera due south of the target, positive = towards the east. */
  azimuth: 0.52,
  elevation: (43 * Math.PI) / 180,
  margin: 1.04,
} as const;

/** Unit vector from the target towards the camera. */
export function viewDirection(azimuth: number, elevation: number): Vec3 {
  const c = Math.cos(elevation);
  return [Math.sin(azimuth) * c, Math.sin(elevation), Math.cos(azimuth) * c];
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalise(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/** The camera's right, up and forward axes for a camera looking along `-dir`. */
export function cameraBasis(dir: Vec3): { right: Vec3; up: Vec3; forward: Vec3 } {
  const forward: Vec3 = [-dir[0], -dir[1], -dir[2]];
  const right = normalise(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  return { right, up, forward };
}

/**
 * Closest distance at which every corner of `box` is inside the view frustum (times `margin`),
 * for a perspective camera looking at `target` from `dir`.
 */
export function fitPerspective(
  box: Box3,
  target: Vec3,
  dir: Vec3,
  aspect: number,
  fovDeg: number,
  margin: number,
): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360);
  const tanH = tanV * Math.max(0.3, aspect);
  const { right, up, forward } = cameraBasis(dir);
  let need = 0;
  for (let i = 0; i < 8; i++) {
    const p: Vec3 = [
      i & 1 ? box.max[0] : box.min[0],
      i & 2 ? box.max[1] : box.min[1],
      i & 4 ? box.max[2] : box.min[2],
    ];
    const rel: Vec3 = [p[0] - target[0], p[1] - target[1], p[2] - target[2]];
    const along = dot(rel, forward);
    need = Math.max(
      need,
      (Math.abs(dot(rel, right)) * margin) / tanH - along,
      (Math.abs(dot(rel, up)) * margin) / tanV - along,
    );
  }
  return need;
}

/**
 * The default three-quarter view of `box` for a canvas of the given aspect. The target is the
 * floor point (searched on a 1 m grid around the box centre) that lets the camera come closest,
 * so a box that projects lopsided (trailers on one side) is still centred on screen.
 */
export function framePerspective(box: Box3, aspect: number): Framing {
  const dir = viewDirection(VIEW.azimuth, VIEW.elevation);
  const cx = (box.min[0] + box.max[0]) / 2;
  const cz = (box.min[2] + box.max[2]) / 2;
  const reachX = (box.max[0] - box.min[0]) / 3;
  const reachZ = (box.max[2] - box.min[2]) / 3;
  let target: Vec3 = [cx, 0, cz];
  let distance = fitPerspective(box, target, dir, aspect, VIEW.fovDeg, VIEW.margin);
  for (let dx = -Math.floor(reachX); dx <= reachX; dx++) {
    for (let dz = -Math.floor(reachZ); dz <= reachZ; dz++) {
      const t: Vec3 = [cx + dx, 0, cz + dz];
      const d = fitPerspective(box, t, dir, aspect, VIEW.fovDeg, VIEW.margin);
      if (d < distance - 1e-9) {
        distance = d;
        target = t;
      }
    }
  }
  return {
    position: [
      target[0] + dir[0] * distance,
      target[1] + dir[1] * distance,
      target[2] + dir[2] * distance,
    ],
    target,
    distance,
  };
}

/** Zoom (pixels per metre) of an orthographic top-down camera that shows the whole box. */
export function topDownZoom(box: Box3, widthPx: number, heightPx: number): number {
  const w = box.max[0] - box.min[0];
  const d = box.max[2] - box.min[2];
  return Math.min(widthPx / (w * 1.04), heightPx / (d * 1.06));
}

/** Box the cameras frame: the building plus the trailers in the yard, from the floor to the trusses. */
export function sceneBounds(world: {
  size: { width: number; depth: number };
  yard: { x0: number; z0: number; x1: number; z1: number };
  docks: readonly { trailer: { length: number } | null }[];
}): Box3 {
  // most of each trailer is framed; the tractor units may run off the edge
  const reach = world.docks.reduce((m, d) => (d.trailer === null ? m : Math.max(m, 12)), 0);
  const maxX = Math.max(world.size.width, Math.min(world.yard.x1, world.size.width + reach));
  return { min: [0, 0, 0], max: [maxX, 8, world.size.depth] };
}

/**
 * Box of the default three-quarter view: the working floor just inside the walls and the
 * trailers' rear ends at 2 m, so the robots, aisles and docks fill the stage. The full `sceneBounds`
 * still bounds panning, zooming out and the top-down view.
 */
export function workBounds(world: {
  size: { width: number; depth: number };
  docks: readonly { trailer: { length: number } | null }[];
}): Box3 {
  const trailers = world.docks.some((d) => d.trailer !== null);
  // a little inside the walls: the outer racking rows and wall tops may crop, robots grow
  return {
    min: [4, 0, 3],
    max: [world.size.width + (trailers ? 3 : 0), 2, world.size.depth - 1],
  };
}
