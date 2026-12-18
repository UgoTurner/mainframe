import { cellIndex } from '../map';
import { chainCells, gapToHull } from '../pipeline';
import { footprintCells } from '../state';
import type { GameState, PlayerState } from '../types';

// Refreshes the player's pipe figures; returns whether its linked line touches the hull.
function measure(state: GameState, p: PlayerState): boolean {
  const relay = state.entities.get(p.socketId);
  if (!p.alive || !relay) return false;
  const { map } = state;
  const chain = chainCells(map, state.entities.values(), p.id, relay, true);
  let total = 0, cut = false;
  for (const e of state.entities.values()) {
    if (e.kind !== 'pipeline' || e.owner !== p.id) continue;
    total++;
    if (e.buildProgress >= 1 && !chain.has(cellIndex(map, e.x, e.y))) cut = true;
  }
  let gap = Infinity;
  for (const c of footprintCells('socket', relay.x, relay.y)) gap = Math.min(gap, gapToHull(map, c.cx, c.cy));
  for (const i of chain) gap = Math.min(gap, gapToHull(map, i % map.size, Math.floor(i / map.size)));
  p.pipeTotal = total; p.pipeLinked = chain.size; p.pipeCut = cut; p.pipeGap = gap;
  return gap === 0 && chain.size > 0;
}

function decideOutcome(state: GameState): void {
  if (state.players.length === 1) {
    if (!state.players[0]!.alive) state.outcome = { winner: null, uploaded: false };
    return;
  }
  const alive = state.players.filter((p) => p.alive);
  if (alive.length <= 1) state.outcome = { winner: alive[0]?.id ?? null, uploaded: false };
}

export function pipelineSystem(state: GameState): void {
  let winner: PlayerState | null = null;
  for (const p of state.players) if (measure(state, p) && !winner) winner = p;
  if (winner) {
    state.outcome = { winner: winner.id, uploaded: true };
    state.events.push({ type: 'uploaded', playerId: winner.id });
    return;
  }
  decideOutcome(state);
}
