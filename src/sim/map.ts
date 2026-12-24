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

// Segments join by their sides only, so the line's length is this Manhattan gap, not the straight distance.
export function gapToHull(map: { size: number }, cx: number, cy: number): number {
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

export function relayGap(mapSize: number, base: { x: number; y: number }): number {
  const r = relayOrigin(mapSize, base), n = BALANCE.kinds.socket.footprint;
  let gap = Infinity;
  for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) gap = Math.min(gap, gapToHull({ size: mapSize }, r.x + dx, r.y + dy));
  return gap;
}

// A seat off the axes is pushed out until its line is as long as the longest one at `ring`: every player lays the same number of segments.
function seatRadii(ring: number, playerCount: number): number[] {
  const probe = 2 * 1000; // any even size: gaps only depend on positions relative to an integer centre
  const sector = (2 * Math.PI) / playerCount;
  const at = (i: number, r: number) => ({ x: Math.round(probe / 2 + r * Math.cos(i * sector)), y: Math.round(probe / 2 + r * Math.sin(i * sector)) });
  const seats = Array.from({ length: playerCount }, (_, i) => i);
  const target = Math.max(...seats.map(i => relayGap(probe, at(i, ring))));
  return seats.map(i => {
    let r = ring;
    while (relayGap(probe, at(i, r)) < target) r += 0.5;
    return r;
  });
}

export function generateMap(seed: number, playerCount: number): GameMap {
  const ring = playerCount === 1 ? BALANCE.soloRing : Math.max(70, 22 * playerCount);
  const radii = seatRadii(ring, playerCount);
  const size = 2 * (Math.ceil(Math.max(...radii)) + 60);
  const blocked = new Uint8Array(size * size);
  const map: GameMap = { size, radius: size / 2, blocked, bases: [], lineGap: 0 };
  const centre = size / 2;
  const sector = (2 * Math.PI) / playerCount;
  for (let i = 0; i < playerCount; i++) {
    map.bases.push({
      x: Math.round(centre + radii[i]! * Math.cos(i * sector)),
      y: Math.round(centre + radii[i]! * Math.sin(i * sector)),
    });
  }
  map.lineGap = Math.max(...map.bases.map(b => relayGap(size, b)));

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
