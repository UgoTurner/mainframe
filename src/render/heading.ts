import { BALANCE } from '../sim/balance';
import type { EntityId, Kind } from '../sim/types';

const TURN_RATE = 6;
const MOVE_THRESHOLD = 0.05;

interface Facing { heading: number; target: number; anchorX: number; anchorY: number; x: number; y: number }

const turns = (kind: Kind): boolean => BALANCE.kinds[kind].speed > 0;

function wrap(angle: number): number {
  return Math.atan2(Math.sin(angle), Math.cos(angle));
}

export class Headings {
  private readonly facings = new Map<EntityId, Facing>();
  private readonly seen = new Set<EntityId>();

  update(entities: { id: EntityId; kind: Kind; x: number; y: number }[], dtMs: number): void {
    const maxTurn = (TURN_RATE * dtMs) / 1000;
    this.seen.clear();
    for (const e of entities) {
      if (!turns(e.kind)) continue;
      this.seen.add(e.id);
      const f = this.facings.get(e.id);
      if (!f) {
        this.facings.set(e.id, { heading: 0, target: 0, anchorX: e.x, anchorY: e.y, x: e.x, y: e.y });
        continue;
      }
      f.x = e.x;
      f.y = e.y;
      const dx = e.x - f.anchorX, dy = e.y - f.anchorY;
      if (Math.hypot(dx, dy) > MOVE_THRESHOLD) {
        f.target = Math.atan2(dy, dx);
        f.anchorX = e.x;
        f.anchorY = e.y;
      }
      const delta = wrap(f.target - f.heading);
      f.heading = Math.abs(delta) <= maxTurn ? f.target : wrap(f.heading + Math.sign(delta) * maxTurn);
    }
    for (const id of this.facings.keys()) if (!this.seen.has(id)) this.facings.delete(id);
  }

  aim(id: EntityId, towardX: number, towardY: number): void {
    const f = this.facings.get(id);
    if (!f) return;
    const dx = towardX - f.x, dy = towardY - f.y;
    if (dx === 0 && dy === 0) return;
    f.heading = f.target = Math.atan2(dy, dx);
  }

  get(id: EntityId): number {
    return this.facings.get(id)?.heading ?? 0;
  }
}
