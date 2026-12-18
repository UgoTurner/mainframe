import { cellIndex } from './map';
import { BALANCE } from './balance';
import type { Entity, FlowField, GameState, PlayerId } from './types';

export type { FlowField } from './types';

type Point = { x: number; y: number };

export function isWalkable(state: GameState, cx: number, cy: number): boolean {
  const size = state.map.size;
  if (cx < 0 || cy < 0 || cx >= size || cy >= size) return false;
  const i = cellIndex(state.map, cx, cy);
  return state.map.blocked[i] === 0 && state.occupancy[i] === 0;
}

export function clampCell(size: number, v: number): number {
  return Math.min(size - 1, Math.max(0, Math.floor(v)));
}

export function nearestCellWhere(state: GameState, cx: number, cy: number, accept: (cx: number, cy: number) => boolean): { cx: number; cy: number } | null {
  if (accept(cx, cy)) return { cx, cy };
  for (let r = 1; r < state.map.size; r++) {
    let best: { cx: number; cy: number } | null = null;
    let bestD = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !accept(cx + dx, cy + dy)) continue;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = { cx: cx + dx, cy: cy + dy }; }
      }
    }
    if (best) return best;
  }
  return null;
}

function nearestWalkable(state: GameState, cx: number, cy: number): { cx: number; cy: number } | null {
  return nearestCellWhere(state, cx, cy, (x, y) => isWalkable(state, x, y));
}

const NEIGHBOURS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
] as const;
const IMPASSABLE = -1;
const NDX = Int8Array.from(NEIGHBOURS, n => n[0]);
const NDY = Int8Array.from(NEIGHBOURS, n => n[1]);
const NCOST = Float64Array.from(NEIGHBOURS, n => n[2]);

const CLOSED = -2;
// Heuristic inflation that breaks ties toward the goal, so open ground does not expand a whole diamond of equal-f cells.
const HEURISTIC_WEIGHT = 1.001;

// A* working arrays, reused across calls; a cell's entries are valid only when stamp[cell] === gen, which replaces clearing.
const astar = {
  cells: 0, gen: 0,
  stamp: new Uint32Array(0), g: new Float64Array(0), f: new Float64Array(0),
  parent: new Int32Array(0), pos: new Int32Array(0), heap: new Int32Array(0),
};

function prepareAstar(cells: number): void {
  if (astar.cells !== cells) {
    astar.cells = cells; astar.gen = 0;
    astar.stamp = new Uint32Array(cells); astar.g = new Float64Array(cells); astar.f = new Float64Array(cells);
    astar.parent = new Int32Array(cells); astar.pos = new Int32Array(cells); astar.heap = new Int32Array(cells);
  }
  if (astar.gen === 0xffffffff) { astar.stamp.fill(0); astar.gen = 0; }
  astar.gen++;
}

export function findPath(state: GameState, fromX: number, fromY: number, toX: number, toY: number): Point[] | null {
  const size = state.map.size;
  const sx = Math.floor(fromX), sy = Math.floor(fromY);
  // Searched from the grid's edge: rings round a far off-grid point would sweep the whole map for nothing.
  const goal = nearestWalkable(state, clampCell(size, toX), clampCell(size, toY));
  if (!goal) return null;
  const exactGoal = isWalkable(state, Math.floor(toX), Math.floor(toY));
  const finish = (cells: Point[]): Point[] => {
    if (exactGoal && cells.length > 0) cells[cells.length - 1] = { x: toX, y: toY };
    return cells;
  };
  if (sx === goal.cx && sy === goal.cy) return finish([{ x: goal.cx + 0.5, y: goal.cy + 0.5 }]);

  prepareAstar(size * size);
  const { stamp, g, f, parent, pos, heap, gen } = astar;
  const gx = goal.cx, gy = goal.cy;
  const h = (cx: number, cy: number): number => {
    const dx = Math.abs(cx - gx), dy = Math.abs(cy - gy);
    return (Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy)) * HEURISTIC_WEIGHT;
  };

  const start = sy * size + sx;
  const goalIndex = gy * size + gx;
  stamp[start] = gen; g[start] = 0; parent[start] = -1; f[start] = h(sx, sy);
  heap[0] = start; pos[start] = 0;
  let len = 1, expanded = 0;
  while (len > 0) {
    const cur: number = heap[0]!;
    pos[cur] = CLOSED;
    len--;
    if (len > 0) { heap[0] = heap[len]!; pos[heap[0]] = 0; siftDown(heap, pos, f, len, 0); }
    if (cur === goalIndex) {
      const cells: Point[] = [];
      for (let i = cur; i !== start; i = parent[i]!) cells.push({ x: (i % size) + 0.5, y: Math.floor(i / size) + 0.5 });
      return finish(cells.reverse());
    }
    if (expanded === BALANCE.pathfinding.maxExpansions) return null;
    expanded++;
    const cx = cur % size, cy = (cur - cx) / size;
    for (let k = 0; k < 8; k++) {
      const dx = NDX[k]!, dy = NDY[k]!;
      const nx = cx + dx, ny = cy + dy;
      if (!isWalkable(state, nx, ny)) continue;
      if (dx !== 0 && dy !== 0 && (!isWalkable(state, nx, cy) || !isWalkable(state, cx, ny))) continue;
      const ni = ny * size + nx;
      const ng = g[cur]! + NCOST[k]!;
      if (stamp[ni] !== gen) {
        stamp[ni] = gen; g[ni] = ng; parent[ni] = cur; f[ni] = ng + h(nx, ny);
        heap[len] = ni; pos[ni] = len; len++;
        siftUp(heap, pos, f, len - 1);
      } else if (pos[ni] !== CLOSED && ng < g[ni]!) {
        g[ni] = ng; parent[ni] = cur; f[ni] = ng + h(nx, ny);
        siftUp(heap, pos, f, pos[ni]!);
      }
    }
  }
  return null;
}

export function planPath(state: GameState, e: Entity, x: number, y: number): void {
  e.path = findPath(state, e.x, e.y, x, y);
  e.pathVersion = state.gridVersion;
  e.pathGoalX = x; e.pathGoalY = y;
}

export function isPathStale(state: GameState, e: Entity, x: number = e.pathGoalX, y: number = e.pathGoalY): boolean {
  return e.pathVersion !== state.gridVersion || Math.floor(x) !== Math.floor(e.pathGoalX) || Math.floor(y) !== Math.floor(e.pathGoalY);
}

const UNBREAKABLE: ReadonlySet<string> = new Set(['mainframe', 'socket', 'deposit']);

function swap(heap: Int32Array, pos: Int32Array, a: number, b: number): void {
  const ia = heap[a]!, ib = heap[b]!;
  heap[a] = ib; heap[b] = ia; pos[ib] = a; pos[ia] = b;
}

function siftUp(heap: Int32Array, pos: Int32Array, dist: Float64Array, k: number): void {
  while (k > 0) {
    const p = (k - 1) >> 1;
    if (dist[heap[p]!]! <= dist[heap[k]!]!) return;
    swap(heap, pos, p, k); k = p;
  }
}

function siftDown(heap: Int32Array, pos: Int32Array, dist: Float64Array, len: number, k: number): void {
  for (;;) {
    const l = 2 * k + 1, r = l + 1;
    let m = k;
    if (l < len && dist[heap[l]!]! < dist[heap[m]!]!) m = l;
    if (r < len && dist[heap[r]!]! < dist[heap[m]!]!) m = r;
    if (m === k) return;
    swap(heap, pos, m, k); k = m;
  }
}

export const OUTSIDE_FIELD = -2;

type Window = { x0: number; y0: number; size: number };

// Kept square and inside the map: near an edge the window slides inward rather than shrinking.
export function fieldWindow(state: GameState, playerId: PlayerId): Window | null {
  const socket = state.entities.get(state.players[playerId]?.socketId ?? 0);
  if (!socket) return null;
  const r = BALANCE.flow.radius, mapSize = state.map.size;
  const size = Math.min(2 * r + 1, mapSize);
  const corner = (c: number): number => Math.min(mapSize - size, Math.max(0, Math.floor(c) - r));
  return { x0: corner(socket.x), y0: corner(socket.y), size };
}

function entryCosts(state: GameState, w: Window): Float64Array {
  const costs = new Float64Array(w.size * w.size);
  for (let ly = 0; ly < w.size; ly++) {
    for (let lx = 0; lx < w.size; lx++) {
      const li = ly * w.size + lx;
      const i = cellIndex(state.map, w.x0 + lx, w.y0 + ly);
      if (state.map.blocked[i]) { costs[li] = IMPASSABLE; continue; }
      const id = state.occupancy[i]!;
      if (id === 0) continue;
      const kind = state.entities.get(id)?.kind;
      costs[li] = kind === undefined || UNBREAKABLE.has(kind) ? IMPASSABLE : BALANCE.humanBuildingPathCost;
    }
  }
  return costs;
}

function buildFlowField(state: GameState, playerId: PlayerId): FlowField {
  const version = state.fieldVersions[playerId] ?? 0;
  const w = fieldWindow(state, playerId);
  const socket = state.entities.get(state.players[playerId]?.socketId ?? 0);
  if (!w || !socket) return { version, x0: 0, y0: 0, size: 0, next: new Int32Array(0) };
  const { x0, y0, size } = w;
  const cells = size * size;
  const next = new Int32Array(cells).fill(-1);
  const costs = entryCosts(state, w);
  const dist = new Float64Array(cells).fill(Infinity);
  const heap = new Int32Array(cells);
  const pos = new Int32Array(cells).fill(-1);
  const target = (Math.floor(socket.y) - y0) * size + (Math.floor(socket.x) - x0);
  dist[target] = 0;
  heap[0] = target; pos[target] = 0;
  let len = 1;
  while (len > 0) {
    const cur: number = heap[0]!;
    pos[cur] = -1;
    len--;
    if (len > 0) { heap[0] = heap[len]!; pos[heap[0]] = 0; siftDown(heap, pos, dist, len, 0); }
    const cx = cur % size, cy = (cur - cx) / size;
    const curMap = cellIndex(state.map, x0 + cx, y0 + cy);
    const base = dist[cur]! + (cur === target ? 0 : costs[cur]!);
    for (let k = 0; k < 8; k++) {
      const dx = NDX[k]!, dy = NDY[k]!;
      const nx = cx + dx, ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= size || ny >= size) continue;
      const ni = ny * size + nx;
      if (costs[ni] === IMPASSABLE) continue;
      if (dx !== 0 && dy !== 0 && (costs[cy * size + nx] !== 0 || costs[ny * size + cx] !== 0)) continue;
      const nd = base + NCOST[k]!;
      if (nd >= dist[ni]!) continue;
      const fresh = dist[ni] === Infinity;
      dist[ni] = nd;
      next[ni] = curMap;
      if (fresh) { heap[len] = ni; pos[ni] = len; len++; siftUp(heap, pos, dist, len - 1); }
      else siftUp(heap, pos, dist, pos[ni]!);
    }
  }
  return { version, x0, y0, size, next };
}

export function flowFieldFor(state: GameState, playerId: PlayerId): FlowField {
  const cached = state.flowFields.get(playerId);
  if (cached && cached.version === state.fieldVersions[playerId]) return cached;
  const field = buildFlowField(state, playerId);
  state.flowFields.set(playerId, field);
  return field;
}

export function flowNext(state: GameState, field: FlowField, cx: number, cy: number): number {
  const lx = cx - field.x0, ly = cy - field.y0;
  if (lx < 0 || ly < 0 || lx >= field.size || ly >= field.size) return OUTSIDE_FIELD;
  return field.next[ly * field.size + lx]!;
}
