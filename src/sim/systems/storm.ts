import { BALANCE } from '../balance';
import { planPath } from '../pathfinding';
import { isRobot } from '../state';
import { inBaseZone, zonePoint } from '../zone';
import type { GameState } from '../types';

export function liftStorm(state: GameState): void {
  if (!state.stormActive) return;
  state.stormActive = false;
  state.events.push({ type: 'stormLifted' });
}

function recallRobots(state: GameState): void {
  for (const e of state.entities.values()) {
    if (!isRobot(e.kind)) continue;
    const p = state.players[e.owner];
    if (!p?.alive || inBaseZone(p, e.x, e.y)) continue;
    const { x: gx, y: gy } = zonePoint(p, Math.atan2(e.y - p.baseY, e.x - p.baseX), BALANCE.storm.recallMargin);
    e.order = { type: 'move', x: gx, y: gy };
    e.postX = gx; e.postY = gy;
    planPath(state, e, gx, gy);
  }
}

export function stormSystem(state: GameState): void {
  if (!state.stormActive) return;
  const next = state.tick + 1;
  if (next === BALANCE.storm.warnAtTick) state.events.push({ type: 'stormWarning' });
  if (next >= BALANCE.storm.liftAtTick) { liftStorm(state); return; }
  if (state.tick % BALANCE.storm.recallEveryTicks === 0) recallRobots(state);
}
