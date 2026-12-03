import * as THREE from 'three';

/**
 * Instancing helper: every repeated part of the warehouse (rack uprights, beams, pallets, cartons,
 * rollers, floor marks, light fittings...) is one `InstancedMesh` for the whole map. A `Batch`
 * collects instance transforms and colours from the part builders; `build` turns it into a mesh.
 * Static scenery is filled once; nothing here runs per frame.
 */

const dummy = new THREE.Object3D();
const tint = new THREE.Color();

export interface BuildOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  renderOrder?: number;
}

export class Batch {
  private readonly matrices: number[] = [];
  private readonly colours: number[] = [];
  private coloured = false;

  get count(): number {
    return this.matrices.length / 16;
  }

  /**
   * Add one instance: centre position, scale (the size of a unit geometry), rotation (Euler XYZ
   * radians, Y most used) and an optional colour (any CSS colour or 0xRRGGBB).
   */
  add(
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy: number,
    sz: number,
    rotY = 0,
    colour?: THREE.ColorRepresentation,
    rotX = 0,
    rotZ = 0,
  ): void {
    dummy.position.set(px, py, pz);
    dummy.rotation.set(rotX, rotY, rotZ);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    for (const e of dummy.matrix.elements) this.matrices.push(e);
    if (colour !== undefined) {
      this.coloured = true;
      tint.set(colour);
    } else {
      tint.setRGB(1, 1, 1);
    }
    this.colours.push(tint.r, tint.g, tint.b);
  }

  /** Add an instance from a ready matrix (used for parts built with an Object3D). */
  addMatrix(m: THREE.Matrix4, colour?: THREE.ColorRepresentation): void {
    for (const e of m.elements) this.matrices.push(e);
    if (colour !== undefined) {
      this.coloured = true;
      tint.set(colour);
    } else {
      tint.setRGB(1, 1, 1);
    }
    this.colours.push(tint.r, tint.g, tint.b);
  }

  /** The instanced mesh, or null when nothing was added (an empty part draws nothing). */
  build(
    name: string,
    geometry: THREE.BufferGeometry,
    material: THREE.Material | THREE.Material[],
    opts: BuildOptions = {},
  ): THREE.InstancedMesh | null {
    const n = this.count;
    if (n === 0) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, n);
    mesh.name = name;
    mesh.instanceMatrix.array.set(this.matrices);
    mesh.instanceMatrix.needsUpdate = true;
    if (this.coloured) {
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.colours), 3);
    }
    mesh.castShadow = opts.castShadow ?? false;
    mesh.receiveShadow = opts.receiveShadow ?? false;
    if (opts.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    return mesh;
  }
}

/** Add a mesh to a group when it exists. */
export function addTo(group: THREE.Object3D, ...objects: (THREE.Object3D | null)[]): void {
  for (const o of objects) if (o !== null) group.add(o);
}

/** Shared unit geometries (one allocation per scene build). */
export interface UnitGeometries {
  /** 1 x 1 x 1 box centred on the origin. */
  box: THREE.BoxGeometry;
  /** 1 x 1 floor quad (XZ plane, facing up), centred on the origin. */
  quad: THREE.PlaneGeometry;
  /** Cylinder r = 0.5, h = 1 along Y. */
  cylinder: THREE.CylinderGeometry;
  /** Sphere r = 0.5. */
  sphere: THREE.SphereGeometry;
}

export function unitGeometries(): UnitGeometries {
  return {
    box: new THREE.BoxGeometry(1, 1, 1),
    quad: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 12),
    sphere: new THREE.SphereGeometry(0.5, 12, 8),
  };
}
