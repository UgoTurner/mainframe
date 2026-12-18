import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { cellIndex, generateMap, relayGap } from './map';

test('same seed gives the same map', () => {
  expect(generateMap(5, 1).blocked).toEqual(generateMap(5, 1).blocked);
});
test('the solo base sits on the ring like any other', () => {
  const m = generateMap(1, 1); const c = m.size / 2;
  expect(Math.hypot(m.bases[0]!.x - c, m.bases[0]!.y - c)).toBeCloseTo(BALANCE.soloRing, 0);
});
test('the playable map is a disc', () => {
  const m = generateMap(4, 3); const c = m.size / 2;
  for (let cy = 0; cy < m.size; cy++) for (let cx = 0; cx < m.size; cx++)
    if (Math.hypot(cx + 0.5 - c, cy + 0.5 - c) > m.radius) expect(m.blocked[cellIndex(m, cx, cy)]).toBe(1);
});
test.each([2, 3, 5, 6, 7, 8, 9, 10])('every relay is the same number of segments from the hull or its docking arm, never more than the duel, %i players', (n) => {
  const m = generateMap(1, n);
  const gaps = m.bases.map(b => relayGap(m, b));
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1);
  expect(m.lineGap).toBe(BALANCE.pipeline.maxLineGap);
});
test('a duel needs no docking arm; with ten players each arm is a ruin-free run of cells covering the rest of the way', () => {
  expect(generateMap(1, 2).arms.some(a => a === 1)).toBe(false);
  const m = generateMap(1, 10);
  let cells = 0;
  m.arms.forEach((a, i) => {
    if (!a) return;
    cells++;
    expect(m.blocked[i]).toBe(0);
  });
  expect(cells).toBe(10 * (285 - BALANCE.pipeline.maxLineGap));
});
test('no ruin within 16 m of a base', () => {
  const m = generateMap(3, 4);
  for (const b of m.bases) for (let dy = -16; dy <= 16; dy++) for (let dx = -16; dx <= 16; dx++)
    if (dx * dx + dy * dy <= 256) expect(m.blocked[cellIndex(m, b.x + dx, b.y + dy)]).toBe(0);
});
test('ruins exist beyond 45 m of every base', () => {
  const m = generateMap(1, 1);
  let far = 0;
  for (let cy = 0; cy < m.size; cy++) for (let cx = 0; cx < m.size; cx++) {
    if (m.blocked[cellIndex(m, cx, cy)] && m.bases.every(b => (cx - b.x) ** 2 + (cy - b.y) ** 2 > 45 * 45)) far++;
  }
  expect(far).toBeGreaterThan(0);
});
test.each([[1, 1], [3, 2], [7, 4]])('every walkable cell is reachable from base 0 (4-connected), seed %i, %i players', (seed, n) => {
  const m = generateMap(seed, n);
  const seen = new Uint8Array(m.size * m.size);
  const stack = [cellIndex(m, m.bases[0]!.x, m.bases[0]!.y)]; seen[stack[0]!] = 1;
  while (stack.length) {
    const i = stack.pop()!; const cx = i % m.size, cy = Math.floor(i / m.size);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= m.size || y >= m.size) continue;
      const j = cellIndex(m, x, y);
      if (!seen[j] && !m.blocked[j]) { seen[j] = 1; stack.push(j); }
    }
  }
  for (let i = 0; i < seen.length; i++) if (!m.blocked[i]) expect(seen[i]).toBe(1);
  for (const b of m.bases) expect(seen[cellIndex(m, b.x, b.y)]).toBe(1);
});
test.each([1, 2, 4, 10].flatMap(n => [[1, n], [7, n]]))('ruins cover 2 to 25 percent of the map and reach far from bases, seed %i, %i players', (seed, n) => {
  const m = generateMap(seed, n);
  let count = 0, far = 0;
  for (let cy = 0; cy < m.size; cy++) for (let cx = 0; cx < m.size; cx++) {
    if (!m.blocked[cellIndex(m, cx, cy)]) continue;
    count++;
    if (m.bases.every(b => (cx - b.x) ** 2 + (cy - b.y) ** 2 > 45 * 45)) far++;
  }
  const frac = count / (m.size * m.size);
  expect(frac).toBeGreaterThanOrEqual(0.02); expect(frac).toBeLessThanOrEqual(0.25);
  expect(far).toBeGreaterThan(0);
});
