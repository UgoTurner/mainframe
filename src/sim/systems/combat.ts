import { BALANCE, finalStrength } from '../balance';
import { centerOf, hasResearch, isBuilding, isCombatRobot, isHuman, isRobot, removeEntity } from '../state';
import { HUMANS, NEUTRAL } from '../types';
import type { Entity, GameState, PlayerId } from '../types';
import { eliminate } from '../elimination';
import { moveToward } from './movement';
import { inBaseZone } from '../zone';

const UNTARGETABLE = new Set(['deposit', 'socket', 'mothership']);

export function isHostileTarget(shooterOwner: PlayerId, t: Entity): boolean {
  if (UNTARGETABLE.has(t.kind)) return false;
  return t.owner !== NEUTRAL && t.owner !== shooterOwner;
}

export function damage(state: GameState, target: Entity, amount: number): void {
  if (target.kind === 'socket' || target.kind === 'mothership') return;
  if (target.kind === 'mainframe' && state.invincibleSocket) return;
  if (state.invincibleUnits && target.owner !== HUMANS) return;
  if (isRobot(target.kind) && hasResearch(state.players[target.owner], 'armor')) amount *= BALANCE.research.armor.factor;
  if (target.owner === HUMANS && state.phase === 'final') amount /= finalStrength(state.tick);
  target.hp -= amount;
  if (target.hp > 0) return;
  const owner = target.kind === 'mainframe' ? state.players[target.owner] : undefined;
  if (owner?.alive) eliminate(state, owner);
  else removeEntity(state, target.id);
  if (target.kind === 'pipeline') state.events.push({ type: 'pipelineCut', playerId: target.owner });
}

function distance(a: Entity, b: Entity): number {
  const ca = centerOf(a), cb = centerOf(b);
  return Math.hypot(ca.x - cb.x, ca.y - cb.y);
}

function nearestHostile(state: GameState, e: Entity, reach: number): Entity | null {
  const robotsAndTurretsOnly = e.kind === 'tireur' || e.kind === 'buggy';
  const owner = state.players[e.owner];
  const stormBound = state.stormActive && isCombatRobot(e.kind) && !!owner;
  // A rival's line is the race's only target outside the bases, so warbots cut it on their own; any unit in reach comes first.
  const cutsLines = isCombatRobot(e.kind);
  let best: Entity | null = null, bestD = reach, line: Entity | null = null, lineD = reach;
  for (const t of state.entities.values()) {
    if (!isHostileTarget(e.owner, t)) continue;
    if (stormBound && !inBaseZone(owner!, centerOf(t).x, centerOf(t).y)) continue;
    if (cutsLines && t.kind === 'pipeline') {
      const d = distance(e, t);
      if (d <= lineD) { line = t; lineD = d; }
      continue;
    }
    if (isBuilding(t.kind) && !(robotsAndTurretsOnly && t.kind === 'turret')) continue;
    const d = distance(e, t);
    if (d <= bestD) { best = t; bestD = d; }
  }
  return best ?? line;
}

export function fire(state: GameState, e: Entity, target: Entity): void {
  const k = BALANCE.kinds[e.kind];
  state.events.push({ type: 'shot', fromId: e.id, toId: target.id });
  const rate = e.kind === 'turret' && hasResearch(state.players[e.owner], 'turretRate') ? BALANCE.research.turretRate.factor : 1;
  e.cooldown = k.cooldown * rate;
  const factor = e.kind === 'heavy' && isBuilding(target.kind) ? BALANCE.heavyBuildingFactor : 1;
  const strength = e.owner === HUMANS && state.phase === 'final' ? finalStrength(state.tick) : 1;
  damage(state, target, k.damage * factor * strength);
}

export function tireurTarget(state: GameState, e: Entity): Entity | null {
  return nearestHostile(state, e, BALANCE.kinds.tireur.range);
}

function combatRobotTurn(state: GameState, e: Entity, acquireTick: boolean): void {
  const { range } = BALANCE.kinds[e.kind];
  if (e.order?.type === 'attack') {
    const ordered = state.entities.get(e.order.targetId);
    if (!ordered || !isHostileTarget(e.owner, ordered)) { e.order = null; e.path = null; }
  }
  if (e.order === null) {
    const target = acquireTick ? nearestHostile(state, e, range + BALANCE.combat.soldierEngageMargin) : null;
    if (target) e.order = { type: 'attack', targetId: target.id };
    else { moveToward(state, e, e.postX, e.postY, BALANCE.combat.returnArrival); return; }
  }
  if (e.order?.type !== 'attack') return;
  const target = state.entities.get(e.order.targetId);
  if (!target) return;
  if (distance(e, target) > range) {
    const c = centerOf(target);
    moveToward(state, e, c.x, c.y, range);
  } else if (e.cooldown <= 0) fire(state, e, target);
}

export function combatSystem(state: GameState): void {
  const acquireTick = state.tick % BALANCE.combat.reacquireTicks === 0;
  for (const e of [...state.entities.values()]) {
    if (!state.entities.has(e.id) || e.owner === NEUTRAL) continue;
    if (e.cooldown > 0 && (e.kind === 'turret' || isCombatRobot(e.kind) || isHuman(e.kind))) e.cooldown--;
    if (isCombatRobot(e.kind)) combatRobotTurn(state, e, acquireTick);
    else if ((e.kind === 'turret' && e.buildProgress >= 1) || e.kind === 'tireur' || e.kind === 'buggy') {
      if (!acquireTick || e.cooldown > 0) continue;
      const boost = e.kind === 'turret' && hasResearch(state.players[e.owner], 'turretRange') ? BALANCE.research.turretRange.factor : 1;
      const target = nearestHostile(state, e, BALANCE.kinds[e.kind].range * boost);
      if (target) fire(state, e, target);
    }
  }
}
