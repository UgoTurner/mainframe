import type { EntityView } from '../../net/protocol';
import type { EntityId } from '../../sim/types';

export interface AnimState {
  // Metres travelled, signed along the hull heading.
  odometer: number;
  speed: number;
  accel: number;
  // Turn rate of the hull, rad/s, as a model yaw.
  steer: number;
  // Aim relative to the hull, as a model yaw (turns +x toward -z).
  aim: number;
  sinceShot: number;
  time: number;
  phase: number;
  working: boolean;
  // Seconds spent working: a machine's motion is phased on it, so it changes pace without jumping.
  worked: number;
}

export const REST: Readonly<AnimState> = Object.freeze({
  odometer: 0, speed: 0, accel: 0, steer: 0, aim: 0, sinceShot: Infinity, time: 0, phase: 0, working: false, worked: 0,
});

const SPEED_TAU_S = 0.15;
const MAX_DT_S = 0.1;
const TELEPORT_M = 3;
const MAX_ACCEL = 20;
const AIM_RATE = 8;
const AIM_HOLD_S = 1.5;
const WORKING_SPEED = 0.2;
const GOLDEN_ANGLE = 2.399;

interface Track { s: AnimState; x: number; y: number; heading: number; aimWorld: number }

// holdsAim: the head stays where it last fired (turrets). producing: a building at work, instead of the order.
export interface AnimInput { id: EntityId; x: number; y: number; orderType: EntityView['orderType']; holdsAim?: boolean; producing?: boolean }

function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class AnimStates {
  private readonly tracks = new Map<EntityId, Track>();
  private readonly seen = new Set<EntityId>();

  update(entities: AnimInput[], heading: (id: EntityId) => number, dtMs: number): void {
    const real = Math.max(0, dtMs / 1000);
    const dt = Math.min(real, MAX_DT_S);
    const blend = dt > 0 ? 1 - Math.exp(-dt / SPEED_TAU_S) : 0;
    this.seen.clear();
    for (const e of entities) {
      this.seen.add(e.id);
      const h = heading(e.id);
      const t = this.tracks.get(e.id);
      if (!t) {
        this.tracks.set(e.id, { s: { ...REST, phase: (e.id * GOLDEN_ANGLE) % (2 * Math.PI) }, x: e.x, y: e.y, heading: h, aimWorld: h });
        continue;
      }
      const s = t.s;
      const dx = e.x - t.x, dy = e.y - t.y;
      // A resync or a reappearance moves the unit without it walking there.
      const along = Math.hypot(dx, dy) > TELEPORT_M ? 0 : dx * Math.cos(h) + dy * Math.sin(h);
      s.odometer += along;
      const rawSpeed = real > 0 ? along / real : 0;
      const speed = s.speed + (rawSpeed - s.speed) * blend;
      const rawAccel = dt > 0 ? Math.max(-MAX_ACCEL, Math.min(MAX_ACCEL, (speed - s.speed) / dt)) : 0;
      s.accel += (rawAccel - s.accel) * blend;
      s.speed = speed;
      // Map angles turn +x toward +y, which is +z in the scene: the opposite of a model yaw.
      const rawSteer = real > 0 ? -wrap(h - t.heading) / real : 0;
      s.steer += (rawSteer - s.steer) * blend;
      s.sinceShot += real;
      s.time += real;
      const target = s.sinceShot < AIM_HOLD_S || e.holdsAim ? -wrap(t.aimWorld - h) : 0;
      const delta = wrap(target - s.aim), step = AIM_RATE * dt;
      s.aim = Math.abs(delta) <= step ? target : wrap(s.aim + Math.sign(delta) * step);
      s.working = e.producing ?? ((e.orderType === 'harvest' || e.orderType === 'build') && Math.abs(s.speed) < WORKING_SPEED);
      if (s.working) s.worked += real;
      t.x = e.x;
      t.y = e.y;
      t.heading = h;
    }
    for (const id of this.tracks.keys()) if (!this.seen.has(id)) this.tracks.delete(id);
  }

  shot(id: EntityId, worldAngle: number): void {
    const t = this.tracks.get(id);
    if (!t) return;
    t.s.sinceShot = 0;
    t.aimWorld = worldAngle;
  }

  get(id: EntityId): AnimState {
    return this.tracks.get(id)?.s ?? REST;
  }
}
