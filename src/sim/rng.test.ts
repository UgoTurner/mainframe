import { expect, test } from 'vitest';
import { nextRandom } from './rng';
import { waveComposition } from './balance';

test('same seed gives the same sequence', () => {
  const a = { rngState: 42 }, b = { rngState: 42 };
  expect([nextRandom(a), nextRandom(a), nextRandom(a)]).toEqual([nextRandom(b), nextRandom(b), nextRandom(b)]);
});
test('values are in [0,1) and the state advances', () => {
  const s = { rngState: 7 };
  for (let i = 0; i < 1000; i++) { const v = nextRandom(s); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  expect(s.rngState).not.toBe(7);
});
test('wave composition follows the spec', () => {
  expect(waveComposition(1)).toEqual({ pillard: 4, tireur: 0, buggy: 0, belier: 0 });
  expect(waveComposition(3)).toEqual({ pillard: 10, tireur: 4, buggy: 0, belier: 0 });
});
