import { expect, test } from 'vitest';
import { HUMANS } from '../sim/types';
import { runMatch } from './match';
import type { MatchResult } from './match';
import type { BenchPlayer } from './players';

const strip = (r: MatchResult) => ({ ...r, maxStepMs: 0 });
test('the same spec gives the same result', () => {
  const spec = { players: ['defender', 'aggressor'] as BenchPlayer[], seed: 3, maxTicks: 3000 };
  expect(strip(runMatch(spec))).toEqual(strip(runMatch(spec)));
});
test('a passive player falls to the waves', () => {
  const r = runMatch({ players: ['passive'], seed: 1, maxTicks: 6000, humans: true });
  expect(r.finished).toBe(true); expect(r.winner).toBeNull();
  expect(r.players[0]).toMatchObject({ eliminatedBy: HUMANS, eliminatedTick: r.endTick });
  expect(r.players[0]!.eliminatedWave).toBeGreaterThanOrEqual(1);
});
test('a match stopped by maxTicks is unfinished and well-formed', () => {
  const r = runMatch({ players: ['defender'], seed: 1, maxTicks: 2400 });
  expect(r).toMatchObject({ finished: false, winner: null, endTick: 2400 });
  expect(r.players[0]).toMatchObject({ eliminatedTick: null, eliminatedWave: null, eliminatedBy: null });
  expect(r.players[0]!.samples.map(s => s.tick)).toEqual([1200, 2400]);
});
