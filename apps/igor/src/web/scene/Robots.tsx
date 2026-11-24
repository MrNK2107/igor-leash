import { Html } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { robotPoses, type IgorStore } from '../store';
import { COLORS, worldX, worldZ, type Dims } from './layout';

/** Radial gradient used for the cheap glow sprites that stand in for extra lights. */
function makeGlowTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,200,120,0.95)');
    g.addColorStop(0.25, 'rgba(255,170,70,0.45)');
    g.addColorStop(1, 'rgba(255,150,50,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Lights are capped at one point light per robot (four). Everything else is emissive. */
export const MAX_ROBOT_LIGHTS = 4;

/**
 * Lantern bots: a dark body with a glowing lantern on top, a warm point light and a glow
 * sprite. Positions follow the playback frame (interpolated unless reduced motion).
 */
export function Robots(props: {
  store: IgorStore;
  dims: Dims;
  robotIds: readonly string[];
  reducedMotion: boolean;
}) {
  const { store, dims, robotIds, reducedMotion } = props;
  const groups = useRef<(THREE.Group | null)[]>([]);
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  const cargo = useRef<(THREE.Mesh | null)[]>([]);
  const glow = useMemo(() => makeGlowTexture(), []);
  useEffect(() => () => glow.dispose(), [glow]);

  useFrame(({ clock }) => {
    const poses = robotPoses(store.getState(), !reducedMotion);
    const t = clock.elapsedTime;
    robotIds.forEach((id, i) => {
      const g = groups.current[i];
      const pose = poses.find((p) => p.id === id);
      if (g === null || g === undefined || pose === undefined) return;
      g.position.x = worldX(dims, pose.x);
      g.position.z = worldZ(dims, pose.y);
      g.position.y = reducedMotion ? 0 : 0.03 * Math.sin(t * 3 + i * 1.7);
      const c = cargo.current[i];
      if (c !== null && c !== undefined) c.visible = pose.carrying;
      const l = lights.current[i];
      if (l !== null && l !== undefined) {
        l.intensity = reducedMotion ? 9 : 9 * (1 + 0.07 * Math.sin(t * 7.3 + i * 2.1));
      }
    });
  });

  return (
    <group>
      {robotIds.slice(0, MAX_ROBOT_LIGHTS).map((id, i) => (
        <group
          key={id}
          ref={(el) => {
            groups.current[i] = el;
          }}
        >
          <mesh position={[0, 0.17, 0]}>
            <cylinderGeometry args={[0.27, 0.31, 0.34, 20]} />
            <meshStandardMaterial
              color="#454b66"
              emissive="#2a2f45"
              emissiveIntensity={0.8}
              roughness={0.5}
              metalness={0.3}
            />
          </mesh>
          <mesh position={[0, 0.36, 0]}>
            <cylinderGeometry args={[0.2, 0.27, 0.06, 20]} />
            <meshStandardMaterial color="#1c2030" />
          </mesh>
          {/* the lantern */}
          <mesh position={[0, 0.55, 0]}>
            <sphereGeometry args={[0.15, 18, 14]} />
            <meshBasicMaterial color="#ffd9a0" toneMapped={false} />
          </mesh>
          <mesh position={[0, 0.74, 0]} rotation={[0, 0, 0]}>
            <torusGeometry args={[0.1, 0.014, 8, 20, Math.PI]} />
            <meshStandardMaterial color="#2a2f45" />
          </mesh>
          <mesh
            ref={(el) => {
              cargo.current[i] = el;
            }}
            position={[0, 0.95, 0]}
            visible={false}
          >
            <boxGeometry args={[0.3, 0.2, 0.3]} />
            <meshStandardMaterial
              color={COLORS.pallet}
              emissive={COLORS.pallet}
              emissiveIntensity={0.5}
            />
          </mesh>
          <pointLight
            ref={(el) => {
              lights.current[i] = el;
            }}
            position={[0, 0.7, 0]}
            color={COLORS.lantern}
            intensity={9}
            distance={7}
            decay={1.6}
          />
          <sprite position={[0, 0.5, 0]} scale={[2.1, 2.1, 1]}>
            <spriteMaterial
              map={glow}
              color={COLORS.lantern}
              transparent
              opacity={0.55}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              toneMapped={false}
            />
          </sprite>
          <Html
            center
            position={[0, 1.3, 0]}
            zIndexRange={[14, 0]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="scene-label scene-label-robot">R{id.replace('robot-', '')}</div>
          </Html>
        </group>
      ))}
    </group>
  );
}
