import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { createGame } from './state';
import { generateMap } from './map';
import { inBaseZone, zonePoint, zoneRadius } from './zone';

const angles = Array.from({ length: 360 }, (_, i) => (i * Math.PI) / 180);

test('the zone radius stays within 32 and 48 metres and is not a circle', () => {
  for (const n of [1, 2, 5, 10]) for (const b of generateMap(7, n).bases) {
    const base = { baseX: b.x, baseY: b.y };
    const radii = angles.map((a) => zoneRadius(base, a));
    expect(Math.min(...radii)).toBeGreaterThanOrEqual(32);
    expect(Math.max(...radii)).toBeLessThanOrEqual(48);
    expect(Math.max(...radii) - Math.min(...radii)).toBeGreaterThan(6);
  }
});

test('two bases get two shapes, and the same base always the same', () => {
  const a = { baseX: 130, baseY: 60 }, b = { baseX: 60, baseY: 130 };
  expect(zoneRadius(a, 1)).toBe(zoneRadius({ ...a }, 1));
  expect(angles.some((t) => Math.abs(zoneRadius(a, t) - zoneRadius(b, t)) > 2)).toBe(true);
});

test('a point is inside up to the radius along its bearing, and zonePoint lands on it', () => {
  const base = { baseX: 100, baseY: 100 };
  for (const a of [0, 1, 2.5, 4, 5.5]) {
    const r = zoneRadius(base, a);
    expect(inBaseZone(base, 100 + Math.cos(a) * (r - 0.1), 100 + Math.sin(a) * (r - 0.1))).toBe(true);
    expect(inBaseZone(base, 100 + Math.cos(a) * (r + 0.1), 100 + Math.sin(a) * (r + 0.1))).toBe(false);
    const p = zonePoint(base, a, 3);
    expect(Math.hypot(p.x - 100, p.y - 100)).toBeCloseTo(r - 3, 6);
  }
  expect(inBaseZone(base, 100, 100)).toBe(true);
});

test('every base starts with its deposits, robots and socket inside its zone', () => {
  for (const seed of [1, 7, 42]) for (const n of [1, 2, 4, 10]) {
    const s = createGame({ seed, players: Array.from({ length: n }, (_, i) => ({ name: `p${i}`, color: i })), debug: false });
    for (const p of s.players) {
      const mine = [...s.entities.values()].filter((e) => e.owner === p.id);
      for (const e of mine) expect(inBaseZone(p, e.x, e.y)).toBe(true);
      const deposits = [...s.entities.values()].filter((e) => e.kind === 'deposit' && inBaseZone(p, e.x + 0.5, e.y + 0.5));
      expect(deposits.length).toBeGreaterThanOrEqual(BALANCE.depositsPerBase);
    }
  }
});
