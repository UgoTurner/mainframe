import { BALANCE, finalSpawnInterval, waveComposition } from '../balance';
import { flowFieldFor, flowNext, isWalkable, nearestCellWhere } from '../pathfinding';
import { nextRandom } from '../rng';
import { isHuman, spawnEntity } from '../state';
import { HUMANS } from '../types';
import type { EntityId, GameState, HumanKind, PlayerId } from '../types';

const W = BALANCE.waves;
const F = BALANCE.final;

// Systems run before `tick++`: the current step brings the state to `tick + 1`.
const now = (state: GameState): number => state.tick + 1;

const finalInterval = (tick: number): number => finalSpawnInterval(Math.max(0, tick - W.finalAtTick));

export function startWave(state: GameState, n: number): void {
  const start = now(state);
  state.waveNumber = n;
  state.phase = 'wave';
  state.phaseEndsTick = Math.min(start + W.waveTicks, W.finalAtTick);
  state.events.push({ type: 'waveStart', n });
  const composition = waveComposition(n);
  const kinds = (['pillard', 'tireur', 'buggy', 'belier'] as const).flatMap(k => Array<HumanKind>(composition[k]).fill(k));
  for (const p of state.players) {
    if (!p.alive) continue;
    kinds.forEach((kind, i) => state.pendingSpawns.push({
      tick: start + Math.round(((i + 1) * W.spawnSpreadTicks) / kinds.length),
      kind, target: p.id, dir: state.nextWaveDirs[i % 2]!,
    }));
  }
  state.nextWaveDirs = [nextRandom(state) * 2 * Math.PI, nextRandom(state) * 2 * Math.PI];
}

export function startFinal(state: GameState): void {
  const t = now(state);
  state.phase = 'final';
  state.phaseEndsTick = W.soloVictoryTick;
  state.finalSpawn = { nextTick: t + finalInterval(t), count: 0 };
  state.events.push({ type: 'finalStart' });
}

function advanceClock(state: GameState, t: number): void {
  if (t >= W.finalAtTick) startFinal(state);
  else if (state.phase === 'wave') {
    state.phase = 'build';
    // Only an uncapped wave reaches this branch, so it lasted exactly `waveTicks`.
    const waveStartTick = state.phaseEndsTick - W.waveTicks;
    state.phaseEndsTick = Math.min(waveStartTick + W.periodTicks, W.finalAtTick);
  } else startWave(state, state.waveNumber + 1);
}

export function humansTargeting(state: GameState, socketId: EntityId): number {
  let n = 0;
  for (const e of state.entities.values()) if (isHuman(e.kind) && e.order?.type === 'unplug' && e.order.targetId === socketId) n++;
  return n;
}

function spawnHuman(state: GameState, kind: HumanKind, target: PlayerId, dir: number): void {
  const p = state.players[target];
  if (!p?.alive || humansTargeting(state, p.socketId) >= BALANCE.humanCapPerBase) return;
  const field = flowFieldFor(state, target);
  const max = state.map.size - 1;
  const cx = Math.min(max, Math.max(0, Math.floor(p.baseX + 0.5 + Math.cos(dir) * W.spawnDistance)));
  const cy = Math.min(max, Math.max(0, Math.floor(p.baseY + 0.5 + Math.sin(dir) * W.spawnDistance)));
  const cell = nearestCellWhere(state, cx, cy, (x, y) => isWalkable(state, x, y) && flowNext(state, field, x, y) >= 0);
  if (!cell) return;
  const human = spawnEntity(state, kind, HUMANS, cell.cx + 0.5, cell.cy + 0.5);
  human.order = { type: 'unplug', targetId: p.socketId };
}

export function wavesSystem(state: GameState): void {
  if (!state.humans) return;
  const t = now(state);
  if (state.phase !== 'final' && t >= state.phaseEndsTick) advanceClock(state, t);
  if (state.phase === 'final' && t === F.overrunAtTick && state.players.length >= 2) state.events.push({ type: 'overrun' });

  const due = state.pendingSpawns.filter(s => s.tick <= t);
  if (due.length > 0) {
    state.pendingSpawns = state.pendingSpawns.filter(s => s.tick > t);
    for (const s of due) spawnHuman(state, s.kind, s.target, s.dir);
  }

  if (state.phase === 'final' && t >= state.finalSpawn.nextTick) {
    const { count } = state.finalSpawn;
    for (const p of state.players) spawnHuman(state, F.pattern[count % F.pattern.length]!, p.id, state.nextWaveDirs[count % 2]!);
    state.finalSpawn = { nextTick: t + finalInterval(t), count: count + 1 };
  }
}
