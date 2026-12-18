import { expect, test } from 'vitest';
import { applyCommand } from './commands';
import { findPath, isWalkable } from './pathfinding';
import { moveToward } from './systems/movement';
import { removeEntity, spawnEntity } from './state';
import { BALANCE } from './balance';
import { liftStorm } from './systems/storm';
import { all, newGame, players, run } from './testkit';
import { HUMANS } from './types';

test('a worker walks to its destination at 4 m/s', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; const b = s.players[0]!; w.x = b.baseX + 10.5; w.y = b.baseY + 10.5; const x0 = w.x, y0 = w.y;
  applyCommand(s, 0, { type: 'move', ids: [w.id], x: x0 + 8, y: y0 });
  run(s, 20); expect(Math.hypot(w.x - x0, w.y - y0)).toBeCloseTo(4, 0);
  run(s, 40); expect(Math.hypot(w.x - (x0 + 8), w.y - y0)).toBeLessThan(0.5); expect(w.order).toBeNull();
});
test('paths go around buildings', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; w.x = 50.5; w.y = 50.5;
  for (let i = -3; i <= 3; i++) spawnEntity(s, 'barricade', 0, Math.floor(w.x) + 3, Math.floor(w.y) + i);
  const p = findPath(s, w.x, w.y, w.x + 6, w.y)!;
  expect(p).not.toBeNull(); for (const c of p) expect(isWalkable(s, Math.floor(c.x), Math.floor(c.y))).toBe(true);
});
test('findPath returns null when the goal is sealed off', () => {
  const s = newGame(); const gx = 50, gy = 70;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) spawnEntity(s, 'barricade', 0, gx + dx, gy + dy);
  expect(findPath(s, 60, 50, gx + 0.5, gy + 0.5)).toBeNull();
});
test('commands naming dead, unknown or foreign entities are ignored', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; const pill = spawnEntity(s, 'pillard', HUMANS, 30, 30);
  removeEntity(s, w.id);
  expect(() => applyCommand(s, 0, { type: 'move', ids: [w.id, 99999, pill.id], x: 10, y: 10 })).not.toThrow();
  expect(pill.order?.type).not.toBe('move');
  expect(() => applyCommand(s, 0, { type: 'target', ids: [99999], targetId: 88888, x: 0, y: 0 })).not.toThrow();
});
test.each([[1000, 1000], [-1e6, 3], [-40, -290]])('a move to (%f, %f), far off the map, is planned at once toward the rim', (x, y) => {
  const s = newGame({ players: players(4) }); liftStorm(s); const ws = all(s, 'worker', 0);
  const t0 = performance.now(); applyCommand(s, 0, { type: 'move', ids: ws.map(w => w.id), x, y });
  expect(performance.now() - t0).toBeLessThan(1000 / BALANCE.tickRate);
  for (const w of ws) expect(w.path).not.toBeNull();
});
test('units moved to one point end on distinct cells around it', () => {
  const s = newGame(); const ws = all(s, 'worker', 0); const gx = s.players[0]!.baseX + 10.5, gy = s.players[0]!.baseY + 10.5;
  applyCommand(s, 0, { type: 'move', ids: ws.map(w => w.id), x: gx, y: gy }); run(s, 200);
  expect(new Set(ws.map(w => `${Math.floor(w.x)},${Math.floor(w.y)}`)).size).toBe(3);
  for (const w of ws) expect(Math.hypot(w.x - gx, w.y - gy)).toBeLessThanOrEqual(2);
});
test('a target the selection cannot act on becomes a move toward the cursor', () => {
  const s = newGame(); const b = { x: s.players[0]!.baseX, y: s.players[0]!.baseY };
  const [w1, w2] = all(s, 'worker', 0); const so = all(s, 'soldier', 0)[0]!;
  const pill = spawnEntity(s, 'pillard', HUMANS, b.x + 20, b.y); const d = all(s, 'deposit')[0]!;
  const t = spawnEntity(s, 'turret', 0, b.x + 5, b.y + 5);
  const cases = [
    { ids: [w1!.id], target: pill, x: pill.x, y: pill.y },
    { ids: [so.id], target: d, x: d.x + 0.5, y: d.y + 0.5 },
    { ids: [w2!.id], target: t, x: t.x + 1, y: t.y + 1 },
  ];
  for (const c of cases) {
    applyCommand(s, 0, { type: 'target', ids: c.ids, targetId: c.target.id, x: c.x, y: c.y });
    expect(s.entities.get(c.ids[0]!)!.order).toEqual({ type: 'move', x: c.x, y: c.y });
  }
});
test('a cloned state evolves like its source', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; w.x = 50.5; w.y = 50.5;
  for (let i = -3; i <= 3; i++) spawnEntity(s, 'barricade', 0, 54, 50 + i);
  applyCommand(s, 0, { type: 'move', ids: [w.id], x: 58.5, y: 50.5 });
  run(s, 5);
  const c = structuredClone(s);
  const cw = c.entities.get(w.id)!;
  expect(cw.path).toEqual(w.path); expect(cw.path!.length).toBeGreaterThan(1);
  expect([cw.pathVersion, cw.pathGoalX, cw.pathGoalY]).toEqual([w.pathVersion, w.pathGoalX, w.pathGoalY]);
  run(s, 25); run(c, 25);
  expect(c.entities.get(w.id)!.x).toBe(w.x); expect(c.entities.get(w.id)!.y).toBe(w.y);
});
test('a worker replans when a barricade appears across its path', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; const b = s.players[0]!; const x0 = b.baseX + 10, y0 = b.baseY + 10; w.x = x0 + 0.5; w.y = y0 + 0.5;
  applyCommand(s, 0, { type: 'move', ids: [w.id], x: x0 + 8.5, y: y0 + 0.5 });
  run(s, 5);
  for (let i = -3; i <= 3; i++) spawnEntity(s, 'barricade', 0, x0 + 4, y0 + i);
  run(s, 100);
  expect(Math.hypot(w.x - (x0 + 8.5), w.y - (y0 + 0.5))).toBeLessThan(0.5); expect(w.order).toBeNull();
});
test('moveToward returns false toward an enclosed target and does not replan every tick', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; w.x = 60.5; w.y = 50.5;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) spawnEntity(s, 'barricade', 0, 50 + dx, 70 + dy);
  expect(moveToward(s, w, 50.5, 70.5, 0.1)).toBe(false);
  expect(w.path).toBeNull(); expect(w.pathVersion).toBe(s.gridVersion);
  expect(moveToward(s, w, 50.5, 70.5, 0.1)).toBe(false);
  expect([w.x, w.y]).toEqual([60.5, 50.5]);
});
test('moveToward plans toward a new target after arriving elsewhere in the same grid version', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; const b = s.players[0]!; const x0 = b.baseX + 10, y0 = b.baseY + 10; w.x = x0 + 0.5; w.y = y0 + 0.5;
  applyCommand(s, 0, { type: 'move', ids: [w.id], x: x0 + 4.5, y: y0 + 0.5 });
  run(s, 40); expect(w.order).toBeNull();
  const before = Math.hypot(w.x - (x0 + 4.5), w.y - (y0 + 8.5));
  for (let i = 0; i < 10; i++) moveToward(s, w, x0 + 4.5, y0 + 8.5, 0.1);
  expect(Math.hypot(w.x - (x0 + 4.5), w.y - (y0 + 8.5))).toBeLessThan(before - 1);
});
