import { BALANCE, pipeSpan, pipelineBuildTicks } from '../balance';
import { cellIndex } from '../map';
import { centerOf, isBuilding } from '../state';
import { moveToward } from './movement';
import { chainCells, touchesChain } from '../pipeline';
import type { Entity, GameState } from '../types';

function distanceToFootprint(w: Entity, b: { x: number; y: number }, n: number): number {
  const dx = Math.max(b.x - w.x, 0, w.x - (b.x + n));
  const dy = Math.max(b.y - w.y, 0, w.y - (b.y + n));
  return Math.hypot(dx, dy);
}

// The middle cell of the pipe a segment belongs to: the straight run of own segments between the two junctions around it.
function pipeMiddle(state: GameState, b: Entity): { x: number; y: number } {
  const span = pipeSpan(state.map.lineGap), { map } = state;
  const own = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= map.size || y >= map.size) return false;
    const e = state.entities.get(state.occupancy[cellIndex(map, x, y)]!);
    return e?.kind === 'pipeline' && e.owner === b.owner;
  };
  const dx = own(b.x - 1, b.y) || own(b.x + 1, b.y) ? 1 : 0;
  const dy = dx === 0 && (own(b.x, b.y - 1) || own(b.x, b.y + 1)) ? 1 : 0;
  if (span <= 1 || dx + dy === 0) return b;
  const pipe = Math.floor((b.x + b.y) / span);
  const inPipe = (k: number): boolean => Math.floor((b.x + b.y + k) / span) === pipe && own(b.x + k * dx, b.y + k * dy);
  let lo = 0, hi = 0;
  while (inPipe(lo - 1)) lo--;
  while (inPipe(hi + 1)) hi++;
  const k = Math.floor((lo + hi) / 2);
  return { x: b.x + k * dx, y: b.y + k * dy };
}

export function canWorkOn(w: Entity, b: Entity): boolean {
  return b.kind === 'pipeline' ? w.kind === 'pipewelder' : w.kind === 'worker';
}

function needsWork(b: Entity): boolean {
  return b.buildProgress < 1 || b.hp < b.maxHp;
}

// The open pipeline sites another of the owner's pipewelders is already on.
export function sitesTaken(state: GameState, owner: number, except: ReadonlySet<number>): Set<number> {
  const taken = new Set<number>();
  for (const e of state.entities.values()) {
    if (e.owner === owner && e.kind === 'pipewelder' && !except.has(e.id) && e.order?.type === 'build') taken.add(e.order.targetId);
  }
  return taken;
}

// The nearest open pipeline site nobody is on, however far: a planned row is worked through to its end.
export function freeSite(state: GameState, w: Entity, taken: ReadonlySet<number>, accept: (b: Entity) => boolean = () => true): Entity | null {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const b of state.entities.values()) {
    if (b.owner !== w.owner || b.kind !== 'pipeline' || b.buildProgress >= 1 || taken.has(b.id) || !accept(b)) continue;
    const d = Math.hypot(b.x + 0.5 - w.x, b.y + 0.5 - w.y);
    if (d < bestD || (d === bestD && best && b.id < best.id)) { best = b; bestD = d; }
  }
  return best;
}

function joinedSite(state: GameState, w: Entity, taken: ReadonlySet<number>): Entity | null {
  const relay = state.entities.get(state.players[w.owner]?.socketId ?? 0);
  if (!relay) return null;
  const chain = chainCells(state.map, state.entities.values(), w.owner, relay, true);
  return freeSite(state, w, taken, (b) => touchesChain(state.map, chain, relay, b.x, b.y));
}

// Chains placements made in a row: a later placement overwrote the worker's order on the earlier one.
function nextUnfinished(state: GameState, w: Entity): void {
  if (w.kind === 'pipewelder') {
    // A site joined to the finished line first: past a cut, the next segments count for nothing until the hole is filled.
    const taken = sitesTaken(state, w.owner, new Set([w.id]));
    const site = joinedSite(state, w, taken) ?? freeSite(state, w, taken) ?? freeSite(state, w, new Set());
    if (site) w.order = { type: 'build', targetId: site.id };
    return;
  }
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const b of state.entities.values()) {
    if (b.owner !== w.owner || !isBuilding(b.kind) || b.buildProgress >= 1 || !canWorkOn(w, b)) continue;
    const c = centerOf(b);
    const d = Math.hypot(c.x - w.x, c.y - w.y);
    if (d <= BALANCE.autoRepairRadius && d < bestD) { best = b; bestD = d; }
  }
  if (best) w.order = { type: 'build', targetId: best.id };
}

function work(state: GameState, w: Entity): void {
  if (w.order?.type !== 'build') return;
  const b = state.entities.get(w.order.targetId);
  if (!b || b.owner !== w.owner || !isBuilding(b.kind) || !canWorkOn(w, b)) { w.order = null; w.path = null; return; }
  if (!needsWork(b)) { w.order = null; w.path = null; nextUnfinished(state, w); return; }
  // A pipewelder welds a whole pipe from its middle, so it walks once per pipe, not once per cell.
  const post = b.kind === 'pipeline' ? pipeMiddle(state, b) : b;
  const n = BALANCE.kinds[b.kind].footprint;
  if (distanceToFootprint(w, post, n) > BALANCE.workReach) {
    moveToward(state, w, post.x + n / 2, post.y + n / 2, 0);
    if (w.path === null) w.order = null;
    return;
  }
  w.path = null;
  if (b.buildProgress < 1) {
    const ticks = b.kind === 'pipeline' ? pipelineBuildTicks(state.map.lineGap) : BALANCE.kinds[b.kind].buildTicks;
    b.buildProgress = Math.min(1, b.buildProgress + 1 / ticks);
    b.hp = b.buildProgress >= 1 ? b.maxHp : b.maxHp * (BALANCE.buildStartHpRatio + (1 - BALANCE.buildStartHpRatio) * b.buildProgress);
  } else {
    b.hp = Math.min(b.maxHp, b.hp + BALANCE.repairRate / BALANCE.tickRate);
  }
  if (!needsWork(b)) { w.order = null; nextUnfinished(state, w); }
}

function autoRepair(state: GameState, w: Entity): void {
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const b of state.entities.values()) {
    if (b.owner !== w.owner || !isBuilding(b.kind) || b.buildProgress < 1 || b.hp >= b.maxHp || !canWorkOn(w, b)) continue;
    const c = centerOf(b);
    const d = Math.hypot(c.x - w.x, c.y - w.y);
    if (d <= BALANCE.autoRepairRadius && d < bestD) { best = b; bestD = d; }
  }
  if (best) w.order = { type: 'build', targetId: best.id };
}

export function constructionSystem(state: GameState): void {
  for (const w of state.entities.values()) {
    if (w.kind !== 'worker' && w.kind !== 'pipewelder') continue;
    if (w.order === null) autoRepair(state, w);
    work(state, w);
  }
}
