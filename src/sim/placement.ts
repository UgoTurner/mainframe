import { BALANCE } from './balance';
import { cellIndex } from './map';
import { chainCells, touchesChain, type PipeView } from './pipeline';
import { footprintCells } from './state';
import { inBaseZone } from './zone';
import type { BuildingKind, GameMap, GameState, Kind, PlayerId, PlayerState } from './types';

export type PlaceResult = 'ok' | 'zone' | 'blocked' | 'cap' | 'link';

// Structural subset of the snapshot's EntityView: src/sim must not import src/net.
interface PlacedEntity extends PipeView { id: number }

function placeOn(
  map: GameMap, kindAt: (i: number) => Kind | null, entities: readonly PlacedEntity[] | Iterable<PlacedEntity>,
  player: PlayerState, players: readonly PlayerState[], kind: BuildingKind, x: number, y: number,
): PlaceResult {
  const cells = footprintCells(kind, x, y);
  const pipe = kind === 'pipeline';
  if (!pipe && cells.some(c => !inBaseZone(player, c.cx + 0.5, c.cy + 0.5))) return 'zone';
  if (pipe && players.some(p => p.alive && p.id !== player.id && cells.some(c => inBaseZone(p, c.cx + 0.5, c.cy + 0.5)))) return 'zone';
  const inMap = (cx: number, cy: number) => cx >= 0 && cy >= 0 && cx < map.size && cy < map.size;
  const isFree = (cx: number, cy: number): boolean => inMap(cx, cy) && map.blocked[cellIndex(map, cx, cy)] === 0 && map.arms[cellIndex(map, cx, cy)] === 0 && kindAt(cellIndex(map, cx, cy)) === null;
  if (cells.some(c => !isFree(c.cx, c.cy))) return 'blocked';
  // Segments and barricades never touch, even diagonally, so a line cannot be walled in.
  const shunned = kind === 'barricade' ? 'pipeline' : pipe ? 'barricade' : null;
  if (shunned) {
    for (const c of cells) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (inMap(c.cx + dx, c.cy + dy) && kindAt(cellIndex(map, c.cx + dx, c.cy + dy)) === shunned) return 'blocked';
      }
    }
  }
  if (kind === 'generator') {
    let n = 0;
    for (const e of entities) if (e.kind === 'generator' && e.owner === player.id) n++;
    if (n >= BALANCE.generatorCap) return 'cap';
  }
  if (pipe) {
    const list = [...entities];
    const relay = list.find(e => e.id === player.socketId);
    if (!relay || !touchesChain(map, chainCells(map, list, player.id, relay, false), relay, Math.floor(x), Math.floor(y))) return 'link';
    let open = 0;
    for (const e of list) if (e.kind === 'pipeline' && e.owner === player.id && e.buildProgress < 1) open++;
    if (open >= BALANCE.pipeline.maxOpenSites) return 'cap';
  }
  return 'ok';
}

export function canPlace(state: GameState, playerId: PlayerId, kind: BuildingKind, x: number, y: number): PlaceResult {
  const p = state.players[playerId];
  if (!p) return 'blocked';
  const kindAt = (i: number) => { const id = state.occupancy[i]; return id ? state.entities.get(id)?.kind ?? null : null; };
  return placeOn(state.map, kindAt, state.entities.values(), p, state.players, kind, x, y);
}

export function canPlaceView(map: GameMap, entities: PlacedEntity[], player: PlayerState, kind: BuildingKind, x: number, y: number, players: readonly PlayerState[]): PlaceResult {
  const occupied = new Map<number, Kind>();
  for (const e of entities) {
    if (BALANCE.kinds[e.kind].footprint === 0) continue;
    for (const c of footprintCells(e.kind, e.x, e.y)) occupied.set(cellIndex(map, c.cx, c.cy), e.kind);
  }
  return placeOn(map, i => occupied.get(i) ?? null, entities, player, players, kind, x, y);
}
