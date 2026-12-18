import { BALANCE } from '../sim/balance';
import { HUMANS } from '../sim/types';
import { runMatch, aliveAt } from './match';
import type { MatchResult, PlayerResult } from './match';
import type { BenchPlayer } from './players';

export interface Scenario { id: string; players: BenchPlayer[]; maxTicks: number; maxSeeds?: number }
export interface Target {
  id: string; scenarios: string[]; origin: 'spec' | 'choice'; text: string;
  hit(r: MatchResult): boolean;
  min: number; max: number;
}
export interface TargetOutcome { id: string; origin: 'spec' | 'choice'; text: string; hits: number; runs: number; min: number; max: number; ok: boolean }

const many = (p: BenchPlayer, n: number): BenchPlayer[] => Array.from({ length: n }, () => p);

export const SCENARIOS: readonly Scenario[] = [
  { id: 'solo-passive', players: ['passive'], maxTicks: 6000 },
  { id: 'solo-novice', players: ['novice'], maxTicks: 19200 },
  { id: 'solo-defender', players: ['defender'], maxTicks: 19200 },
  { id: 'solo-handsoff', players: ['handsOff'], maxTicks: 19200 },
  { id: 'solo-turtle', players: ['turtle'], maxTicks: 19200 },
  { id: 'duel-turtles', players: ['turtle', 'turtle'], maxTicks: 21600 },
  { id: 'four-defenders', players: many('defender', 4), maxTicks: 21600 },
  { id: 'duel-weak', players: ['novice', 'aggressor'], maxTicks: 19200 },
  { id: 'duel-strong', players: ['defender', 'aggressor'], maxTicks: 19200 },
  { id: 'party', players: ['defender', 'aggressor', 'novice', 'aggressor', 'defender', 'aggressor'], maxTicks: 21600 },
  { id: 'crowd', players: many('aggressor', 10), maxTicks: 21600, maxSeeds: 2 },
];

export const waveStartTick = (n: number): number => BALANCE.waves.firstAtTick + (n - 1) * BALANCE.waves.periodTicks;

const W = waveStartTick;
const p0 = (r: MatchResult): PlayerResult => r.players[0]!;
const byPlayer = (p: PlayerResult): boolean => p.eliminatedBy !== null && p.eliminatedBy !== HUMANS;

export const TARGETS: readonly Target[] = [
  { id: 'passive-falls-in-wave-2', scenarios: ['solo-passive'], origin: 'spec', text: 'a passive player falls before wave 3',
    hit: r => { const t = p0(r).eliminatedTick; return t !== null && t >= W(2) && t < W(3); }, min: 1, max: 1 },
  { id: 'novice-reaches-wave-5', scenarios: ['solo-novice'], origin: 'choice', text: 'a novice holds until wave 5',
    hit: r => aliveAt(p0(r), W(5)), min: 0.75, max: 1 },
  { id: 'correct-reaches-wave-7', scenarios: ['solo-defender'], origin: 'spec', text: 'a correct scripted player holds until wave 7',
    hit: r => aliveAt(p0(r), W(7)), min: 1, max: 1 },
  { id: 'correct-rarely-wins-solo', scenarios: ['solo-defender'], origin: 'choice', text: 'a correct player rarely wins alone',
    hit: r => r.winner === 0, min: 0, max: 0.5 },
  { id: 'hands-off-holds', scenarios: ['solo-handsoff'], origin: 'choice', text: 'a player who stops giving orders at 5:00 still holds until wave 6',
    hit: r => aliveAt(p0(r), W(6)), min: 0.75, max: 1 },
  { id: 'turtle-can-win-solo', scenarios: ['solo-turtle'], origin: 'choice', text: 'a turret wall can win alone',
    hit: r => r.winner === 0, min: 0.5, max: 1 },
  { id: 'ends-by-16', scenarios: ['duel-turtles', 'four-defenders'], origin: 'spec', text: 'nobody holds beyond 16:00',
    hit: r => r.finished && r.endTick <= 19200, min: 1, max: 1 },
  { id: 'raid-beats-weak', scenarios: ['duel-weak'], origin: 'choice', text: 'a raid unplugs a weak player',
    hit: r => r.players[0]!.eliminatedBy === 1, min: 0.6, max: 1 },
  { id: 'raid-vs-correct', scenarios: ['duel-strong'], origin: 'choice', text: 'a raid sometimes unplugs a correct player',
    hit: r => r.players[0]!.eliminatedBy === 1, min: 0.1, max: 0.5 },
  { id: 'raider-not-suicidal', scenarios: ['duel-strong'], origin: 'choice', text: 'the raider survives until wave 8',
    hit: r => aliveAt(r.players[1]!, W(8)), min: 0.75, max: 1 },
  { id: 'no-early-raid', scenarios: ['duel-weak', 'duel-strong', 'party', 'crowd'], origin: 'choice', text: 'no player is unplugged by a player before 5:00',
    hit: r => !r.players.some(p => byPlayer(p) && p.eliminatedTick !== null && p.eliminatedTick < 6000), min: 1, max: 1 },
  { id: 'party-length', scenarios: ['party'], origin: 'spec', text: 'a six-player match lasts between 10:00 and 16:00',
    hit: r => r.finished && r.endTick >= 12000 && r.endTick <= 19200, min: 1, max: 1 },
];

export function evaluate(results: ReadonlyMap<string, MatchResult[]>, targets: readonly Target[] = TARGETS): TargetOutcome[] {
  return targets.map(t => {
    const runs = t.scenarios.flatMap(id => results.get(id) ?? []);
    const hits = runs.filter(r => t.hit(r)).length;
    const ratio = runs.length > 0 ? hits / runs.length : 0;
    return { id: t.id, origin: t.origin, text: t.text, hits, runs: runs.length, min: t.min, max: t.max, ok: runs.length > 0 && ratio >= t.min && ratio <= t.max };
  });
}

export function runBench(opts: { seeds: number[]; only?: string[] }): { results: Map<string, MatchResult[]>; outcomes: TargetOutcome[] } {
  const targets = opts.only ? TARGETS.filter(t => opts.only!.includes(t.id)) : TARGETS;
  const wanted = new Set(targets.flatMap(t => t.scenarios));
  const results = new Map<string, MatchResult[]>();
  for (const sc of SCENARIOS) {
    if (!wanted.has(sc.id)) continue;
    const seeds = opts.seeds.slice(0, sc.maxSeeds ?? opts.seeds.length);
    // Every target below measures survival against human waves.
    results.set(sc.id, seeds.map(seed => runMatch({ players: sc.players, seed, maxTicks: sc.maxTicks, humans: true })));
  }
  return { results, outcomes: evaluate(results, targets) };
}
