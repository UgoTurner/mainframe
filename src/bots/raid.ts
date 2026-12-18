import { BALANCE } from '../sim/balance';
import { cellIndex } from '../sim/map';
import { chainCells, gapToHull } from '../sim/pipeline';
import { isWalkable } from '../sim/pathfinding';
import { centerOf, isCombatRobot } from '../sim/state';
import type { Command, Entity, GameState, PlayerId } from '../sim/types';
import { inBaseZone } from '../sim/zone';

const R = BALANCE.bots.raid;

export interface RaidMemory { targetId: PlayerId | null; stage: 'home' | 'gather' | 'assault'; gatherSince: number }

const dist = (e: Entity, x: number, y: number) => Math.hypot(e.x - x, e.y - y);
const ids = (units: Entity[]) => units.map(e => e.id);

function nearestRival(state: GameState, playerId: PlayerId): PlayerId | null {
  const me = state.players[playerId]!;
  let best: PlayerId | null = null, bestD = Infinity;
  for (const p of state.players) {
    if (p.id === playerId || !p.alive) continue;
    const d = Math.hypot(p.baseX - me.baseX, p.baseY - me.baseY);
    if (d < bestD) { best = p.id; bestD = d; }
  }
  return best;
}

// The socket cell itself is occupied: a move there would leave the first robot short of its goal.
function besideSocket(state: GameState, socket: Entity): { x: number; y: number } {
  const n = BALANCE.kinds.socket.footprint, sx = Math.floor(socket.x), sy = Math.floor(socket.y);
  for (let dy = -1; dy <= n; dy++) {
    for (let dx = -1; dx <= n; dx++) if (isWalkable(state, sx + dx, sy + dy)) return { x: sx + dx + 0.5, y: sy + dy + 0.5 };
  }
  return centerOf(socket);
}

export function raid(state: GameState, playerId: PlayerId, memory: RaidMemory): Command[] {
  const me = state.players[playerId];
  if (!me || state.stormActive) return [];
  const mine = [...state.entities.values()].filter(e => e.owner === playerId);
  const combat = mine.filter(e => isCombatRobot(e.kind));

  if (memory.stage === 'home') {
    if (combat.length < R.minCombat) return [];
    memory.targetId = nearestRival(state, playerId);
    if (memory.targetId === null) return [];
    memory.stage = 'gather';
    memory.gatherSince = state.tick;
  }

  const target = memory.targetId === null ? undefined : state.players[memory.targetId];
  const mainframe = target?.alive ? state.entities.get(target.mainframeId) : undefined;
  if (!target || !mainframe || combat.length < R.retreatBelow) {
    const home = state.entities.get(me.socketId);
    const away = combat.filter(e => !inBaseZone(me, e.x, e.y));
    memory.targetId = null;
    memory.stage = 'home';
    if (!home || away.length === 0) return [];
    const p = besideSocket(state, home);
    return [{ type: 'move', ids: ids(away), x: p.x, y: p.y }];
  }

  const s = centerOf(mainframe);
  const toHome = Math.hypot(me.baseX - s.x, me.baseY - s.y) || 1;
  const gx = s.x + ((me.baseX - s.x) / toHome) * R.gatherOffset, gy = s.y + ((me.baseY - s.y) / toHome) * R.gatherOffset;
  const atG = (e: Entity) => dist(e, gx, gy) <= R.gatherRadius;
  const cmds: Command[] = [];

  if (memory.stage === 'gather') {
    const late = combat.filter(e => e.order === null && !atG(e));
    if (late.length > 0) cmds.push({ type: 'move', ids: ids(late), x: gx, y: gy });
    const gathered = combat.filter(atG).length;
    if (gathered === combat.length || (state.tick - memory.gatherSince >= R.gatherTimeoutTicks && gathered >= R.retreatBelow)) memory.stage = 'assault';
    return cmds;
  }

  const atTarget = (e: Entity) => dist(e, s.x, s.y) <= R.assaultRadius;
  const late = combat.filter(e => e.order === null && !atG(e) && !atTarget(e));
  if (late.length > 0) cmds.push({ type: 'move', ids: ids(late), x: gx, y: gy });

  // Heavies are slower: soldiers leaving with them would reach the defences first and die alone.
  // A heavy already shooting a defence has arrived, even if the 3×3 mainframe keeps it past assaultRadius.
  const heavyOnTheWay = combat.some(e => e.kind === 'heavy' && !atTarget(e) && e.order?.type !== 'attack' && dist(e, s.x, s.y) <= R.gatherOffset + R.gatherRadius);
  const leaves = (e: Entity) => atTarget(e) || (atG(e) && (e.kind === 'heavy' || !heavyOnTheWay));
  // Combat robots only pick units on their own, so the defences must be designated.
  const free = combat.filter(e => e.order === null && leaves(e));
  const defence = nearestDefence(state, memory.targetId!, s.x, s.y);
  if (defence && free.length > 0) {
    const c = centerOf(defence);
    cmds.push({ type: 'target', ids: ids(free), targetId: defence.id, x: c.x, y: c.y });
  } else if (!defence && free.length > 0) {
    cmds.push({ type: 'target', ids: ids(free), targetId: mainframe.id, x: s.x, y: s.y });
  }
  return cmds;
}

function nearestDefence(state: GameState, owner: PlayerId, x: number, y: number): Entity | null {
  let best: Entity | null = null, bestD = Infinity;
  for (const e of state.entities.values()) {
    if (e.owner !== owner || (e.kind !== 'turret' && e.kind !== 'barricade')) continue;
    const c = centerOf(e);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d > R.assaultRadius) continue;
    if (d < bestD || (d === bestD && best !== null && e.id < best.id)) { best = e; bestD = d; }
  }
  return best;
}

const C = BALANCE.bots.cut;

// The finished segment of the rival line nearest the hull, for the rival closest to escaping ahead of us.
function frontSegment(state: GameState, playerId: PlayerId): Entity | null {
  const me = state.players[playerId]!;
  let leader: PlayerId | null = null;
  for (const p of state.players) {
    if (p.id === playerId || !p.alive || p.pipeLinked === 0 || p.pipeGap >= me.pipeGap) continue;
    if (leader === null || p.pipeGap < state.players[leader]!.pipeGap) leader = p.id;
  }
  if (leader === null) return null;
  const relay = state.entities.get(state.players[leader]!.socketId);
  if (!relay) return null;
  const chain = chainCells(state.map, state.entities.values(), leader, relay, true);
  let best: Entity | null = null, bestGap = Infinity;
  for (const e of state.entities.values()) {
    if (e.kind !== 'pipeline' || e.owner !== leader || !chain.has(cellIndex(state.map, e.x, e.y))) continue;
    const gap = gapToHull(state.map, e.x, e.y);
    if (gap < bestGap) { best = e; bestGap = gap; }
  }
  return best;
}

// Between raids, idle warbots go and cut the line of a rival about to escape.
export function cutLine(state: GameState, playerId: PlayerId, memory: RaidMemory): Command[] {
  const me = state.players[playerId];
  if (!me || state.stormActive || memory.stage !== 'home') return [];
  const combat = [...state.entities.values()].filter(e => e.owner === playerId && isCombatRobot(e.kind));
  if (combat.length < C.minCombat) return [];
  const target = frontSegment(state, playerId);
  if (!target) return [];
  const busy = combat.filter(e => e.order?.type === 'attack' && state.entities.get(e.order.targetId)?.kind === 'pipeline').length;
  const free = combat.filter(e => e.order === null).slice(0, Math.max(0, C.squad - busy));
  return free.length > 0 ? [{ type: 'target', ids: ids(free), targetId: target.id, x: target.x + 0.5, y: target.y + 0.5 }] : [];
}
