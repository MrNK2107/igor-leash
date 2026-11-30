import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { Canvas, useThree } from '@react-three/fiber';
import { useStore } from 'zustand';
import { frameIndex, type IgorStore } from '../store';
import { Floor, Landmarks } from './Floor';
import { COLORS, fitDistance, fitElevation, type Dims } from './layout';
import { RejectionMarker } from './Rejection';
import { Robots } from './Robots';
import { Aisles, Shelves } from './Shelves';
import { Trails } from './Trails';
import { Zones } from './Zones';

const FOV = 38;

function Cameras(props: { dims: Dims; top: boolean }) {
  const { dims, top } = props;
  const size = useThree((s) => s.size);
  const aspect = size.width / Math.max(1, size.height);

  if (top) {
    const zoom = Math.min(size.width / (dims.width + 3), size.height / (dims.height + 4.5));
    return (
      <>
        <OrthographicCamera
          makeDefault
          key={`top-${Math.round(zoom)}`}
          position={[0, 60, 0]}
          rotation={[-Math.PI / 2, 0, 0]}
          zoom={zoom}
          near={0.1}
          far={200}
        />
      </>
    );
  }

  const elevation = fitElevation(dims, aspect);
  // OrbitControls measures its polar angle from straight up.
  const polar = Math.PI / 2 - elevation;
  const d = Math.round(fitDistance(dims, aspect, FOV, elevation) * 2) / 2;
  const pos: [number, number, number] = [0, Math.sin(elevation) * d, Math.cos(elevation) * d];
  return (
    <>
      <PerspectiveCamera
        makeDefault
        key={`persp-${d}-${elevation}`}
        fov={FOV}
        near={0.1}
        far={300}
        position={pos}
      />
      {/* orbit is limited so the whole floor always stays in view */}
      <OrbitControls
        key={`orbit-${d}-${elevation}`}
        makeDefault
        enablePan={false}
        enableDamping
        minPolarAngle={Math.max(0, polar - 0.036)}
        maxPolarAngle={polar + 0.444}
        minAzimuthAngle={-0.45}
        maxAzimuthAngle={0.45}
        minDistance={d * 0.92}
        maxDistance={d * 1.04}
        target={[0, 0, 0]}
      />
    </>
  );
}

/** The warehouse: fogged, dim, lit mostly by the robots' own lanterns. */
export default function Scene(props: { store: IgorStore; reducedMotion: boolean }) {
  const { store, reducedMotion } = props;
  // The layout never changes during a session (a reset restores the same fixed world).
  const layout = useStore(store, (s) => s.world);
  const dims: Dims = { width: layout.width, height: layout.height };
  const view = useStore(store, (s) => s.view);
  const verdict = useStore(store, (s) => s.verdict);
  const aisles = useStore(store, (s) => {
    const p = s.playback;
    return p === null ? s.world.aisles : (p.frames[frameIndex(p)] ?? s.world).aisles;
  });
  const focus = verdict !== null && verdict.kind === 'rejected' ? verdict.focus : null;
  const robotIds = layout.robots.map((r) => r.id);

  return (
    <Canvas
      flat
      dpr={[1, 1.75]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      role="img"
      aria-label="Warehouse floor, seen from above: shelves, zones and four robots. The telemetry panel lists every robot's cell."
    >
      <color attach="background" args={[COLORS.bg]} />
      <fogExp2 attach="fog" args={[COLORS.bg, 0.017]} />
      <hemisphereLight args={['#6d7bb8', '#10131f', 1.5]} />
      <directionalLight position={[-6, 14, 8]} intensity={0.9} color="#8f9cd6" />
      <Cameras dims={dims} top={view === 'top'} />
      <Floor dims={dims} />
      <Landmarks dims={dims} chargers={layout.chargers} station={layout.packingStation} />
      <Shelves dims={dims} shelves={layout.shelves} />
      <Aisles dims={dims} aisles={aisles} />
      <Zones
        dims={dims}
        zones={layout.zones}
        emphasised={focus?.zone}
        reducedMotion={reducedMotion}
      />
      <Trails store={store} dims={dims} reducedMotion={reducedMotion} />
      <Robots store={store} dims={dims} robotIds={robotIds} reducedMotion={reducedMotion} />
      {focus !== null ? (
        <RejectionMarker dims={dims} focus={focus} reducedMotion={reducedMotion} />
      ) : null}
    </Canvas>
  );
}
