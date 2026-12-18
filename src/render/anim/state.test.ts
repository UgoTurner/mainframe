import { expect, test } from 'vitest';
import type { EntityView } from '../../net/protocol';
import { AnimStates, REST } from './state';

type OrderType = EntityView['orderType'];
const unit = (x: number, y = 0, orderType: OrderType = null) => [{ id: 1, x, y, orderType }];

function walk(states: AnimStates, from: number, to: number, frames: number, heading: number, frameMs = 100): void {
  for (let i = 1; i <= frames; i++) states.update(unit(from + ((to - from) * i) / frames), () => heading, frameMs);
}

test('moving forward one metre adds one metre to the odometer at the walking speed', () => {
  const s = new AnimStates();
  s.update(unit(0), () => 0, 16);
  walk(s, 0, 1, 10, 0);
  expect(s.get(1).odometer).toBeCloseTo(1, 5);
  expect(s.get(1).speed).toBeGreaterThan(0.9);
  expect(s.get(1).speed).toBeLessThan(1.1);
});

test('moving backward along the hull winds the odometer back', () => {
  const s = new AnimStates();
  s.update(unit(0), () => Math.PI, 16);
  walk(s, 0, 1, 10, Math.PI);
  expect(s.get(1).odometer).toBeCloseTo(-1, 5);
});

test('a unit appearing starts at rest', () => {
  const s = new AnimStates();
  s.update(unit(7), () => 0, 16);
  expect(s.get(1).odometer).toBe(0);
  expect(s.get(1).sinceShot).toBe(Infinity);
});

test('a jump of several metres in one frame does not feed the odometer', () => {
  const s = new AnimStates();
  s.update(unit(0), () => 0, 16);
  s.update(unit(10), () => 0, 16);
  expect(s.get(1).odometer).toBe(0);
  expect(s.get(1).speed).toBe(0);
});

test('a frame of several seconds keeps the speed bounded and every value finite', () => {
  const s = new AnimStates();
  s.update(unit(0), () => 0, 16);
  s.update(unit(1), () => 0.5, 5000);
  const a = s.get(1);
  expect(a.speed).toBeLessThanOrEqual(2 * (1 / 5));
  for (const v of Object.values(a)) if (typeof v === 'number') expect(Number.isNaN(v)).toBe(false);
});

// Map angles turn +x toward +y, which is +z in the scene; a model's yaw turns +x toward -z, hence the sign.
test('a shot turns the aim toward the target, in model yaw, and it comes back forward once the shooting stops', () => {
  const s = new AnimStates();
  s.update(unit(0), () => 0, 16);
  s.shot(1, Math.PI / 2);
  expect(s.get(1).sinceShot).toBe(0);
  for (let i = 0; i < 30; i++) s.update(unit(0), () => 0, 16);
  expect(s.get(1).aim).toBeCloseTo(-Math.PI / 2, 5);
  for (let i = 0; i < 30; i++) s.update(unit(0), () => 0, 100);
  expect(Math.abs(s.get(1).aim)).toBeLessThan(0.01);
});

test('a turret keeps its last aim once the shooting stops', () => {
  const s = new AnimStates();
  const turret = [{ id: 1, x: 0, y: 0, orderType: null, holdsAim: true }];
  s.update(turret, () => 0, 16);
  s.shot(1, Math.PI / 2);
  for (let i = 0; i < 30; i++) s.update(turret, () => 0, 100);
  expect(s.get(1).aim).toBeCloseTo(-Math.PI / 2, 5);
});

test('a producing building counts the time it spends working', () => {
  const s = new AnimStates();
  const factory = (producing: boolean) => [{ id: 1, x: 0, y: 0, orderType: null, producing }];
  s.update(factory(true), () => 0, 16);
  for (let i = 0; i < 10; i++) s.update(factory(true), () => 0, 100);
  for (let i = 0; i < 10; i++) s.update(factory(false), () => 0, 100);
  expect(s.get(1).worked).toBeCloseTo(1, 5);
  expect(s.get(1).working).toBe(false);
});

test.each<[OrderType, boolean]>([
  [null, false],
  ['move', false],
  ['attack', false],
  ['harvest', true],
  ['build', true],
  ['unplug', false],
])('a stopped unit with the order %s is working: %s', (orderType, working) => {
  const s = new AnimStates();
  s.update(unit(0, 0, orderType), () => 0, 16);
  s.update(unit(0, 0, orderType), () => 0, 16);
  expect(s.get(1).working).toBe(working);
});

test('a moving harvester is not working yet', () => {
  const s = new AnimStates();
  s.update(unit(0, 0, 'harvest'), () => 0, 16);
  for (let i = 1; i <= 10; i++) s.update(unit(i * 0.2, 0, 'harvest'), () => 0, 100);
  expect(s.get(1).working).toBe(false);
});

test('turning toward +y on the map steers in negative model yaw', () => {
  const s = new AnimStates();
  s.update(unit(0), () => 0, 16);
  for (let i = 1; i <= 5; i++) s.update(unit(0), () => i * 0.1, 100);
  expect(s.get(1).steer).toBeLessThan(0);
});

test('a unit gone from the list is forgotten', () => {
  const s = new AnimStates();
  s.update(unit(0), () => 0, 16);
  s.shot(1, 1);
  s.update([], () => 0, 16);
  expect(s.get(1)).toEqual(REST);
});
