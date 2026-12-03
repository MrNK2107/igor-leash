import type { Cell, WarehouseState } from '../../domain/types';
import type { ScenarioWorld } from '../../world';
import { buildTracks, newPose, sampleTrack, type RobotTrack } from '../motion';
import type { SampledFrame } from '../replay/player';
import type { IgorState } from '../store';
import { yawOfFacing } from './coords';

/** ROS tower-light words (index 0 = none: the browser status decides the colour). */
export const ROS_LIGHTS = ['', 'red', 'amber', 'green', 'blue', 'off'] as const;
export const ROS_LIGHT_COLOUR: readonly string[] = [
  '',
  '#ff6b6b',
  '#ffb454',
  '#7bd88f',
  '#4d9fff',
  '#3a4152',
];
/** Lift joint above this (m) means the deck is up with a load. */
const LIFT_CARRYING = 0.03;
/** Forward speed above this (m/s) counts as moving. */
const MOVING_MPS = 0.05;

export const STATUS = { idle: 0, moving: 1, charging: 2, low: 3 } as const;
export type StatusCode = (typeof STATUS)[keyof typeof STATUS];
export const STATUS_COLOUR: readonly string[] = ['#7bd88f', '#ffb454', '#4d9fff', '#ff6b6b'];
export const STATUS_WORD: readonly string[] = ['idle', 'moving', 'charging', 'low battery'];
/** Battery below this percentage shows the red status light. */
export const LOW_BATTERY = 20;

/** Safety-field state of a robot (display only, igor-amr design 6). */
export const FIELD = { clear: 0, slowing: 1, stopped: 2 } as const;

/**
 * The live pose of every robot, shared by the robot models, trails, routes, safety fields and
 * labels. One component (`useFleetDriver`) writes it once per frame from the store; everything
 * else only reads. Flat typed arrays: no allocation per frame.
 */
export class Fleet {
  readonly ids: readonly string[];
  readonly n: number;
  /** Metres (scene coordinates). */
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly yaw: Float64Array;
  /** Metres per second (one tick = one second), 0 while turning on the spot or waiting. */
  readonly speed: Float64Array;
  readonly carrying: Uint8Array;
  readonly battery: Float64Array;
  readonly status: Uint8Array;
  readonly field: Uint8Array;
  /** Current cell (integers), for the planned-route layer. */
  readonly cellX: Int32Array;
  readonly cellY: Int32Array;
  /** Bumped whenever a robot jumps (reset, new world): trails must not draw across the floor. */
  epoch = 0;
  /**
   * Set while the poses come from ROS (a Gazebo recording or ROS live), with the tower light,
   * wheel and lift joints and lidar scans as recorded. Cleared by the next `update`.
   */
  external = false;
  /** ROS tower light per robot: index into ROS_LIGHTS, 0 = use the browser status. */
  readonly light: Uint8Array;
  /** Wheel joints (rad) and lift (m) from ROS; NaN when the browser animates them. */
  readonly wheelLeft: Float64Array;
  readonly wheelRight: Float64Array;
  readonly lift: Float64Array;
  /** Latest recorded scan per robot (cm, -1 no return), or null for the browser lidar. */
  readonly scans: (readonly number[] | null)[];

  private readonly initialYaw: Float64Array;
  private readonly chargers: Set<number>;
  private readonly gridWidth: number;
  private tracks: RobotTrack[] = [];
  private framesRef: readonly WarehouseState[] | null = null;
  private worldRef: WarehouseState | null = null;
  private readonly pose = newPose();

  constructor(world: ScenarioWorld, state: WarehouseState) {
    this.ids = state.robots.map((r) => r.id);
    this.n = this.ids.length;
    const f64 = () => new Float64Array(this.n);
    this.x = f64();
    this.z = f64();
    this.yaw = f64();
    this.speed = f64();
    this.battery = f64();
    this.initialYaw = f64();
    this.carrying = new Uint8Array(this.n);
    this.status = new Uint8Array(this.n);
    this.field = new Uint8Array(this.n);
    this.cellX = new Int32Array(this.n);
    this.cellY = new Int32Array(this.n);
    this.light = new Uint8Array(this.n);
    this.wheelLeft = f64().fill(NaN);
    this.wheelRight = f64().fill(NaN);
    this.lift = f64().fill(NaN);
    this.scans = this.ids.map(() => null);
    this.gridWidth = state.width;
    this.chargers = new Set(state.chargers.map((c: Cell) => c.y * state.width + c.x));
    this.ids.forEach((id, i) => {
      const start = world.robots.find((r) => r.id === id);
      const yaw = start === undefined ? 0 : yawOfFacing(start.heading);
      this.initialYaw[i] = yaw;
      this.yaw[i] = yaw;
    });
    this.update({ world: state, playback: null }, true);
  }

  indexOf(id: string): number {
    return this.ids.indexOf(id);
  }

  /** Recompute every pose from the store state. Called once per animation frame. */
  update(s: Pick<IgorState, 'world' | 'playback'>, reducedMotion: boolean): void {
    if (this.external) this.leaveExternal();
    const p = s.playback;
    if (p === null) {
      const jumped = this.worldRef !== s.world && this.framesRef === null;
      this.worldRef = s.world;
      this.framesRef = null;
      for (let i = 0; i < this.n; i++) {
        const r = s.world.robots[i];
        if (r === undefined || r.id !== this.ids[i]) continue;
        const mx = r.cell.x + 0.5; // cellToMetric, inlined (called every frame)
        const mz = r.cell.y + 0.5;
        if (jumped && Math.hypot(mx - (this.x[i] ?? 0), mz - (this.z[i] ?? 0)) > 1.5) {
          // a reset or a new world, not a move: back to the scenario's heading
          this.yaw[i] = this.initialYaw[i] ?? 0;
          this.epoch++;
        }
        this.write(
          i,
          mx,
          mz,
          this.yaw[i] ?? 0,
          0,
          r.carrying,
          r.battery,
          r.cell.x,
          r.cell.y,
          false,
        );
      }
      return;
    }
    if (p.frames !== this.framesRef) {
      // new plan: tracks start from the headings the robots have now (allocates once per plan)
      this.framesRef = p.frames;
      this.tracks = buildTracks(p.frames, (id) => this.yaw[this.indexOf(id)] ?? 0);
    }
    this.worldRef = s.world;
    for (let i = 0; i < this.n; i++) {
      const t = this.tracks[i];
      if (t === undefined || t.id !== this.ids[i]) continue;
      const pose = sampleTrack(t, p.position, reducedMotion, this.pose);
      const mx = pose.x + 0.5;
      const mz = pose.y + 0.5;
      const turning = Math.abs(pose.yaw - (this.yaw[i] ?? 0)) > 1e-4;
      const frame = Math.max(0, Math.min(t.xs.length - 1, Math.floor(p.position + 1e-9)));
      this.write(
        i,
        mx,
        mz,
        pose.yaw,
        pose.speed,
        pose.carrying,
        pose.battery,
        t.xs[frame] ?? 0,
        t.ys[frame] ?? 0,
        turning,
      );
    }
  }

  /**
   * Poses from ROS (Gazebo odometry, as recorded or live): metres, yaw, speed, joints, tower
   * light, battery and the lidar scan, exactly as the frame says. Robots the frame does not name
   * keep their last pose.
   */
  applySample(sample: SampledFrame): void {
    if (!this.external) {
      this.external = true;
      this.epoch++;
      this.framesRef = null;
      this.worldRef = null;
    }
    for (let i = 0; i < this.n; i++) {
      const id = this.ids[i];
      const r = sample.robots.find((o) => o.id === id);
      this.scans[i] = (id === undefined ? undefined : sample.scans[id]) ?? null;
      if (r === undefined) continue;
      const battery = r.battery >= 0 ? r.battery : (this.battery[i] ?? 0);
      const cx = Math.floor(r.x);
      const cy = Math.floor(r.z);
      const speed = Math.abs(r.vx) > MOVING_MPS ? Math.abs(r.vx) : 0;
      this.write(i, r.x, r.z, r.yaw, speed, r.lift > LIFT_CARRYING, battery, cx, cy, false);
      this.light[i] = Math.max(0, ROS_LIGHTS.indexOf(r.light));
      this.wheelLeft[i] = r.wheelLeft;
      this.wheelRight[i] = r.wheelRight;
      this.lift[i] = r.lift;
    }
  }

  private leaveExternal(): void {
    this.external = false;
    this.epoch++;
    this.worldRef = null;
    this.framesRef = null;
    this.light.fill(0);
    this.wheelLeft.fill(NaN);
    this.wheelRight.fill(NaN);
    this.lift.fill(NaN);
    this.scans.fill(null);
  }

  private write(
    i: number,
    x: number,
    z: number,
    yaw: number,
    speed: number,
    carrying: boolean,
    battery: number,
    cx: number,
    cy: number,
    turning: boolean,
  ): void {
    const prevBattery = this.battery[i] ?? battery;
    this.x[i] = x;
    this.z[i] = z;
    this.yaw[i] = yaw;
    this.speed[i] = speed;
    this.carrying[i] = carrying ? 1 : 0;
    this.battery[i] = battery;
    this.cellX[i] = cx;
    this.cellY[i] = cy;
    const onCharger =
      this.chargers.has(cy * this.gridWidth + cx) &&
      Math.abs(x - cx - 0.5) < 0.05 &&
      Math.abs(z - cy - 0.5) < 0.05;
    this.status[i] =
      speed > 0 || turning
        ? STATUS.moving
        : onCharger && battery >= prevBattery && battery < 100
          ? STATUS.charging
          : battery < LOW_BATTERY
            ? STATUS.low
            : STATUS.idle;
  }
}
