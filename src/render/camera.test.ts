import { expect, test } from 'vitest';
import { generateMap } from '../sim/map';
import { inBaseZone, zoneRadius } from '../sim/zone';
import { RtsCamera } from './camera';

const map = generateMap(7, 2);
const base = { baseX: map.bases[0]!.x, baseY: map.bases[0]!.y };

test('panBy moves the target by metres', () => {
  const c = new RtsCamera(map); c.focus(100, 100); c.panBy(5, -3);
  expect(c.target).toEqual({ x: 105, y: 97 });
});

test('with a zone the target stops on its outline, without one only on the map edge', () => {
  const c = new RtsCamera(map); c.setBounds(base); c.focus(base.baseX, base.baseY);
  c.panBy(200, 0);
  expect(c.target.x - base.baseX).toBeCloseTo(zoneRadius(base, 0), 3);
  expect(inBaseZone(base, c.target.x - 0.01, c.target.y)).toBe(true);
  c.setBounds(null); c.panBy(10000, 0);
  expect(c.target.x).toBe(map.size);
});

test('a cinematic shot ignores the player and glides onto its point until released', () => {
  const c = new RtsCamera(map); c.setBounds(base); c.focus(base.baseX, base.baseY);
  const ship = map.size / 2;
  c.frame(ship, ship, 44);
  c.focus(0, 0); c.panBy(50, 50);
  for (let i = 0; i < 300; i++) c.update(16, { panX: 1, panY: 1, zoom: 1 });
  expect(c.target.x).toBeCloseTo(ship, 1);
  expect(c.target.y).toBeCloseTo(ship, 1);
  c.release(); c.focus(10, 10);
  expect(c.target).toEqual({ x: 10, y: 10 });
});
