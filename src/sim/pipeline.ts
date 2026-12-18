import { BALANCE } from './balance';
import { cellIndex } from './map';
import { footprintCells } from './state';
import type { GameMap, Kind, PlayerId } from './types';

export { gapToHull, hullRect } from './map';

export function inDisc(map: GameMap, cx: number, cy: number): boolean {
  const c = map.size / 2;
  return Math.hypot(cx + 0.5 - c, cy + 0.5 - c) <= map.radius;
}

export interface PipeView { kind: Kind; owner: PlayerId; x: number; y: number; buildProgress: number }

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

function relayCells(relay: { x: number; y: number }): { cx: number; cy: number }[] {
  return footprintCells('socket', relay.x, relay.y);
}

// Cell indices of the owner's segments joined to its relay through side-adjacent segments.
export function chainCells(map: GameMap, entities: Iterable<PipeView>, owner: PlayerId, relay: { x: number; y: number }, finishedOnly: boolean): Set<number> {
  const segments = new Set<number>();
  for (const e of entities) {
    if (e.kind === 'pipeline' && e.owner === owner && (!finishedOnly || e.buildProgress >= 1)) segments.add(cellIndex(map, Math.floor(e.x), Math.floor(e.y)));
  }
  const chain = new Set<number>();
  const stack: number[] = [];
  const reach = (cx: number, cy: number): void => {
    for (const [dx, dy] of SIDES) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= map.size || y >= map.size) continue;
      const i = cellIndex(map, x, y);
      if (segments.has(i) && !chain.has(i)) { chain.add(i); stack.push(i); }
    }
  };
  for (const c of relayCells(relay)) reach(c.cx, c.cy);
  while (stack.length) { const i = stack.pop()!; reach(i % map.size, Math.floor(i / map.size)); }
  return chain;
}

export function touchesChain(map: GameMap, chain: Set<number>, relay: { x: number; y: number }, cx: number, cy: number): boolean {
  const rx = Math.floor(relay.x), ry = Math.floor(relay.y), n = BALANCE.kinds.socket.footprint;
  for (const [dx, dy] of SIDES) {
    const x = cx + dx, y = cy + dy;
    if (x >= rx && y >= ry && x < rx + n && y < ry + n) return true;
    if (x >= 0 && y >= 0 && x < map.size && y < map.size && chain.has(cellIndex(map, x, y))) return true;
  }
  return false;
}
