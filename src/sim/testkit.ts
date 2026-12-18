import { cellIndex } from './map';
import { gapToHull, inDisc } from './pipeline';
import { createGame, footprintCells, isFreeCell, removeEntity, spawnEntity } from './state';
import { step } from './step';
import type { Entity, GameConfig, GameState, Kind, PlayerId } from './types';

export function newGame(overrides: Partial<GameConfig> = {}): GameState {
  return createGame({ seed: 1, players: [{ name: 'P1', color: 0 }], debug: false, ...overrides });
}

export function run(state: GameState, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(state);
}

export function all(state: GameState, kind: Kind, owner?: PlayerId): Entity[] {
  return [...state.entities.values()].filter(e => e.kind === kind && (owner === undefined || e.owner === owner));
}

export function only(state: GameState, kind: Kind, owner?: PlayerId): Entity {
  const found = all(state, kind, owner);
  if (found.length !== 1) throw new Error(`expected exactly one ${kind}, found ${found.length}`);
  return found[0]!;
}

export const players = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, color: i }));

// The shortest side-connected run of free cells from the owner's relay to the hull.
export function rowCells(state: GameState, owner: PlayerId): { x: number; y: number }[] {
  const relay = state.entities.get(state.players[owner]!.socketId)!;
  const { map } = state, size = map.size;
  const prev = new Int32Array(size * size).fill(-2);
  const queue = footprintCells('socket', relay.x, relay.y).map(c => cellIndex(map, c.cx, c.cy));
  for (const i of queue) prev[i] = -1;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]!, x = i % size, y = Math.floor(i / size);
    if (prev[i] !== -1 && gapToHull(map, x, y) === 0) {
      const cells: { x: number; y: number }[] = [];
      for (let j = i; prev[j] !== -1; j = prev[j]!) cells.push({ x: j % size, y: Math.floor(j / size) });
      return cells.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx, ny = y + dy, j = cellIndex(map, nx, ny);
      if (prev[j] !== -2 || !isFreeCell(state, nx, ny) || !inDisc(map, nx, ny)) continue;
      prev[j] = i; queue.push(j);
    }
  }
  throw new Error('no free row to the hull');
}

// Finished segments along rowCells, clearing whatever stood in the way.
export function layRow(state: GameState, owner: PlayerId): Entity[] {
  return rowCells(state, owner).map(c => {
    const i = cellIndex(state.map, c.x, c.y);
    state.map.blocked[i] = 0;
    if (state.occupancy[i]) removeEntity(state, state.occupancy[i]!);
    return spawnEntity(state, 'pipeline', owner, c.x, c.y);
  });
}
