import { expect, test } from 'vitest';
import { bankGeometry, bankSize, driftGeometry } from './footing';

// Faces turned down would be culled and the bank would vanish; a visible outer edge would draw a seam on the sand.
test.each([2, 3, 12])('the bank of a %i-cell building faces the sky and fades into the ground at its foot', (n) => {
  const g = bankGeometry(n);
  const normal = g.getAttribute('normal'), pos = g.getAttribute('position'), color = g.getAttribute('color');
  let up = 0;
  for (let i = 0; i < normal.count; i++) up += normal.getY(i);
  expect(up / normal.count).toBeGreaterThan(0.5);
  const outer = pos.count / 4;
  for (let i = pos.count - outer; i < pos.count; i++) {
    expect(pos.getY(i)).toBe(0);
    expect(color.getW(i)).toBe(0);
  }
  for (let i = 0; i < outer; i++) expect(pos.getY(i)).toBeLessThanOrEqual(bankSize(n).height * 1.35 + 1e-6);
});

// An L of walls has an inner and an outer corner, which a square bank never meets.
test('the drift against walls of any outline faces the sky, stands against them and fades out before the next cell', () => {
  const walls = new Set(['2,2', '3,2', '2,3']), height = 0.3;
  const g = driftGeometry(6, (cx, cy) => (walls.has(`${cx},${cy}`) ? height : 0));
  const normal = g.getAttribute('normal'), pos = g.getAttribute('position'), color = g.getAttribute('color'), index = g.getIndex()!;
  let highest = 0;
  for (let k = 0; k < index.count; k++) {
    const i = index.getX(k), x = pos.getX(i), z = pos.getZ(i);
    expect(normal.getY(i)).toBeGreaterThan(0.5);
    highest = Math.max(highest, pos.getY(i));
    const away = Math.min(...[...walls].map((w) => w.split(',').map(Number)).map(([cx, cy]) => Math.hypot(Math.max(cx! - x, 0, x - cx! - 1), Math.max(cy! - z, 0, z - cy! - 1))));
    if (away >= 1) { expect(pos.getY(i)).toBe(0); expect(color.getW(i)).toBe(0); }
  }
  expect(highest).toBeGreaterThan(height * 0.7); expect(highest).toBeLessThanOrEqual(height * 1.3 + 1e-6);
});
