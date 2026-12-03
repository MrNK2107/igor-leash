import * as THREE from 'three';
import { asphaltTexture, concreteTexture, hatchTexture, poolTexture } from './textures';

/**
 * Shared materials for the whole scene, created once per scene and disposed with it. Colours are
 * picked for ACES tone mapping under warm high-bay light: real warehouse paint (blue uprights,
 * orange beams, safety yellow), never neon.
 */

/** Makes a textured material sample its map in world space, `scale` metres per repeat (XZ). */
function worldMapped<T extends THREE.MeshStandardMaterial | THREE.MeshBasicMaterial>(
  m: T,
  scale: number,
  key: string,
): T {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWorldScale = { value: scale };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloorUv;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          wp = modelMatrix * wp;
          vFloorUv = wp.xz;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec2 vFloorUv;\nuniform float uWorldScale;',
      )
      .replace(
        '#include <map_fragment>',
        `vec4 sampledDiffuseColor = texture2D(map, vFloorUv / uWorldScale);
        diffuseColor *= sampledDiffuseColor;`,
      );
  };
  m.customProgramCacheKey = () => `igor-world-uv-${key}`;
  return m;
}

/**
 * Insulated wall panels: vertical ribs every 0.3 m, a darker concrete dado up to 2.4 m with a
 * yellow kick line, computed from world position so one unit box scaled per instance works.
 */
function wallPanels(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWallPos;\nvarying vec3 vWallN;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          mat4 im = modelMatrix;
          #ifdef USE_INSTANCING
            im = modelMatrix * instanceMatrix;
          #endif
          vWallPos = (im * vec4(transformed, 1.0)).xyz;
          vWallN = normalize(mat3(im) * objectNormal);
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vWallPos;\nvarying vec3 vWallN;',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          float side = 1.0 - step(0.5, abs(vWallN.y));
          float u = abs(vWallN.x) > 0.5 ? vWallPos.z : vWallPos.x;
          float rib = smoothstep(0.0, 0.03, abs(fract(u / 0.3) - 0.5) - 0.42);
          diffuseColor.rgb *= 1.0 - 0.10 * rib * side;
          float dado = side * (1.0 - step(2.4, vWallPos.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.37, 0.39), dado);
          float kick = side * step(2.25, vWallPos.y) * (1.0 - step(2.4, vWallPos.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.85, 0.62, 0.08), kick);
          float grime = side * smoothstep(1.2, 0.0, vWallPos.y);
          diffuseColor.rgb *= 1.0 - 0.25 * grime;
          float top = step(0.5, vWallN.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.31, 0.33), top);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'igor-wall-panels';
  return m;
}

/** Horizontal slats for roller doors (world Y). */
function slats(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vSlatY;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vSlatY = (modelMatrix * wp).y;
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSlatY;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= 1.0 - 0.16 * step(0.82, fract(vSlatY / 0.14));`,
      );
  };
  m.customProgramCacheKey = () => 'igor-slats';
  return m;
}

const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);

/** Painted floor marks sit a few millimetres above the slab; polygon offset settles the rest. */
function paint(p: THREE.MeshStandardMaterialParameters, offset: number) {
  return std({
    roughness: 0.7,
    metalness: 0,
    polygonOffset: true,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset,
    ...p,
  });
}

export function createMaterials() {
  const textures = {
    concrete: concreteTexture(),
    asphalt: asphaltTexture(),
    hatchRed: hatchTexture('#d33a2c'),
    hatchYellow: hatchTexture('#e0b020'),
    hatchSlow: hatchTexture('#ffcc33', 0.22),
    hatchNoGo: hatchTexture('#ff4d4d', 0.22),
    pool: poolTexture(),
  };

  const m = {
    floor: worldMapped(
      std({ map: textures.concrete, roughness: 0.62, metalness: 0.02, color: '#ffffff' }),
      6,
      'floor',
    ),
    slabEdge: std({ color: '#6c6d6e', roughness: 0.95 }),
    yard: worldMapped(std({ map: textures.asphalt, roughness: 0.95, color: '#ffffff' }), 8, 'yard'),
    ground: std({ color: '#2a2e33', roughness: 1 }),
    wall: wallPanels(std({ color: '#c9ccd0', roughness: 0.8, metalness: 0.1 })),
    glass: std({
      color: '#2a3b52',
      emissive: '#1a2a44',
      emissiveIntensity: 0.6,
      roughness: 0.15,
      metalness: 0.6,
    }),
    steel: std({ color: '#8a929c', roughness: 0.5, metalness: 0.55 }),
    /** Roof steel: its own material so the scene can fade it when the camera comes close. */
    truss: std({
      color: '#8a929c',
      roughness: 0.5,
      metalness: 0.55,
      transparent: true,
      opacity: 1,
    }),
    column: std({ color: '#47607e', roughness: 0.6, metalness: 0.35 }),
    guard: std({ color: '#e7b416', roughness: 0.55 }),
    upright: std({ color: '#2459a6', roughness: 0.5, metalness: 0.3 }),
    beam: std({ color: '#e5611a', roughness: 0.5, metalness: 0.2 }),
    brace: std({ color: '#3d6db3', roughness: 0.55, metalness: 0.3 }),
    pallet: std({ color: '#a8784a', roughness: 0.9 }),
    wrap: std({ color: '#ffffff', roughness: 0.42, metalness: 0.05 }),
    carton: std({ color: '#ffffff', roughness: 0.85 }),
    lamp: new THREE.MeshBasicMaterial({ color: '#fff3dc', toneMapped: false, transparent: true }),
    lampHousing: std({ color: '#3a3f47', roughness: 0.6, metalness: 0.5 }),
    pool: new THREE.MeshBasicMaterial({
      map: textures.pool,
      color: '#ffe8c4',
      transparent: true,
      opacity: 0.09,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    leveller: std({ color: '#4a4f57', roughness: 0.45, metalness: 0.7 }),
    rubber: std({ color: '#17181b', roughness: 0.95 }),
    door: slats(std({ color: '#b8bfc7', roughness: 0.55, metalness: 0.4 })),
    trailer: std({ color: '#ffffff', roughness: 0.45, metalness: 0.25 }),
    chassis: std({ color: '#26282c', roughness: 0.7, metalness: 0.5 }),
    cabGlass: std({ color: '#141c26', roughness: 0.1, metalness: 0.8 }),
    conveyor: std({ color: '#8b939c', roughness: 0.45, metalness: 0.6 }),
    roller: std({ color: '#c3c8cf', roughness: 0.3, metalness: 0.85 }),
    bench: std({ color: '#d5d8dc', roughness: 0.6 }),
    screen: new THREE.MeshBasicMaterial({ color: '#7fb4ff', toneMapped: false }),
    roomPanel: std({ color: '#e3e4e2', roughness: 0.75 }),
    roomGlass: std({
      color: '#9fb8cc',
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
    furniture: std({ color: '#ffffff', roughness: 0.7 }),
    floorPaint: paint({ color: '#ffffff' }, 1),
    linePaint: paint({ color: '#ffffff', roughness: 0.55 }, 3),
    hatchRed: worldMapped(
      paint({ map: textures.hatchRed, transparent: true, depthWrite: false }, 2),
      1,
      'hatch-red',
    ),
    hatchYellow: worldMapped(
      paint({ map: textures.hatchYellow, transparent: true, depthWrite: false }, 2),
      1,
      'hatch-yellow',
    ),
    chargerBody: std({ color: '#2f3540', roughness: 0.5, metalness: 0.4 }),
    chargerPad: paint({ color: '#30353d', roughness: 0.6, metalness: 0.3 }, 2),
    chargerLight: new THREE.MeshBasicMaterial({ color: '#7bd88f', toneMapped: false }),
    copper: std({ color: '#c07a3c', roughness: 0.35, metalness: 0.9 }),
    cloth: std({ color: '#ffffff', roughness: 0.9 }),
    vest: std({ color: '#ffffff', roughness: 0.6, emissive: '#2a2e05', emissiveIntensity: 0.4 }),
    skin: std({ color: '#ffffff', roughness: 0.7 }),
    hat: std({ color: '#ffffff', roughness: 0.4 }),
    forkliftBody: std({ color: '#e8a317', roughness: 0.45, metalness: 0.2 }),
    sign: new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
    zoneFill: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    zoneEdge: new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    }),
    slowHatch: worldMapped(
      new THREE.MeshBasicMaterial({
        map: textures.hatchSlow,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      1,
      'slow-hatch',
    ),
    nogoHatch: worldMapped(
      new THREE.MeshBasicMaterial({
        map: textures.hatchNoGo,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }),
      1,
      'nogo-hatch',
    ),
    navBlocked: new THREE.MeshBasicMaterial({
      color: '#ff6b6b',
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -6,
      polygonOffsetUnits: -6,
    }),
    navLine: new THREE.LineBasicMaterial({
      color: '#8be9fd',
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      toneMapped: false,
    }),
  };

  return {
    ...m,
    textures,
    dispose() {
      for (const t of Object.values(textures)) t.dispose();
      for (const x of Object.values(m)) x.dispose();
    },
  };
}

export type Materials = ReturnType<typeof createMaterials>;
