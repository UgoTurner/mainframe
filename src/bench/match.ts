import { botCommands } from '../bots/bot';
import type { Bot } from '../bots/bot';
import { createGame, isRobot } from '../sim/state';
import { step } from '../sim/step';
import { HUMANS } from '../sim/types';
import type { GameState, PlayerId } from '../sim/types';
import { createBenchBot } from './players';
import type { BenchPlayer } from './players';

export interface MatchSpec { players: BenchPlayer[]; seed: number; maxTicks: number; humans?: boolean }
export interface Sample { tick: number; electricity: number; materials: number; robots: number; turrets: number }
export interface PlayerResult {
  player: BenchPlayer;
  eliminatedTick: number | null;
  eliminatedWave: number | null;
  eliminatedBy: PlayerId | null;
  samples: Sample[];
}
export interface MatchResult { spec: MatchSpec; endTick: number; finished: boolean; winner: PlayerId | null; players: PlayerResult[]; maxStepMs: number }
export interface Recorder { beforeStep(state: GameState): void; afterStep(state: GameState): void; results(): PlayerResult[] }

const SAMPLE_EVERY = 1200;

export function createRecorder(players: BenchPlayer[]): Recorder {
  const results: PlayerResult[] = players.map(player => ({ player, eliminatedTick: null, eliminatedWave: null, eliminatedBy: null, samples: [] }));
  // eliminate() deletes the unplug entry, so the culprit is read before the step.
  const culprit = new Map<PlayerId, PlayerId>();
  return {
    beforeStep(state) {
      culprit.clear();
      for (const [victim, u] of state.unplug) {
        const by = state.entities.get(u.byId);
        if (by) culprit.set(victim, by.owner);
      }
    },
    afterStep(state) {
      for (const ev of state.events) {
        if (ev.type !== 'eliminated') continue;
        const r = results[ev.playerId];
        if (!r) continue;
        r.eliminatedTick = state.tick;
        r.eliminatedWave = state.waveNumber;
        r.eliminatedBy = culprit.get(ev.playerId) ?? HUMANS;
      }
      if (state.tick % SAMPLE_EVERY !== 0) return;
      results.forEach((r, id) => {
        if (r.eliminatedTick !== null) return;
        let robots = 0, turrets = 0;
        for (const e of state.entities.values()) {
          if (e.owner !== id) continue;
          if (isRobot(e.kind)) robots++;
          else if (e.kind === 'turret' && e.buildProgress >= 1) turrets++;
        }
        const p = state.players[id]!;
        r.samples.push({ tick: state.tick, electricity: p.electricity, materials: p.materials, robots, turrets });
      });
    },
    results: () => results,
  };
}

export function runMatch(spec: MatchSpec): MatchResult {
  const state = createGame({ seed: spec.seed, players: spec.players.map((_, i) => ({ name: `P${i}`, color: i })), debug: false, humans: spec.humans ?? false });
  const bots = new Map<PlayerId, Bot>(spec.players.map((p, i) => [i, createBenchBot(p)]));
  const rec = createRecorder(spec.players);
  let maxStepMs = 0;
  while (state.outcome === null && state.tick < spec.maxTicks) {
    const cmds = botCommands(state, bots);
    rec.beforeStep(state);
    const t0 = performance.now();
    step(state, cmds);
    maxStepMs = Math.max(maxStepMs, performance.now() - t0);
    rec.afterStep(state);
  }
  return { spec, endTick: state.tick, finished: state.outcome !== null, winner: state.outcome?.winner ?? null, players: rec.results(), maxStepMs };
}

export const aliveAt = (p: PlayerResult, tick: number): boolean => p.eliminatedTick === null || p.eliminatedTick > tick;
