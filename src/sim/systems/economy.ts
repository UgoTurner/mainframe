import { BALANCE } from '../balance';
import { moveToward } from './movement';
import { centerOf, isFreeCell, isRobot, removeEntity, spawnEntity } from '../state';
import type { Entity, GameState, Kind, PlayerId, PlayerState, RobotKind } from '../types';
import { inBaseZone, type ZoneBase } from '../zone';

export const MAX_QUEUE = 5;

export function canAfford(p: PlayerState, kind: Kind): boolean {
  const c = BALANCE.kinds[kind].cost;
  return p.electricity >= c.electricity && p.materials >= c.materials;
}

export function pay(p: PlayerState, kind: Kind): void {
  const c = BALANCE.kinds[kind].cost;
  p.electricity -= c.electricity;
  p.materials -= c.materials;
}

export function hasWorkshop(state: GameState, owner: PlayerId): boolean {
  for (const e of state.entities.values()) if (e.kind === 'workshop' && e.owner === owner && e.buildProgress >= 1) return true;
  return false;
}

export function canEverProduce(building: Entity, kind: RobotKind): boolean {
  if (building.kind === 'mainframe') return kind === 'worker' || kind === 'pipewelder';
  return building.kind === 'factory' && (kind === 'soldier' || kind === 'heavy');
}

export function canProduce(state: GameState, building: Entity, kind: RobotKind): boolean {
  if (!canEverProduce(building, kind)) return false;
  if (building.kind === 'mainframe') return kind !== 'pipewelder' || !state.stormActive;
  return building.buildProgress >= 1 && (kind !== 'heavy' || hasWorkshop(state, building.owner));
}

export function robotCount(state: GameState, owner: number): number {
  let n = 0;
  for (const e of state.entities.values()) {
    if (e.owner !== owner) continue;
    if (isRobot(e.kind)) n++;
    n += e.queue.length;
  }
  return n;
}

function countOf(state: GameState, owner: number, kind: RobotKind): number {
  let n = 0;
  for (const e of state.entities.values()) {
    if (e.owner !== owner) continue;
    if (e.kind === kind) n++;
    for (const q of e.queue) if (q.kind === kind) n++;
  }
  return n;
}

function underCap(state: GameState, owner: number, kind: RobotKind): boolean {
  if (kind === 'pipewelder' && countOf(state, owner, kind) >= BALANCE.pipeline.pipewelderCap) return false;
  return robotCount(state, owner) < BALANCE.robotCap;
}

export function enqueue(state: GameState, building: Entity, kind: RobotKind, announceDenial: boolean): void {
  const p = state.players[building.owner];
  if (!p || !canEverProduce(building, kind) || building.buildProgress < 1 || building.queue.length >= MAX_QUEUE) return;
  if (!canProduce(state, building, kind)) {
    if (announceDenial) state.events.push({ type: 'denied', playerId: p.id, reason: 'locked' });
    return;
  }
  if (!canAfford(p, kind)) {
    if (announceDenial) state.events.push({ type: 'denied', playerId: p.id, reason: 'cost' });
    return;
  }
  if (!underCap(state, p.id, kind)) {
    if (announceDenial) state.events.push({ type: 'denied', playerId: p.id, reason: 'cap' });
    return;
  }
  pay(p, kind);
  building.queue.push({ kind, ticksLeft: BALANCE.kinds[kind].buildTicks });
}

function nearestFreeCell(state: GameState, b: Entity): { cx: number; cy: number } | null {
  const taken = new Set<string>();
  for (const e of state.entities.values()) if (isRobot(e.kind)) taken.add(`${Math.floor(e.x)},${Math.floor(e.y)}`);
  const free = (cx: number, cy: number) => !taken.has(`${cx},${cy}`);
  // The camera looks north, so the south side (larger y) is the one the player sees; one cell out, clear of the wall and its roof.
  const southEdge = Math.floor(b.y) + BALANCE.kinds[b.kind].footprint + SPAWN_GAP;
  const south = (_: number, cy: number) => cy >= southEdge;
  // Only the first rings: further out, a south cell may lie past a wall the other sides do not have.
  return searchFreeCell(state, b, (cx, cy) => south(cx, cy) && free(cx, cy), SOUTH_RINGS)
    ?? searchFreeCell(state, b, free)
    ?? searchFreeCell(state, b, south)
    ?? searchFreeCell(state, b, () => true);
}

const SPAWN_GAP = 1;
const SOUTH_RINGS = 3;
const SEARCH_RINGS = 12;

function searchFreeCell(state: GameState, b: Entity, accept: (cx: number, cy: number) => boolean, rings = SEARCH_RINGS): { cx: number; cy: number } | null {
  const c = centerOf(b);
  const reach = BALANCE.kinds[b.kind].footprint / 2;
  let best: { cx: number; cy: number } | null = null;
  let bestD = Infinity;
  for (let r = 1; r <= rings && !best; r++) {
    for (let dy = -r - Math.ceil(reach); dy <= r + Math.ceil(reach); dy++) {
      for (let dx = -r - Math.ceil(reach); dx <= r + Math.ceil(reach); dx++) {
        const cx = Math.floor(c.x) + dx, cy = Math.floor(c.y) + dy;
        if (!isFreeCell(state, cx, cy) || !accept(cx, cy)) continue;
        const d = Math.hypot(cx + 0.5 - c.x, cy + 0.5 - c.y);
        if (d < reach + r && d < bestD) { best = { cx, cy }; bestD = d; }
      }
    }
  }
  return best;
}

function produceRobot(state: GameState, b: Entity, kind: RobotKind): boolean {
  const cell = nearestFreeCell(state, b);
  if (!cell) return false;
  const r = spawnEntity(state, kind, b.owner, cell.cx + 0.5, cell.cy + 0.5);
  if (b.rallyX >= 0) {
    r.order = { type: 'move', x: b.rallyX, y: b.rallyY };
    r.postX = b.rallyX; r.postY = b.rallyY;
  }
  return true;
}

function findNearestDeposit(state: GameState, base: ZoneBase): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const d of state.entities.values()) {
    if (d.kind !== 'deposit') continue;
    const c = centerOf(d);
    const dist = Math.hypot(c.x - base.baseX, c.y - base.baseY);
    if (inBaseZone(base, c.x, c.y) && dist < bestD) { best = d; bestD = dist; }
  }
  return best;
}

function harvest(state: GameState, w: Entity): void {
  if (w.order?.type !== 'harvest') return;
  let deposit = state.entities.get(w.order.targetId);
  if (deposit?.kind !== 'deposit') {
    const p = state.players[w.owner];
    deposit = p ? findNearestDeposit(state, p) ?? undefined : undefined;
    if (!deposit) { w.order = null; w.path = null; return; }
    w.order = { type: 'harvest', targetId: deposit.id };
    w.cooldown = 0;
  }
  const c = centerOf(deposit);
  if (!moveToward(state, w, c.x, c.y, BALANCE.harvest.reach)) return;
  if (w.cooldown > 0) { w.cooldown--; return; }
  const gain = Math.min(BALANCE.harvest.amount, deposit.amount);
  const p = state.players[w.owner];
  if (p) p.materials += gain;
  deposit.amount -= gain;
  w.cooldown = BALANCE.harvest.everyTicks;
  if (deposit.amount <= 0) removeEntity(state, deposit.id);
}

export function economySystem(state: GameState): void {
  const income: number[] = state.players.map(() => BALANCE.mainframeIncome);
  for (const e of state.entities.values()) {
    if (e.kind === 'generator' && e.buildProgress >= 1 && income[e.owner] !== undefined) income[e.owner]! += BALANCE.generatorIncome;
  }
  state.players.forEach((p, i) => {
    if (!p.alive) return;
    p.electricity += income[i]! / BALANCE.tickRate;
    p.materials += BALANCE.mainframeMaterialIncome / BALANCE.tickRate;
  });

  for (const e of [...state.entities.values()]) {
    if (!state.entities.has(e.id)) continue;
    if (e.kind === 'worker') harvest(state, e);
    if (e.kind === 'mainframe' || e.kind === 'factory') {
      const head = e.queue[0];
      if (head && state.players[e.owner]?.alive && (e.kind === 'mainframe' || e.buildProgress >= 1)) {
        if (head.ticksLeft > 0) head.ticksLeft--;
        // stays queued with ticksLeft 0 while no free cell is available
        if (head.ticksLeft <= 0 && produceRobot(state, e, head.kind)) e.queue.shift();
      }
      if (e.loop && e.queue.length === 0) enqueue(state, e, e.loop, false);
    }
  }
}
