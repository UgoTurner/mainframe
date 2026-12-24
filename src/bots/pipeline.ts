import { BALANCE, maxOpenPipeCells, pipeCellCost } from '../sim/balance';
import { cellIndex } from '../sim/map';
import { chainCells, gapToHull, inDisc } from '../sim/pipeline';
import { footprintCells, isFreeCell } from '../sim/state';
import type { Command, Entity, GameState, PlayerId } from '../sim/types';
import { inBaseZone } from '../sim/zone';

const WELDERS = 2;
// The zone radius never exceeds baseRadius by more than 20 %: a cheap distance test spares most zone checks.
const ZONE_REACH = BALANCE.baseRadius * 1.2 + 1;
// A search that found no route is not repeated until a building appears or disappears.
const deadEnds = new WeakMap<GameState, Map<PlayerId, number>>();
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function nearBarricade(state: GameState, cx: number, cy: number): boolean {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = cx + dx, y = cy + dy;
    if (x < 0 || y < 0 || x >= state.map.size || y >= state.map.size) continue;
    const id = state.occupancy[cellIndex(state.map, x, y)];
    if (id && state.entities.get(id)?.kind === 'barricade') return true;
  }
  return false;
}

// Shortest side-connected route from the attached line to the hull; own orphan segments count as already laid.
function route(state: GameState, playerId: PlayerId, relay: Entity, chain: Set<number>, own: Map<number, Entity>): number[] | null {
  const { map } = state, size = map.size;
  const rivals = state.players.filter(p => p.alive && p.id !== playerId);
  const prev = new Int32Array(size * size).fill(-2);
  const queue: number[] = [];
  for (const i of chain) { prev[i] = -1; queue.push(i); }
  for (const c of footprintCells('socket', relay.x, relay.y)) { const i = cellIndex(map, c.cx, c.cy); prev[i] = -1; queue.push(i); }
  const open = (x: number, y: number, i: number): boolean => {
    if (own.has(i)) return true;
    return isFreeCell(state, x, y) && inDisc(map, x, y) && !nearBarricade(state, x, y)
      && !rivals.some(p => Math.hypot(x + 0.5 - p.baseX, y + 0.5 - p.baseY) <= ZONE_REACH && inBaseZone(p, x + 0.5, y + 0.5));
  };
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]!, cx = i % size, cy = Math.floor(i / size);
    if (gapToHull(map, cx, cy) === 0) {
      const path: number[] = [];
      for (let j = i; prev[j] !== -1; j = prev[j]!) path.push(j);
      return path.reverse();
    }
    for (const [dx, dy] of SIDES) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= size || y >= size) continue;
      const j = cellIndex(map, x, y);
      if (prev[j] !== -2 || !open(x, y, j)) continue;
      prev[j] = i; queue.push(j);
    }
  }
  return null;
}

// spent: what the other orders of this think already committed, so the sim never refuses a segment for its cost.
export function layPipeline(state: GameState, playerId: PlayerId, spent = { materials: 0, electricity: 0 }): Command[] {
  const p = state.players[playerId];
  if (!p?.alive || state.stormActive) return [];
  const relay = state.entities.get(p.socketId), mainframe = state.entities.get(p.mainframeId);
  if (!relay) return [];
  const cmds: Command[] = [];
  const mine = [...state.entities.values()].filter(e => e.owner === playerId);
  const welders = mine.filter(e => e.kind === 'pipewelder');
  const queued = mine.reduce((n, e) => n + e.queue.filter(q => q.kind === 'pipewelder').length, 0);
  let materials = p.materials - spent.materials;
  if (mainframe && mainframe.queue.length === 0 && welders.length + queued < WELDERS && p.electricity - spent.electricity >= BALANCE.kinds.pipewelder.cost.electricity) {
    cmds.push({ type: 'produce', buildingId: mainframe.id, kind: 'pipewelder' });
  }

  const own = new Map(mine.filter(e => e.kind === 'pipeline').map(e => [cellIndex(state.map, e.x, e.y), e]));
  const sites = [...own.values()].filter(e => e.buildProgress < 1);
  // Idle pipewelders go to the nearest open site; the construction system then chains along the line.
  for (const l of welders) {
    if (l.order !== null || sites.length === 0) continue;
    const site = sites.reduce((a, b) => (Math.hypot(b.x - l.x, b.y - l.y) < Math.hypot(a.x - l.x, a.y - l.y) ? b : a));
    cmds.push({ type: 'target', ids: [l.id], targetId: site.id, x: site.x + 0.5, y: site.y + 0.5 });
  }

  const dead = deadEnds.get(state) ?? new Map<PlayerId, number>();
  deadEnds.set(state, dead);
  if (dead.get(playerId) === state.gridVersion) return cmds;
  const chain = chainCells(state.map, state.entities.values(), playerId, relay, false);
  const path = route(state, playerId, relay, chain, own);
  if (!path) { dead.set(playerId, state.gridVersion); return cmds; }
  let room = maxOpenPipeCells(state.map.lineGap) - sites.length;
  const cost = pipeCellCost(state.map.lineGap);
  for (const i of path) {
    if (own.has(i)) continue;
    if (room <= 0 || materials < cost) break;
    cmds.push({ type: 'build', ids: [], kind: 'pipeline', x: i % state.map.size, y: Math.floor(i / state.map.size) });
    room--; materials -= cost;
  }
  return cmds;
}
