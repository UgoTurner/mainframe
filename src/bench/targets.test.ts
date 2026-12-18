import { describe, expect, test } from 'vitest';
import { HUMANS } from '../sim/types';
import type { MatchResult, PlayerResult } from './match';
import { SCENARIOS, TARGETS, evaluate, waveStartTick } from './targets';

const W = waveStartTick;
const player = (o: Partial<PlayerResult> = {}): PlayerResult => ({ player: 'defender', eliminatedTick: null, eliminatedWave: null, eliminatedBy: null, samples: [], ...o });
const fake = (o: Partial<MatchResult> = {}): MatchResult => ({
  spec: { players: ['defender'], seed: 1, maxTicks: 19200 }, endTick: 19200, finished: false, winner: null, players: [player(), player()], maxStepMs: 1, ...o,
});
const out = (tick: number, by: number = HUMANS) => player({ eliminatedTick: tick, eliminatedWave: 1, eliminatedBy: by });
const target = (id: string) => TARGETS.find(t => t.id === id)!;

const rows: [string, MatchResult, MatchResult][] = [
  ['passive-falls-in-wave-2', fake({ players: [out(W(2) + 10)] }), fake({ players: [out(W(3))] })],
  ['novice-reaches-wave-5', fake(), fake({ players: [out(W(5) - 1)] })],
  ['correct-reaches-wave-7', fake(), fake({ players: [out(W(7) - 1)] })],
  ['correct-rarely-wins-solo', fake({ winner: 0 }), fake()],
  ['hands-off-holds', fake(), fake({ players: [out(W(6) - 1)] })],
  ['turtle-can-win-solo', fake({ winner: 0 }), fake()],
  ['ends-by-16', fake({ finished: true, endTick: 19200 }), fake({ finished: true, endTick: 19201 })],
  ['raid-beats-weak', fake({ players: [out(9000, 1), player()] }), fake({ players: [out(9000), player()] })],
  ['raid-vs-correct', fake({ players: [out(9000, 1), player()] }), fake()],
  ['raider-not-suicidal', fake(), fake({ players: [player(), out(W(8) - 1)] })],
  ['no-early-raid', fake({ players: [out(6000, 1), out(5999)] }), fake({ players: [out(5999, 1), player()] })],
  ['party-length', fake({ finished: true, endTick: 12000 }), fake({ finished: true, endTick: 11999 })],
];

describe('targets', () => {
  test.each(rows)('%s: hits and misses', (id, hit, miss) => {
    expect(target(id).hit(hit)).toBe(true);
    expect(target(id).hit(miss)).toBe(false);
  });

  test('every target has a row', () => {
    expect(rows.map(r => r[0]).sort()).toEqual(TARGETS.map(t => t.id).sort());
  });

  test('ids are unique and scenarios exist', () => {
    expect(new Set(TARGETS.map(t => t.id)).size).toBe(TARGETS.length);
    const ids = new Set(SCENARIOS.map(s => s.id));
    expect(ids.size).toBe(SCENARIOS.length);
    for (const t of TARGETS) for (const s of t.scenarios) expect(ids.has(s)).toBe(true);
  });

  test('no target throws on an unfinished result or a simultaneous elimination', () => {
    const unfinished = fake();
    const together = fake({ finished: true, winner: null, players: [out(5000), out(5000), out(5000)] });
    for (const t of TARGETS) for (const r of [unfinished, together]) expect(() => t.hit(r)).not.toThrow();
  });
});

describe('evaluate', () => {
  const novice = target('novice-reaches-wave-5');
  const ofHits = (hits: number, runs: number) => new Map([['solo-novice', Array.from({ length: runs }, (_, i) => i < hits ? fake() : fake({ players: [out(W(5) - 1)] }))]]);

  test.each([[6, 8, true], [5, 8, false], [8, 8, true]])('%i of %i hits against 0.75-1 is ok=%s', (hits, runs, ok) => {
    expect(evaluate(ofHits(hits, runs), [novice])[0]!.ok).toBe(ok);
  });

  test('band edges 0.5 and 0.1 are inclusive', () => {
    const wins = (n: number) => new Map([['solo-turtle', Array.from({ length: 8 }, (_, i) => fake({ winner: i < n ? 0 : null }))]]);
    expect(evaluate(wins(4), [target('turtle-can-win-solo')])[0]!.ok).toBe(true);
    const raided = new Map([['duel-strong', Array.from({ length: 8 }, (_, i) => fake({ players: [i < 1 ? out(9000, 1) : player(), player()] }))]]);
    expect(evaluate(raided, [target('raid-vs-correct')])[0]!.ok).toBe(true);
  });

  test('pools the runs of several scenarios', () => {
    const r = new Map([['duel-turtles', [fake({ finished: true })]], ['four-defenders', [fake({ finished: true }), fake()]]]);
    const o = evaluate(r, [target('ends-by-16')])[0]!;
    expect([o.hits, o.runs, o.ok]).toEqual([2, 3, false]);
  });

  test('a target with no run is not ok', () => {
    expect(evaluate(new Map(), [target('correct-rarely-wins-solo')])[0]!.ok).toBe(false);
  });
});
