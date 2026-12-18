import { BALANCE } from '../balance';
import { eliminate } from '../elimination';
import { centerOf } from '../state';
import type { Entity, GameState, PlayerState } from '../types';

const inReach = (e: Entity, socket: Entity): boolean => {
  const c = centerOf(socket);
  return Math.hypot(e.x - c.x, e.y - c.y) <= BALANCE.unplugReach;
};

const canChannel = (e: Entity, socket: Entity): boolean =>
  e.kind === 'pillard'
  || (e.kind === 'saboteur' && e.owner !== socket.owner && e.order?.type === 'unplug' && e.order.targetId === socket.id);

function channel(state: GameState, p: PlayerState): void {
  const socket = state.entities.get(p.socketId);
  if (!socket) return;
  const current = state.unplug.get(p.id);
  if (current) {
    const by = state.entities.get(current.byId);
    if (state.invincibleSocket || !by || !inReach(by, socket) || !canChannel(by, socket)) {
      state.unplug.delete(p.id);
      state.events.push({ type: 'unplugStop', playerId: p.id });
      return;
    }
    current.ticks++;
    if (current.ticks >= BALANCE.unplugTicks) eliminate(state, p);
    return;
  }
  if (state.invincibleSocket) return;
  for (const e of state.entities.values()) {
    if (!canChannel(e, socket) || !inReach(e, socket)) continue;
    state.unplug.set(p.id, { byId: e.id, ticks: 0 });
    state.events.push({ type: 'unplugStart', playerId: p.id });
    return;
  }
}

export function unplugSystem(state: GameState): void {
  for (const p of state.players) if (p.alive) channel(state, p);
}
