import * as THREE from 'three';
import { expect, test } from 'vitest';
import { BALANCE } from '../../sim/balance';
import type { Kind } from '../../sim/types';
import { buildCable, depositVariants } from './base';
import { buildModel } from './index';
import { GONE_S, IGNITE_S, SHIP_LIFT, shipLift, shipThrust } from './race';
import { box, Kit, type Model } from './kit';
import { restPose } from '../anim/pose';
import { REST, type AnimState } from '../anim/state';

const posed = (m: Model, s: Partial<AnimState>) => {
  const pose = restPose(m);
  m.pose?.({ ...REST, ...s }, pose);
  return pose;
};

// [kind, its parts, a part the odometer moves, a part the aim turns]
const ANIMATED: [Kind, string[], string | null, string | null][] = [
  ['worker', ['hull', 'treadL', 'treadR', 'armL', 'armR'], 'treadL', null],
  ['soldier', ['hull', 'turret', 'thighL', 'shinL', 'thighR', 'shinR'], 'thighL', 'turret'],
  ['saboteur', ['hull', 'legFL', 'legFR', 'legBL', 'legBR', 'charge'], 'legFL', null],
  ['heavy', ['hull', 'treadL', 'treadR', 'turret', 'barrel'], 'treadL', 'turret'],
  ['pillard', ['hull', 'turret', 'legL', 'legR', 'armL', 'armR'], 'legL', 'turret'],
  ['tireur', ['hull', 'turret', 'legL', 'legR', 'armL', 'armR'], 'legL', 'turret'],
  ['buggy', ['hull', 'axleF', 'wheelFL', 'wheelFR', 'wheelsB'], 'wheelsB', null],
  ['belier', ['hull', 'axleF', 'wheelFL', 'wheelFR', 'wheelsM', 'wheelsB'], 'wheelsB', null],
  ['turret', ['hull', 'turret', 'barrel'], null, 'turret'],
  ['generator', ['hull', 'coil'], null, null],
  ['factory', ['hull', 'gear'], null, null],
  ['workshop', ['hull', 'arm'], null, null],
];

test.each(ANIMATED)('%s moves its parts', (kind, names, rolling, aiming) => {
  const m = buildModel(kind);
  expect(m.parts.map((p) => p.name)).toEqual(names);
  // A pose may write -0; any value within a nanometre or a nanoradian of zero is at rest.
  for (const p of Object.values(posed(m, {}))) {
    expect(p.hidden).toBe(false);
    for (const v of [p.rx, p.ry, p.rz, p.dx, p.dy, p.dz]) expect(Math.abs(v)).toBeLessThan(1e-9);
  }
  if (rolling) expect(posed(m, { odometer: 0.3, speed: BALANCE.kinds[kind].speed })[rolling]).not.toEqual(restPose(m)[rolling]);
  if (aiming) expect(posed(m, { aim: 1 })[aiming]!.ry).toBeCloseTo(1, 5);
  const firing = posed(m, { odometer: 0.7, speed: BALANCE.kinds[kind].speed, accel: 3, steer: 1, aim: 0.5, sinceShot: 0, time: 2.3, phase: 1, working: true });
  for (const p of Object.values(firing)) for (const v of Object.values(p)) expect(Number.isNaN(v)).toBe(false);
});

test.each(['buggy', 'belier'] as const)('%s steers its front axle into the turn', (kind) => {
  expect(posed(buildModel(kind), { steer: 1 }).axleF!.ry).toBeGreaterThan(0);
});

test('the three deposit variants are heaps in three tiers, each its own shape, without accent', () => {
  const variants = depositVariants();
  expect(variants).toHaveLength(3);
  for (const m of variants) {
    expect(m.parts.map((p) => p.name)).toEqual(['hull', 'mid', 'top']);
    expect(triangles(m.body)).toBeLessThanOrEqual(2500);
    expect(m.accent).toBeNull();
  }
  expect(new Set(variants.map((m) => triangles(m.body))).size).toBe(3);
});

test('the generator coil turns with time', () => {
  const m = buildModel('generator');
  expect(posed(m, { time: 1 }).coil!.ry).not.toBe(0);
});

test('time spent producing turns the factory gear faster', () => {
  const m = buildModel('factory');
  expect(Math.abs(posed(m, { time: 1, worked: 1 }).gear!.rz)).toBeGreaterThan(Math.abs(posed(m, { time: 1 }).gear!.rz));
});

test('the workshop crane swings with time: research never queues, so the workshop is never working', () => {
  expect(posed(buildModel('workshop'), { time: 1 }).arm!.ry).not.toBe(0);
});

test('a working worker moves its arms', () => {
  const m = buildModel('worker');
  expect(posed(m, { working: true, time: 0.4 }).armL).not.toEqual(posed(m, { time: 0.4 }).armL);
});

const KINDS = Object.keys(BALANCE.kinds) as Kind[];
const triangles = (g: THREE.BufferGeometry | null): number => !g ? 0 : (g.index ? g.index.count : g.getAttribute('position').count) / 3;
const REACH: Partial<Record<Kind, number>> = { heavy: 1, buggy: 1.5, belier: 2.2 };

test.each(KINDS)('%s has a well-formed model inside its bounds and budget', (kind) => {
  const m = buildModel(kind); const n = BALANCE.kinds[kind].footprint; const count = m.body.getAttribute('position').count;
  expect(m.body.getAttribute('normal').count).toBe(count); expect(m.body.getAttribute('color').count).toBe(count);
  m.body.computeBoundingBox(); const b = m.body.boundingBox!;
  expect(b.min.y).toBeGreaterThanOrEqual(-0.01); expect(m.height).toBeCloseTo(b.max.y, 1);
  expect(Math.max(-b.min.x, b.max.x, -b.min.z, b.max.z)).toBeLessThanOrEqual(n > 0 ? n / 2 + 0.05 : REACH[kind] ?? 0.8);
  expect(triangles(m.body) + triangles(m.accent)).toBeLessThanOrEqual(n > 0 ? 4000 : kind === 'buggy' || kind === 'belier' ? 3500 : 2500);
  expect(m.accent !== null).toBe(kind !== 'deposit');
  expect(m.parts[0]!.name).toBe('hull');
  expect(m.parts[0]!.parent).toBe(-1);
  m.parts.forEach((p, i) => { if (i > 0) { expect(p.parent).toBeGreaterThanOrEqual(0); expect(p.parent).toBeLessThan(i); } });
  expect(new Set(m.parts.map((p) => p.name)).size).toBe(m.parts.length);
  expect(m.parts.reduce((sum, p) => sum + triangles(p.body) + triangles(p.accent), 0)).toBe(triangles(m.body) + triangles(m.accent));
});

test('a kit with a part keeps its geometry out of the hull', () => {
  const m = new Kit().add(box(1, 1, 1), 0x808080, [0, 0.5, 0]).part('turret', [0, 1, 0]).add(box(0.5, 0.5, 0.5), 0x808080, [0, 1.25, 0]).build();
  expect(m.parts.map((p) => p.name)).toEqual(['hull', 'turret']);
  expect(m.parts[1]!.pivot).toEqual([0, 1, 0]);
  expect(m.parts[1]!.parent).toBe(0);
  expect(triangles(m.parts[0]!.body)).toBe(12);
  expect(triangles(m.parts[1]!.body)).toBe(12);
  expect(triangles(m.body)).toBe(24);
});

test('a kit can go back to an earlier part', () => {
  const m = new Kit().part('arm', [0, 0, 0]).add(box(1, 1, 1), 0x808080).use('hull').add(box(1, 1, 1), 0x808080).build();
  expect(triangles(m.parts[0]!.body)).toBe(12);
  expect(() => new Kit().use('unknown')).toThrow();
});

test('a part cannot hang from an unknown parent', () => {
  expect(() => new Kit().add(box(1, 1, 1), 0x808080).part('arm', [0, 0, 0], 'unknown')).toThrow();
});

test('the cable is a tube one metre long along +X, sagging in the middle', () => {
  const g = buildCable(); g.computeBoundingBox(); const b = g.boundingBox!;
  expect(b.max.x - b.min.x).toBeCloseTo(1.1, 1);
  const ends = g.getAttribute('position'); let lowMiddle = Infinity, lowEnd = Infinity;
  for (let i = 0; i < ends.count; i++) {
    const x = ends.getX(i), y = ends.getY(i);
    if (Math.abs(x - 0.5) < 0.05) lowMiddle = Math.min(lowMiddle, y);
    if (x < 0.02) lowEnd = Math.min(lowEnd, y);
  }
  expect(lowMiddle).toBeLessThan(lowEnd - 0.1);
  expect(lowMiddle).toBeGreaterThan(0.15);
});

test.each(['worker', 'soldier', 'saboteur', 'heavy', 'pipewelder'] as const)('%s wears team paint, on its turret too when it has one', (kind) => {
  const m = buildModel(kind);
  expect(triangles(m.team)).toBeGreaterThanOrEqual(24);
  const turret = m.parts.find((p) => p.name === 'turret');
  if (turret) expect(turret.team).not.toBeNull();
});

// Heights before the redress: health bars and hit effects hang on them.
test.each([['pillard', 1.76], ['tireur', 1.61], ['buggy', 1.55], ['belier', 2.21]] as const)('%s wears war paint and keeps its height', (kind, height) => {
  const m = buildModel(kind);
  expect(triangles(m.team)).toBeGreaterThanOrEqual(24);
  expect(Math.abs(m.height - height) / height).toBeLessThanOrEqual(0.1);
});

const extent = (m: Model): THREE.Box3 => { m.body.computeBoundingBox(); return m.body.boundingBox!; };
test('the race models: a towering mothership, a relay on its 2×2 pad, a segment filling its cell', () => {
  const ship = buildModel('mothership'), relay = extent(buildModel('socket')), pipe = extent(buildModel('pipeline'));
  expect(ship.height).toBeGreaterThanOrEqual(3 * buildModel('mainframe').height);
  expect(Math.min(-extent(ship).min.x, extent(ship).max.x, -extent(ship).min.z, extent(ship).max.z)).toBeGreaterThan(4);
  expect(Math.min(-relay.min.x, relay.max.x, -relay.min.z, relay.max.z)).toBeGreaterThan(0.85);
  expect(Math.min(-pipe.min.x, pipe.max.x, -pipe.min.z, pipe.max.z)).toBeGreaterThan(0.49);
  expect(ANIMATED.find(([k]) => k === 'worker')![1]).toEqual(buildModel('pipewelder').parts.map(p => p.name));
});

// The relic sits on its pad until it wakes, rises over a few seconds onto its hover field, then burns away.
test.each([
  [null, 0, 0], [0, 0, 0], [2, 0, SHIP_LIFT / 2], [IGNITE_S, 0, SHIP_LIFT], [IGNITE_S + 2, 0, SHIP_LIFT + 14],
])('the mothership %s s after waking floats %s m up at time %s', (awake, time, lift) => {
  expect(shipLift(awake, time)).toBeCloseTo(lift, 5);
});

test('the mothership lights its engines before leaving and is far above its pad once gone', () => {
  expect(shipThrust(null)).toBe(0);
  expect(shipThrust(IGNITE_S - 1)).toBe(0);
  expect(shipThrust(IGNITE_S + 1)).toBe(1);
  expect(shipLift(GONE_S, 0)).toBeGreaterThan(60);
});
