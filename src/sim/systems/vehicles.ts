import { BALANCE } from '../balance';
import { isPathStale, planPath } from '../pathfinding';
import { centerOf, isBuilding, spawnEntity } from '../state';
import { HUMANS } from '../types';
import type { Entity, EntityId, GameState, PlayerId } from '../types';
import { fire } from './combat';
import { moveToward } from './movement';
import { humansTargeting } from './waves';

export function buggyDrop(state: GameState, e: Entity): void {
  if (e.cargo <= 0 || e.order?.type !== 'unplug') return;
  const socketId = e.order.targetId;
  const socket = state.entities.get(socketId);
  if (!socket) return;
  const c = centerOf(socket);
  if (Math.hypot(c.x - e.x, c.y - e.y) > BALANCE.buggy.dropDistance) return;
  const count = Math.min(e.cargo, BALANCE.humanCapPerBase - humansTargeting(state, socketId));
  for (let i = 0; i < count; i++) spawnEntity(state, 'pillard', HUMANS, e.x, e.y).order = { type: 'unplug', targetId: socketId };
  e.cargo = 0;
}

const isAim = (state: GameState, id: EntityId, owner: PlayerId): boolean => {
  const b = id > 0 ? state.entities.get(id) : undefined;
  return !!b && b.owner === owner && isBuilding(b.kind);
};

function pickAim(state: GameState, e: Entity, owner: PlayerId): EntityId {
  let defence: EntityId = -1, defenceD = Infinity, other: EntityId = -1, otherD = Infinity;
  for (const b of state.entities.values()) {
    if (b.owner !== owner || !isBuilding(b.kind) || b.kind === 'mainframe' || b.kind === 'socket') continue;
    const c = centerOf(b);
    const d = Math.hypot(c.x - e.x, c.y - e.y);
    if (b.kind === 'barricade' || b.kind === 'turret') { if (d < defenceD) { defence = b.id; defenceD = d; } }
    else if (d < otherD) { other = b.id; otherD = d; }
  }
  return defence !== -1 ? defence : other;
}

export function belierTurn(state: GameState, e: Entity): void {
  if (e.aimId === -1 || e.order?.type !== 'unplug') return;
  const socket = state.entities.get(e.order.targetId);
  if (!socket) return;
  if (state.tick % BALANCE.combat.reacquireTicks === 0 && !isAim(state, e.aimId, socket.owner)) e.aimId = pickAim(state, e, socket.owner);
  if (!isAim(state, e.aimId, socket.owner)) return;
  const aim = state.entities.get(e.aimId)!;
  const k = BALANCE.kinds;
  const reach = k.belier.range + k[aim.kind].footprint / 2;
  const c = centerOf(aim);
  if (Math.hypot(c.x - e.x, c.y - e.y) <= reach) {
    if (e.cooldown <= 0) fire(state, e, aim);
    return;
  }
  if (isPathStale(state, e, c.x, c.y)) planPath(state, e, c.x, c.y);
  const end = e.path?.[e.path.length - 1] ?? e;
  if (!e.path || Math.hypot(c.x - end.x, c.y - end.y) > reach) { e.aimId = -1; e.path = null; return; }
  moveToward(state, e, c.x, c.y, reach);
}
