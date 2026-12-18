import { expect, test } from 'vitest';
import { BALANCE } from '../sim/balance';
import { depositPeak, depositScale, depositTiers, depositVariant, hasTurret, targetFlash } from './entities';
import { box, Kit } from './models/kit';

test.each([
  [BALANCE.depositAmount, 1.5],
  [BALANCE.depositAmount / 4, 0.75],
  [0, 0.75],
  [BALANCE.centre.depositAmount, 2.1],
])('a deposit holding %d is drawn at scale %d', (amount, scale) => {
  expect(depositScale(amount)).toBeCloseTo(scale, 5);
});

test.each([
  [new Kit().add(box(1, 1, 1), 0x808080).build(), false],
  [new Kit().add(box(1, 1, 1), 0x808080).part('turret', [0, 1, 0]).add(box(1, 1, 1), 0x808080).build(), true],
])('a model with a turret part aims with it alone: case %#', (model, expected) => {
  expect(hasTurret(model)).toBe(expected);
});

test.each([
  [900, 900, 3], [600, 900, 3], [599, 900, 2], [300, 900, 2], [299, 900, 1], [0, 900, 1], [5, 0, 3],
])('a deposit holding %d of a peak of %d shows %d tiers', (amount, peak, tiers) => {
  expect(depositTiers(amount, peak)).toBe(tiers);
});

test('deposits pick their variant from their id', () => {
  expect(depositVariant(7)).toBe(1);
});

// A deposit first seen once the opening storm lifts may already be part harvested: its peak is its starting amount.
test.each([
  [0, BALANCE.depositAmount * 0.4, BALANCE.depositAmount],
  [0, BALANCE.depositAmount * 1.2, BALANCE.centre.depositAmount],
  [BALANCE.centre.depositAmount, BALANCE.depositAmount * 0.4, BALANCE.centre.depositAmount],
])('a deposit seen at most %d and holding %d has a peak of %d', (seen, amount, peak) => {
  expect(depositPeak(seen, amount)).toBe(peak);
});

test.each([
  [0, 1.4],
  [100, 1 + 0.4 * (1 - 100 / 900)],
  [200, null], // blinked off
  [899, null],
  [900, null], // over
])('the target ring at %i ms', (age, scale) => {
  const got = targetFlash(age);
  if (scale === null) expect(got).toBeNull();
  else expect(got).toBeCloseTo(scale);
});
