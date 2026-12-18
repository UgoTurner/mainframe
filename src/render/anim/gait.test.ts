import { expect, test } from 'vitest';
import { footOffset, gaitBlend, idleBob, legAngles, recoil, wheelAngle } from './gait';

test.each([
  [1, 0.25, 4],
  [-0.5, 0.25, -2],
  [0, 0.4, 0],
])('a wheel of radius %d after %d m has turned %d rad', (odometer, radius, angle) => {
  expect(wheelAngle(odometer, radius)).toBeCloseTo(angle, 9);
});

test('a planted foot moves back exactly as far as the body moves forward', () => {
  const a = footOffset(0.1, 0.4, 0), b = footOffset(0.2, 0.4, 0);
  expect(a.lift).toBe(0);
  expect(b.lift).toBe(0);
  expect(a.along - b.along).toBeCloseTo(0.1, 9);
});

test('two legs half a cycle apart are never both in the air', () => {
  for (let i = 0; i < 100; i++) {
    const odometer = i * 0.0137;
    const left = footOffset(odometer, 0.4, 0), right = footOffset(odometer, 0.4, 0.5);
    expect(left.lift > 0 && right.lift > 0).toBe(false);
    for (const f of [left, right]) {
      expect(f.along).toBeGreaterThanOrEqual(-0.2 - 1e-9);
      expect(f.along).toBeLessThanOrEqual(0.2 + 1e-9);
    }
  }
});

test.each([-0.2, 0, 0.2])('the leg angles put the foot back on the ground at %d', (along) => {
  const thigh = 0.3, shin = 0.3, height = 0.5;
  const { hip, knee } = legAngles(along, height, thigh, shin);
  // Angles from straight down, positive toward +X; the knee angle is relative to the thigh.
  const kneeX = Math.sin(hip) * thigh, kneeY = height - Math.cos(hip) * thigh;
  const footX = kneeX + Math.sin(hip + knee) * shin, footY = kneeY - Math.cos(hip + knee) * shin;
  expect(footX).toBeCloseTo(along, 3);
  expect(footY).toBeCloseTo(0, 3);
});

test('a target out of reach still gives finite angles', () => {
  const { hip, knee } = legAngles(10, 0.5, 0.3, 0.3);
  expect(Number.isFinite(hip) && Number.isFinite(knee)).toBe(true);
});

test.each([
  [0, 1],
  [0.3, 0],
  [Infinity, 0],
  [Number.NaN, 0],
])('the recoil %d s after a shot is %d', (since, value) => {
  expect(recoil(since, 0.3)).toBe(value);
});

test.each([
  [0, 0],
  [9, 1],
])('the gait blend at %d m/s is %d', (speed, blend) => {
  expect(gaitBlend(speed, 3)).toBe(blend);
});

test('the idle bob stays within one', () => {
  for (let t = 0; t < 10; t += 0.37) expect(Math.abs(idleBob(t, 1.2))).toBeLessThanOrEqual(1);
});
