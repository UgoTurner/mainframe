import { expect, test } from 'vitest';
import { createColony, LIFT_AT_TICK, RAID_AT_TICK } from './colony';

test('the scripted colony grows, repels the raid of the rival colony and welds its line to the Mothership', () => {
  const c = createColony(0);
  const count = (kind: string): number => [...c.state.entities.values()].filter((e) => e.kind === kind && e.owner === 0 && e.buildProgress >= 1).length;
  const humans = (): number => [...c.state.entities.values()].filter((e) => e.owner === 1 && (e.kind === 'soldier' || e.kind === 'heavy') && Math.hypot(e.x - c.base.x, e.y - c.base.y) < 60).length;
  const denied: string[] = [];
  const run = (until: () => boolean, max: number): void => {
    for (let i = 0; i < max && !until(); i++) for (const e of c.step()) if (e.type === 'denied') denied.push(`${c.state.tick}:${e.reason}`);
  };
  run(() => c.state.tick >= RAID_AT_TICK, RAID_AT_TICK);
  expect({ generator: count('generator'), factory: count('factory'), workshop: count('workshop'), turret: count('turret'), barricade: count('barricade') })
    .toEqual({ generator: 6, factory: 1, workshop: 1, turret: 4, barricade: 12 });
  expect(count('soldier')).toBeGreaterThanOrEqual(5);
  run(() => c.state.tick >= RAID_AT_TICK + 2, 2);
  expect(humans()).toBe(10);
  run(() => c.state.tick >= LIFT_AT_TICK, LIFT_AT_TICK);
  expect(humans()).toBe(0);
  run(() => c.beat() === 'done', 12000);
  expect(denied.slice(0, 5)).toEqual([]);
  expect(c.state.outcome).toEqual({ winner: 0, uploaded: true });
  expect(c.lineProgress()).toBeCloseTo(1, 5);
  expect(count('worker')).toBe(9);
  expect(c.state.tick).toBeLessThan(11000);
});
