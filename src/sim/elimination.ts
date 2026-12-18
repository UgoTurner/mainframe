import { isHuman, removeEntity } from './state';
import type { GameState, PlayerState } from './types';

// Everything the player owned leaves the map: an indestructible neutral leftover could wall off the Mothership.
export function eliminate(state: GameState, p: PlayerState): void {
  if (!p.alive) return;
  p.alive = false;
  state.unplug.delete(p.id);
  state.flowFields.delete(p.id);
  state.events.push({ type: 'eliminated', playerId: p.id });
  const gone = new Set<number>();
  for (const e of [...state.entities.values()]) {
    const raider = isHuman(e.kind) && e.order?.type === 'unplug' && e.order.targetId === p.socketId;
    if (e.owner === p.id || raider) { gone.add(e.id); removeEntity(state, e.id); }
  }
  for (const e of state.entities.values()) {
    if (e.order && 'targetId' in e.order && gone.has(e.order.targetId)) { e.order = null; e.path = null; }
  }
  state.pendingSpawns = state.pendingSpawns.filter((s) => s.target !== p.id);
}
