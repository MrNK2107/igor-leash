import { OrbitControls, OrthographicCamera, PerspectiveCamera } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { useStore } from 'zustand';
import type { ScenarioWorld } from '../../world';
import { fleetColour } from '../fleetView';
import type { Layers } from '../layers';
import { pickAt, rayToFloor } from '../pick';
import { sceneSample, type IgorStore } from '../store';
import { framePerspective, sceneBounds, topDownZoom, VIEW, workBounds, type Box3 } from './camera';
import { cellToMetric } from './coords';
import { DebugStats } from './DebugStats';
import { Fleet } from './fleet';
import { LabelDriver, type LabelRefs } from './Labels';
import { worldLabels } from './labelLayout';
import { RejectionMarker } from './Rejection';
import { Routes } from './Routes';
import { SafetyFields } from './SafetyFields';
import { SelectionMarker } from './SelectionMarker';
import { applyLayers, buildStaticScene } from './staticScene';
import { Trails } from './Trails';
import { UrdfRobots } from './UrdfRobots';
import { DynamicZones } from './DynamicZones';
import { ZoneEmphasis } from './Zones';

const BG = '#0d1119';

function Cameras(props: { box: Box3; work: Box3; top: boolean }) {
  const { box, work, top } = props;
  const size = useThree((s) => s.size);
  const controls = useRef<OrbitControlsImpl>(null);
  const aspect = size.width / Math.max(1, size.height);

  if (top) {
    const zoom = topDownZoom(box, size.width, size.height);
    const cx = (box.min[0] + box.max[0]) / 2;
    const cz = (box.min[2] + box.max[2]) / 2;
    return (
      <OrthographicCamera
        makeDefault
        key={`top-${Math.round(zoom * 100)}`}
        position={[cx, 80, cz]}
        rotation={[-Math.PI / 2, 0, 0]}
        zoom={zoom}
        near={1}
        far={200}
      />
    );
  }

  // default framing on the working floor; zooming out may still show the whole site
  const f = framePerspective(work, aspect);
  const all = framePerspective(box, aspect);
  const polar = Math.PI / 2 - VIEW.elevation;
  const clampTarget = () => {
    const c = controls.current;
    if (c === null) return;
    // pan stays over the building and the yard
    c.target.x = Math.min(box.max[0], Math.max(box.min[0], c.target.x));
    c.target.z = Math.min(box.max[2], Math.max(box.min[2], c.target.z));
    c.target.y = 0;
  };
  return (
    <>
      <PerspectiveCamera
        makeDefault
        key={`persp-${Math.round(f.distance)}`}
        fov={VIEW.fovDeg}
        near={1}
        far={600}
        position={f.position}
      />
      <OrbitControls
        ref={controls}
        key={`orbit-${Math.round(f.distance)}`}
        makeDefault
        enableDamping
        dampingFactor={0.12}
        zoomToCursor
        screenSpacePanning={false}
        target={f.target}
        minPolarAngle={Math.max(0.05, polar - 0.55)}
        maxPolarAngle={Math.min(1.35, polar + 0.3)}
        minAzimuthAngle={VIEW.azimuth - 0.7}
        maxAzimuthAngle={VIEW.azimuth + 0.7}
        minDistance={f.distance * 0.08}
        maxDistance={all.distance * 1.15}
        onChange={clampTarget}
      />
    </>
  );
}

/** Night-shift lighting: warm high-bay key light with soft shadows, a cool sky fill, fog. */
function Lighting(props: { box: Box3 }) {
  const { box } = props;
  const cx = (box.min[0] + box.max[0]) / 2;
  const cz = (box.min[2] + box.max[2]) / 2;
  const half = Math.max(box.max[0] - box.min[0], box.max[2] - box.min[2]) / 2 + 4;
  const key = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = key.current;
    if (l === null) return;
    l.target.position.set(cx, 0, cz);
    l.target.updateMatrixWorld();
  }, [cx, cz]);
  return (
    <>
      <color attach="background" args={[BG]} />
      <fogExp2 attach="fog" args={[BG, 0.0042]} />
      <hemisphereLight args={['#e4e8f0', '#5a5246', 1.5]} />
      <directionalLight
        ref={key}
        position={[cx - 14, 60, cz + 22]}
        intensity={2.1}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-half}
        shadow-camera-right={half}
        shadow-camera-top={half}
        shadow-camera-bottom={-half}
        shadow-camera-near={10}
        shadow-camera-far={140}
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
      />
      <directionalLight position={[cx + 40, 30, cz - 30]} intensity={0.45} color="#b9c8ff" />
    </>
  );
}

const ndc = new THREE.Vector2();
const ray = new THREE.Raycaster();
const proj = new THREE.Vector3();

/**
 * Click to inspect: a click (not a drag) picks the robot nearest the pointer on screen, else the
 * element under the first solid or floor point the camera ray meets. Plain DOM listeners and
 * analytic ray tests: no per-move raycasting against the instanced scene.
 */
function Picker(props: { store: IgorStore; world: ScenarioWorld; fleet: Fleet }) {
  const { store, world, fleet } = props;
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  useEffect(() => {
    const el = gl.domElement;
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => {
      down = e.button === 0 ? [e.clientX, e.clientY] : null;
    };
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (d === null || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 5) return;
      const rect = el.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const camera = get().camera;
      let best = -1;
      let bestD = 24;
      for (let i = 0; i < fleet.n; i++) {
        proj.set(fleet.x[i] ?? 0, 0.5, fleet.z[i] ?? 0).project(camera);
        const sx = ((proj.x + 1) / 2) * rect.width;
        const sy = ((1 - proj.y) / 2) * rect.height;
        const dist = Math.hypot(sx - px, sy - py);
        if (dist < bestD) {
          bestD = dist;
          best = i;
        }
      }
      const id = fleet.ids[best];
      if (id !== undefined) {
        store.getState().select({ kind: 'robot', id });
        return;
      }
      ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const o = ray.ray.origin;
      const dir = ray.ray.direction;
      const hit = rayToFloor(world, [o.x, o.y, o.z], [dir.x, dir.y, dir.z]);
      store.getState().select(hit === null ? null : pickAt(world, hit.x, hit.z));
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
    };
  }, [gl, get, store, world, fleet]);
  return null;
}

/** Updates the shared fleet poses first thing every frame; everything else reads them. */
function FleetDriver(props: { store: IgorStore; fleet: Fleet; reducedMotion: boolean }) {
  const { store, fleet, reducedMotion } = props;
  useFrame(() => {
    const s = store.getState();
    // a Gazebo recording or ROS live draws the robots from odometry, not from the browser plan
    const ros = sceneSample(s, performance.now());
    if (ros !== null) fleet.applySample(ros);
    else fleet.update(s, reducedMotion);
  });
  return null;
}

function Warehouse(props: {
  store: IgorStore;
  world: ScenarioWorld;
  fleet: Fleet;
  layers: Layers;
  top: boolean;
  reducedMotion: boolean;
  labelRefs: RefObject<LabelRefs>;
}) {
  const { store, world, fleet, layers, top, reducedMotion, labelRefs } = props;
  const statics = useMemo(() => buildStaticScene(world), [world]);
  useEffect(() => () => statics.dispose(), [statics]);
  // the roof steel and light fittings fade out as the camera comes down towards the floor
  const fade = useRef(-1);
  useFrame(({ camera }) => {
    const o = Math.max(0, Math.min(1, (camera.position.y - 22) / 18));
    const q = Math.round(o * 20) / 20;
    if (q === fade.current) return;
    fade.current = q;
    statics.mats.truss.opacity = q;
    statics.mats.lamp.opacity = q;
    statics.overhead.visible = !top && q > 0;
  });
  useEffect(() => {
    applyLayers(statics, layers);
    // trusses and light fittings would hide the floor in the top-down view
    statics.overhead.visible = !top && fade.current !== 0;
  }, [statics, layers, top]);

  const verdict = useStore(store, (s) => s.verdict);
  const focus = verdict !== null && verdict.kind === 'rejected' ? verdict.focus : null;
  const zone = focus?.zone === undefined ? undefined : world.zones.find((z) => z.id === focus.zone);
  const labels = useMemo(() => worldLabels(world), [world]);
  const reject = focus === null ? null : cellToMetric(focus.cell.x, focus.cell.y);

  return (
    <>
      <FleetDriver store={store} fleet={fleet} reducedMotion={reducedMotion} />
      <primitive object={statics.root} />
      <UrdfRobots fleet={fleet} />
      <Trails fleet={fleet} reducedMotion={reducedMotion} visible={layers.routes} />
      <Routes store={store} fleet={fleet} visible={layers.routes} />
      <SafetyFields world={world} fleet={fleet} visible={layers.fields} store={store} />
      <SelectionMarker store={store} world={world} fleet={fleet} />
      <Picker store={store} world={world} fleet={fleet} />
      {layers.zones ? <ZoneEmphasis zone={zone} reducedMotion={reducedMotion} /> : null}
      {layers.zones ? <DynamicZones store={store} /> : null}
      {focus !== null ? <RejectionMarker focus={focus} reducedMotion={reducedMotion} /> : null}
      <LabelDriver
        specs={labels}
        fleet={fleet}
        reject={reject}
        refs={labelRefs}
        visible={layers.labels}
      />
    </>
  );
}

const KEEP_OUT_SELECTOR = '.stage-tools, .notice, .legend, .debug-overlay';

/**
 * Measures the stage's overlay controls (3D/2D toggle, notice, legend) in the label layer's
 * coordinates, so static labels can keep clear of them. Re-measured when the stage resizes or an
 * overlay appears or goes.
 */
function useKeepOut(root: RefObject<HTMLDivElement | null>, refs: RefObject<LabelRefs>): void {
  useEffect(() => {
    const el = root.current;
    const stage = el?.closest('.viewport') ?? null;
    if (el === null || stage === null) return;
    const measure = () => {
      const origin = el.getBoundingClientRect();
      const out = refs.current.keepOut;
      let n = 0;
      for (const o of stage.querySelectorAll(KEEP_OUT_SELECTOR)) {
        if (n >= out.length / 4) break;
        const r = o.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        out[n * 4] = r.left - origin.left;
        out[n * 4 + 1] = r.top - origin.top;
        out[n * 4 + 2] = r.width;
        out[n * 4 + 3] = r.height;
        n++;
      }
      refs.current.keepOutCount = n;
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(stage);
    for (const o of stage.querySelectorAll(KEEP_OUT_SELECTOR)) resize.observe(o);
    const mutate = new MutationObserver(() => {
      for (const o of stage.querySelectorAll(KEEP_OUT_SELECTOR)) resize.observe(o);
      measure();
    });
    mutate.observe(stage, { childList: true });
    return () => {
      resize.disconnect();
      mutate.disconnect();
    };
  }, [root, refs]);
}
/**
 * The 3D warehouse: the generated World drawn with instanced parts, URDF robots, safety fields
 * and decluttered labels. Lazily loaded (three.js is its own chunk).
 */
export default function Scene(props: {
  store: IgorStore;
  reducedMotion: boolean;
  debug?: boolean;
}) {
  const { store, reducedMotion } = props;
  const debug = props.debug === true;
  const debugRef = useRef<HTMLPreElement>(null);
  const world = useStore(store, (s) => s.generated);
  const view = useStore(store, (s) => s.view);
  const layers = useStore(store, (s) => s.layers);
  const verdict = useStore(store, (s) => s.verdict);
  const fleet = useMemo(() => new Fleet(world, store.getState().world), [world, store]);
  const box = useMemo(() => sceneBounds(world), [world]);
  const work = useMemo(() => workBounds(world), [world]);
  const labels = useMemo(() => worldLabels(world), [world]);
  const labelRefs = useRef<LabelRefs>({ els: [], keepOut: new Float32Array(16), keepOutCount: 0 });
  const rootRef = useRef<HTMLDivElement>(null);
  useKeepOut(rootRef, labelRefs);
  const focus = verdict !== null && verdict.kind === 'rejected' ? verdict.focus : null;
  const setEl = (i: number) => (el: HTMLDivElement | null) => {
    labelRefs.current.els[i] = el;
  };

  return (
    <div className="scene-root" ref={rootRef}>
      <Canvas
        shadows="percentage"
        dpr={[1, 1.75]}
        gl={{ antialias: true, powerPreference: 'high-performance', toneMappingExposure: 1.3 }}
        role="img"
        aria-label={`${world.name}: racking aisles, dock doors with trailers, packing area and ${fleet.n} robots. The telemetry panel lists every robot's cell.`}
      >
        <Lighting box={box} />
        {debug ? <DebugStats target={debugRef} /> : null}
        <Cameras box={box} work={work} top={view === 'top'} />
        <Warehouse
          store={store}
          world={world}
          fleet={fleet}
          layers={layers}
          top={view === 'top'}
          reducedMotion={reducedMotion}
          labelRefs={labelRefs}
        />
      </Canvas>
      {debug ? (
        <pre
          className="debug-overlay"
          ref={debugRef}
          data-testid="debug-overlay"
          aria-hidden="true"
        >
          measuring...
        </pre>
      ) : null}
      <div className="label-layer" aria-hidden="true">
        {labels.map((l, i) => (
          <div key={l.id} ref={setEl(i)} className={`scene-label scene-label-${l.kind}`}>
            {l.text}
          </div>
        ))}
        {fleet.ids.map((id, i) => (
          <div
            key={id}
            ref={setEl(labels.length + i)}
            className="scene-label scene-label-robot"
            data-field="clear"
            style={{ '--robot': fleetColour(i) } as CSSProperties}
          >
            <span className="robot-dot" />R{id.replace('robot-', '')}
            <small />
          </div>
        ))}
        <div ref={setEl(labels.length + fleet.n)} className="scene-label scene-label-reject">
          {focus?.tag ?? ''}
        </div>
      </div>
    </div>
  );
}
