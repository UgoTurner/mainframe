import { BALANCE } from './balance';
import { nextRandom } from './rng';
import type { GameMap } from './types';

const RUIN_CLEAR_RADIUS = 16;
const CELLS_PER_CLUSTER = 600;

export function cellIndex(map: GameMap, cx: number, cy: number): number {
  return cy * map.size + cx;
}

export function hullRect(map: { size: number }): { x0: number; y0: number; size: number } {
  const size = BALANCE.mothership.footprint;
  const x0 = Math.floor(map.size / 2 - size / 2);
  return { x0, y0: x0, size };
}

export function gapToHull(map: GameMap, cx: number, cy: number): number {
  return map.hullGap[cy * map.size + cx]!;
}

// Segments join by their sides only, so the line's length is this Manhattan gap, not the straight distance.
function gapToRect(map: { size: number }, cx: number, cy: number): number {
  const h = hullRect(map);
  const dx = Math.max(h.x0 - cx, 0, cx - (h.x0 + h.size - 1));
  const dy = Math.max(h.y0 - cy, 0, cy - (h.y0 + h.size - 1));
  return Math.max(0, dx + dy - 1);
}

// Top-left cell of the relay: on the Mothership's side of the mainframe, so the line starts toward the hull.
export function relayOrigin(mapSize: number, base: { x: number; y: number }): { x: number; y: number } {
  const toCentre = Math.atan2(mapSize / 2 - base.y, mapSize / 2 - base.x);
  return {
    x: Math.round(base.x + Math.cos(toCentre) * BALANCE.socketOffset) - 1,
    y: Math.round(base.y + Math.sin(toCentre) * BALANCE.socketOffset) - 1,
  };
}

function relayCells(mapSize: number, base: { x: number; y: number }): { x: number; y: number }[] {
  const r = relayOrigin(mapSize, base), n = BALANCE.kinds.socket.footprint, cells: { x: number; y: number }[] = [];
  for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) cells.push({ x: r.x + dx, y: r.y + dy });
  return cells;
}

export function relayGap(map: GameMap, base: { x: number; y: number }): number {
  return Math.min(...relayCells(map.size, base).map(c => gapToHull(map, c.x, c.y)));
}

function relayGapToRect(mapSize: number, base: { x: number; y: number }): number {
  return Math.min(...relayCells(mapSize, base).map(c => gapToRect({ size: mapSize }, c.x, c.y)));
}

// A staircase of cells from the hull toward the relay, stopping maxLineGap segments short of it.
function armCells(mapSize: number, base: { x: number; y: number }): { x: number; y: number }[] {
  const h = hullRect({ size: mapSize });
  const to = relayCells(mapSize, base).reduce((a, b) => (gapToRect({ size: mapSize }, b.x, b.y) < gapToRect({ size: mapSize }, a.x, a.y) ? b : a));
  let x = Math.min(Math.max(to.x, h.x0), h.x0 + h.size - 1), y = Math.min(Math.max(to.y, h.y0), h.y0 + h.size - 1);
  const dx = to.x - x, dy = to.y - y, steps = Math.abs(dx) + Math.abs(dy);
  const cells: { x: number; y: number }[] = [];
  for (let n = 1, sx = 0; n <= steps - 1 - BALANCE.pipeline.maxLineGap; n++) {
    if (Math.round((n * Math.abs(dx)) / steps) > sx) { x += Math.sign(dx); sx++; } else y += Math.sign(dy);
    cells.push({ x, y });
  }
  return cells;
}

function hullGaps(size: number, arms: Uint8Array): Uint16Array {
  const FAR = 0xffff, dist = new Uint16Array(size * size).fill(FAR), queue = new Int32Array(size * size), h = hullRect({ size });
  let tail = 0;
  for (let i = 0; i < dist.length; i++) {
    const x = i % size, y = Math.floor(i / size);
    if (arms[i] || (x >= h.x0 && y >= h.y0 && x < h.x0 + h.size && y < h.y0 + h.size)) { dist[i] = 0; queue[tail++] = i; }
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head]!, x = i % size, d = dist[i]! + 1;
    if (x > 0 && dist[i - 1] === FAR) { dist[i - 1] = d; queue[tail++] = i - 1; }
    if (x < size - 1 && dist[i + 1] === FAR) { dist[i + 1] = d; queue[tail++] = i + 1; }
    if (i >= size && dist[i - size] === FAR) { dist[i - size] = d; queue[tail++] = i - size; }
    if (i < dist.length - size && dist[i + size] === FAR) { dist[i + size] = d; queue[tail++] = i + size; }
  }
  // The cell touching the hull is the last segment: it has no gap left.
  return dist.map(d => Math.max(0, d - 1));
}

// A seat off the axes is pushed out until its line is as long as the longest one at `ring`: every player lays the same number of segments.
function seatRadii(ring: number, playerCount: number): number[] {
  const probe = 2 * 1000; // any even size: gaps only depend on positions relative to an integer centre
  const sector = (2 * Math.PI) / playerCount;
  const at = (i: number, r: number) => ({ x: Math.round(probe / 2 + r * Math.cos(i * sector)), y: Math.round(probe / 2 + r * Math.sin(i * sector)) });
  const seats = Array.from({ length: playerCount }, (_, i) => i);
  const target = Math.max(...seats.map(i => relayGapToRect(probe, at(i, ring))));
  return seats.map(i => {
    let r = ring;
    while (relayGapToRect(probe, at(i, r)) < target) r += 0.5;
    return r;
  });
}

export function generateMap(seed: number, playerCount: number): GameMap {
  const ring = playerCount === 1 ? BALANCE.soloRing : Math.max(70, 22 * playerCount);
  const radii = seatRadii(ring, playerCount);
  const size = 2 * (Math.ceil(Math.max(...radii)) + 60);
  const blocked = new Uint8Array(size * size);
  const arms = new Uint8Array(size * size);
  const map: GameMap = { size, radius: size / 2, blocked, bases: [], lineGap: 0, arms, hullGap: new Uint16Array(0) };
  const centre = size / 2;
  const sector = (2 * Math.PI) / playerCount;
  for (let i = 0; i < playerCount; i++) {
    map.bases.push({
      x: Math.round(centre + radii[i]! * Math.cos(i * sector)),
      y: Math.round(centre + radii[i]! * Math.sin(i * sector)),
    });
  }
  for (const b of map.bases) for (const c of armCells(size, b)) arms[c.y * size + c.x] = 1;
  map.hullGap = hullGaps(size, arms);
  map.lineGap = Math.max(...map.bases.map(b => relayGap(map, b)));

  // Ruins are generated for one angular sector only, then rotated for every base so each base sees the same layout.
  const inSector = (cx: number, cy: number): boolean => {
    if (playerCount === 1) return true;
    const a = Math.atan2(cy + 0.5 - centre, cx + 0.5 - centre);
    return Math.abs(a) <= sector / 2;
  };
  const template = new Uint8Array(size * size);
  const rng = { rngState: seed };
  const clusters = Math.round(size * size / playerCount / CELLS_PER_CLUSTER);
  for (let n = 0; n < clusters; n++) {
    const w = 2 + Math.floor(nextRandom(rng) * 5);
    const h = 2 + Math.floor(nextRandom(rng) * 5);
    // Draw origins inside the sector itself, otherwise most clusters of a narrow sector are discarded.
    let x0 = 0, y0 = 0;
    do {
      x0 = Math.floor(nextRandom(rng) * size);
      y0 = Math.floor(nextRandom(rng) * size);
    } while (!inSector(x0, y0));
    for (let y = y0; y < Math.min(size, y0 + h); y++) {
      for (let x = x0; x < Math.min(size, x0 + w); x++) if (inSector(x, y)) template[y * size + x] = 1;
    }
  }

  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      const dx = cx + 0.5 - centre, dy = cy + 0.5 - centre;
      const k = (Math.round(Math.atan2(dy, dx) / sector) + playerCount) % playerCount;
      const cos = Math.cos(k * sector), sin = Math.sin(k * sector);
      const tx = Math.floor(centre + dx * cos + dy * sin);
      const ty = Math.floor(centre - dx * sin + dy * cos);
      if (tx >= 0 && ty >= 0 && tx < size && ty < size && template[ty * size + tx]) blocked[cy * size + cx] = 1;
    }
  }

  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      const d = Math.hypot(cx + 0.5 - centre, cy + 0.5 - centre);
      if (d <= BALANCE.centre.clearRadius) blocked[cy * size + cx] = 0;
      else if (d > map.radius) blocked[cy * size + cx] = 1;
    }
  }

  // No ruin on an arm nor against it: a line must be able to dock anywhere along it.
  for (let i = 0; i < arms.length; i++) {
    if (!arms[i]) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) blocked[i + dy * size + dx] = 0;
  }

  const clear = RUIN_CLEAR_RADIUS + 1;
  for (const b of map.bases) {
    for (let dy = -clear; dy <= clear; dy++) {
      for (let dx = -clear; dx <= clear; dx++) {
        const cx = b.x + dx, cy = b.y + dy;
        if (dx * dx + dy * dy <= clear * clear && cx >= 0 && cy >= 0 && cx < size && cy < size) blocked[cy * size + cx] = 0;
      }
    }
  }

  // Seal pockets that humans could never path to (4-connected, like the pathfinder's lower bound).
  const seen = new Uint8Array(size * size);
  const start = cellIndex(map, map.bases[0]!.x, map.bases[0]!.y);
  const stack = [start];
  seen[start] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const cx = i % size, cy = Math.floor(i / size);
    if (cx > 0) visit(i - 1);
    if (cx < size - 1) visit(i + 1);
    if (cy > 0) visit(i - size);
    if (cy < size - 1) visit(i + size);
  }
  function visit(j: number): void {
    if (!seen[j] && !blocked[j]) { seen[j] = 1; stack.push(j); }
  }
  for (let i = 0; i < blocked.length; i++) if (!seen[i]) blocked[i] = 1;
  return map;
}
