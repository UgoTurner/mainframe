import { expect, it } from 'vitest';
import type { BotProfile } from '../sim/types';
import { runSoak } from './soak';

const SEEDS = Number(import.meta.env.SOAK_SEEDS ?? 1);
const LINEUPS: BotProfile[][] = [
  ['defender', 'aggressor'],
  ['aggressor', 'aggressor', 'defender', 'passive'],
  ['passive'],                                   // solo sandbox: must not throw, may not end
];
// 30 min of game: the length of the one match this build is for.
const MAX_TICKS = 36_000;

const cases = LINEUPS.flatMap(profiles => Array.from({ length: SEEDS }, (_, i) => i + 1).flatMap(seed =>
  [false, true].map(chaos => ({ seed, profiles, chaos }))));

it.each(cases)('seed $seed, $profiles, chaos $chaos: no error, no violation', { timeout: 120_000 }, ({ seed, profiles, chaos }) => {
  const r = runSoak({ seed, profiles, maxTicks: MAX_TICKS, chaos });
  expect(r.error).toBeNull();
  expect(r.violations).toEqual([]);
  if (profiles.length > 1 && !chaos) expect(r.outcome).not.toBeNull();   // a race always ends
});
