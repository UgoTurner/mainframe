import { expect, test } from 'vitest';
import { Headings } from './heading';

test('a unit turns toward its motion, keeps its heading when it stops, and snaps when it aims', () => {
  const h = new Headings(); const at = (x: number, y: number) => [{ id: 1, kind: 'soldier' as const, x, y }];
  h.update(at(10, 10), 50); for (let i = 1; i <= 40; i++) h.update(at(10, 10 + i * 0.1), 50);
  expect(h.get(1)).toBeCloseTo(Math.PI / 2, 1);
  for (let i = 0; i < 20; i++) h.update(at(10, 14), 50); expect(h.get(1)).toBeCloseTo(Math.PI / 2, 1);
  h.aim(1, 0, 14); expect(Math.abs(h.get(1))).toBeCloseTo(Math.PI, 5);
  h.update([], 50); expect(h.get(1)).toBe(0);
});

test('buildings never turn, turrets included: a turret aims with its head part', () => {
  const h = new Headings(); h.update([{ id: 1, kind: 'turret', x: 10, y: 10 }, { id: 2, kind: 'factory', x: 20, y: 20 }], 50);
  h.aim(1, 10, 21); h.aim(2, 20, 30); expect(h.get(1)).toBe(0); expect(h.get(2)).toBe(0);
});
