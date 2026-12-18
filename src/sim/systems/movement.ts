import { BALANCE } from '../balance';
import { cellIndex } from '../map';
import { centerOf, isBuilding, isHuman } from '../state';
import { OUTSIDE_FIELD, flowFieldFor, flowNext, isPathStale, planPath } from '../pathfinding';
import type { Entity, GameState } from '../types';
import { fire, tireurTarget } from './combat';
import { belierTurn, buggyDrop } from './vehicles';

export function moveToward(state: GameState, e: Entity, x: number, y: number, stopWithin: number): boolean {
  if (Math.hypot(x - e.x, y - e.y) <= stopWithin) return true;
  if (isPathStale(state, e, x, y)) planPath(state, e, x, y);
  if (!e.path) return false;

  let budget = BALANCE.kinds[e.kind].speed / BALANCE.tickRate;
  while (budget > 0 && e.path.length > 0) {
    const wp = e.path[0]!;
    const d = Math.hypot(wp.x - e.x, wp.y - e.y);
    if (d <= budget) {
      e.x = wp.x; e.y = wp.y;
      budget -= d;
      e.path.shift();
    } else {
      e.x += ((wp.x - e.x) / d) * budget;
      e.y += ((wp.y - e.y) / d) * budget;
      budget = 0;
    }
  }
  return Math.hypot(x - e.x, y - e.y) <= stopWithin || e.path.length === 0;
}

const ARRIVAL_RADIUS = 0.1;

function humanTurn(state: GameState, e: Entity): void {
  if (e.order?.type !== 'unplug') return;
  const socket = state.entities.get(e.order.targetId);
  if (!socket) return;
  if (e.kind === 'tireur' && tireurTarget(state, e)) return;
  const goal = centerOf(socket);
  const size = state.map.size;
  const field = flowFieldFor(state, socket.owner);
  const target = cellIndex(state.map, Math.floor(socket.x), Math.floor(socket.y));
  let budget = BALANCE.kinds[e.kind].speed / BALANCE.tickRate;
  while (budget > 0) {
    const toGoal = Math.hypot(goal.x - e.x, goal.y - e.y);
    if (toGoal <= BALANCE.unplugReach) return;
    const next = flowNext(state, field, Math.floor(e.x), Math.floor(e.y));
    if (next === OUTSIDE_FIELD) { moveToward(state, e, goal.x, goal.y, BALANCE.unplugReach); return; }
    if (next === -1) return;
    if (next === target) {
      const d = Math.min(budget, toGoal - BALANCE.unplugReach);
      e.x += ((goal.x - e.x) / toGoal) * d;
      e.y += ((goal.y - e.y) / toGoal) * d;
      return;
    }
    const blocker = state.entities.get(state.occupancy[next]!);
    if (blocker) {
      if (e.cooldown <= 0) fire(state, e, blocker);
      return;
    }
    const wx = (next % size) + 0.5, wy = Math.floor(next / size) + 0.5;
    const d = Math.hypot(wx - e.x, wy - e.y);
    if (d <= budget) { e.x = wx; e.y = wy; budget -= d; }
    else { e.x += ((wx - e.x) / d) * budget; e.y += ((wy - e.y) / d) * budget; budget = 0; }
  }
}

function saboteurTurn(state: GameState, e: Entity): void {
  if (e.order?.type !== 'unplug') return;
  const socket = state.entities.get(e.order.targetId);
  if (!socket || !state.players[socket.owner]?.alive || socket.owner === e.owner) { e.order = null; e.path = null; return; }
  const goal = centerOf(socket);
  moveToward(state, e, goal.x, goal.y, BALANCE.unplugReach);
}

export function movementSystem(state: GameState): void {
  for (const e of state.entities.values()) {
    if (isHuman(e.kind)) {
      if (e.kind === 'belier') belierTurn(state, e);
      if (e.kind !== 'belier' || e.aimId === -1) humanTurn(state, e);
      if (e.kind === 'buggy') buggyDrop(state, e);
      continue;
    }
    if (e.kind === 'saboteur' && e.order?.type === 'unplug') { saboteurTurn(state, e); continue; }
    if (isBuilding(e.kind) || e.order?.type !== 'move') continue;
    const arrived = moveToward(state, e, e.order.x, e.order.y, ARRIVAL_RADIUS);
    if (arrived || (e.path === null && !isPathStale(state, e))) {
      e.order = null;
      e.path = null;
    }
  }
}
