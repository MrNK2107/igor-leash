import { useFrame } from '@react-three/fiber';
import { useMemo, type RefObject } from 'react';
import * as THREE from 'three';
import { FIELD, type Fleet } from './fleet';
import {
  declutter,
  hideOverBodies,
  hideOverRects,
  labelSize,
  priorityOrder,
  type LabelSpec,
} from './labelLayout';

export interface LabelRefs {
  /** One element per label: static labels, then one per robot, then the rejection tag. */
  els: (HTMLDivElement | null)[];
  /** Screen boxes (x, y, w, h, relative to the label layer) of the stage's overlay controls. */
  keepOut: Float32Array;
  keepOutCount: number;
}

const ROBOT_PRIORITY = 90;
const REJECT_PRIORITY = 100;
const v = new THREE.Vector3();

/**
 * Projects every label anchor to the screen once per frame, declutters by priority and moves
 * the DOM tags (rendered by Scene.tsx outside the canvas) with a transform. Style writes only
 * happen when a value changes; no allocation per frame.
 */
export function LabelDriver(props: {
  specs: readonly LabelSpec[];
  fleet: Fleet;
  reject: { x: number; z: number } | null;
  refs: RefObject<LabelRefs>;
  visible: boolean;
}) {
  const { specs, fleet, reject, refs, visible } = props;
  const n = specs.length + fleet.n + 1;
  const buf = useMemo(() => {
    const prio = [
      ...specs.map((s) => ({ priority: s.priority })),
      ...fleet.ids.map(() => ({ priority: ROBOT_PRIORITY })),
      { priority: REJECT_PRIORITY },
    ];
    return {
      order: priorityOrder(prio),
      boxes: new Float32Array(n * 4),
      onScreen: new Uint8Array(n),
      shown: new Uint8Array(n),
      applied: new Int8Array(n).fill(-1),
      sx: new Float32Array(n).fill(NaN),
      sy: new Float32Array(n).fill(NaN),
      field: new Int8Array(fleet.n).fill(-1),
      /** Screen boxes of the robot bodies (x, y, w, h): static labels never cover a robot. */
      bodies: new Float32Array(fleet.n * 4),
      est: [
        ...specs.map((s) => labelSize(s.text)),
        ...fleet.ids.map(() => labelSize('R1 stopped')),
        labelSize('S1: dock edge at dock door 3'),
      ],
    };
  }, [specs, fleet, n]);

  useFrame(({ camera, size }) => {
    const els = refs.current?.els;
    if (els === undefined) return;
    for (let i = 0; i < n; i++) {
      let x: number;
      let y: number;
      let z: number;
      let on: boolean;
      if (i < specs.length) {
        const s = specs[i];
        x = s?.x ?? 0;
        y = s?.y ?? 0;
        z = s?.z ?? 0;
        on = visible;
      } else if (i < specs.length + fleet.n) {
        const r = i - specs.length;
        x = fleet.x[r] ?? 0;
        y = 1.6;
        z = fleet.z[r] ?? 0;
        // robot tags are the always-visible fleet markers: the Labels layer does not hide them
        on = true;
        // the robot body on screen: centre and the projected width of a 1.3 m disc
        v.set(fleet.x[r] ?? 0, 0.5, z).project(camera);
        const bx = ((v.x + 1) / 2) * size.width;
        const by = ((1 - v.y) / 2) * size.height;
        v.set((fleet.x[r] ?? 0) + 0.65, 0.5, z).project(camera);
        const half = Math.max(10, Math.abs(((v.x + 1) / 2) * size.width - bx));
        buf.bodies[r * 4] = bx;
        buf.bodies[r * 4 + 1] = by;
        buf.bodies[r * 4 + 2] = half * 2;
        buf.bodies[r * 4 + 3] = half * 2;
        const el = els[i];
        const f = fleet.field[r] ?? 0;
        if (el !== null && el !== undefined && buf.field[r] !== f) {
          buf.field[r] = f;
          const word = el.querySelector('small');
          if (word !== null)
            word.textContent =
              f === FIELD.stopped ? 'stopped' : f === FIELD.slowing ? 'slowing' : '';
          el.dataset.field =
            f === FIELD.stopped ? 'stopped' : f === FIELD.slowing ? 'slowing' : 'clear';
        }
      } else {
        x = reject?.x ?? 0;
        y = 1.2;
        z = reject?.z ?? 0;
        on = reject !== null;
      }
      v.set(x, y, z).project(camera);
      const inView = on && v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05;
      buf.onScreen[i] = inView ? 1 : 0;
      const sx = ((v.x + 1) / 2) * size.width;
      // robot and rejection tags float above their anchor so they never cover the robot or ring
      const lift = i >= specs.length ? 16 : 0;
      const sy = ((1 - v.y) / 2) * size.height - lift;
      const el = els[i];
      const w =
        el !== null && el !== undefined && el.offsetWidth > 0
          ? el.offsetWidth
          : (buf.est[i]?.w ?? 60);
      const h =
        el !== null && el !== undefined && el.offsetHeight > 0
          ? el.offsetHeight
          : (buf.est[i]?.h ?? 18);
      buf.boxes[i * 4] = sx;
      buf.boxes[i * 4 + 1] = sy;
      buf.boxes[i * 4 + 2] = w;
      buf.boxes[i * 4 + 3] = h;
    }
    // robots and the rejection tag are pinned: they are never hidden by the declutter
    declutter(buf.boxes, buf.onScreen, buf.order, buf.shown, fleet.n + 1);
    hideOverBodies(buf.boxes, buf.shown, specs.length, buf.bodies, fleet.n);
    const keep = refs.current;
    if (keep.keepOutCount > 0) {
      hideOverRects(buf.boxes, buf.shown, specs.length, keep.keepOut, keep.keepOutCount);
    }
    for (let i = 0; i < n; i++) {
      const el = els[i];
      if (el === null || el === undefined) continue;
      const show = buf.shown[i] ?? 0;
      if (buf.applied[i] !== show) {
        buf.applied[i] = show;
        el.style.visibility = show === 1 ? 'visible' : 'hidden';
      }
      if (show !== 1) continue;
      const sx = Math.round(buf.boxes[i * 4] ?? 0);
      const sy = Math.round(buf.boxes[i * 4 + 1] ?? 0);
      if (sx !== buf.sx[i] || sy !== buf.sy[i]) {
        buf.sx[i] = sx;
        buf.sy[i] = sy;
        el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%)`;
      }
    }
  });
  return null;
}
