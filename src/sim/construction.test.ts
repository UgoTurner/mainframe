import { expect, test } from 'vitest';
import { applyCommand } from './commands';
import { canPlace } from './placement';
import { removeEntity, spawnEntity } from './state';
import { all, newGame, only, run } from './testkit';
import type { GameState } from './types';

function base(s: GameState) { return { x: s.players[0]!.baseX, y: s.players[0]!.baseY }; }
test('canPlace enforces zone, obstacles and the generator cap', () => {
  const s = newGame(); const b = base(s);
  expect(canPlace(s, 0, 'turret', b.x + 10, b.y + 10)).toBe('ok');
  expect(canPlace(s, 0, 'turret', b.x + 45, b.y)).toBe('zone');
  expect(canPlace(s, 0, 'turret', b.x - 1, b.y - 1)).toBe('blocked');               // on the mainframe
  for (let i = 0; i < 6; i++) spawnEntity(s, 'generator', 0, b.x - 20 + i * 3, b.y + 20);
  expect(canPlace(s, 0, 'generator', b.x + 10, b.y + 10)).toBe('cap');
});
test('a turret costs 40 materials and 20 electricity and takes 8 seconds for one worker', () => {
  const s = newGame(); const b = base(s); const w = all(s, 'worker', 0)[0]!; w.x = b.x + 9; w.y = b.y + 10;
  applyCommand(s, 0, { type: 'build', ids: [w.id], kind: 'turret', x: b.x + 10, y: b.y + 10 });
  expect(s.players[0]!.materials).toBe(60); expect(s.players[0]!.electricity).toBe(30);
  const t = only(s, 'turret', 0); expect(t.buildProgress).toBe(0);
  run(s, 150); expect(t.buildProgress).toBeLessThan(1);
  run(s, 30); expect(t.buildProgress).toBe(1); expect(t.hp).toBe(200); expect(w.order).toBeNull();
});
test('an unaffordable or misplaced building is denied and costs nothing', () => {
  const s = newGame(); const b = base(s); const w = all(s, 'worker', 0)[0]!; s.players[0]!.materials = 5;
  applyCommand(s, 0, { type: 'build', ids: [w.id], kind: 'barricade', x: b.x + 10, y: b.y });
  expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'cost' });
  s.players[0]!.materials = 100;
  applyCommand(s, 0, { type: 'build', ids: [w.id], kind: 'barricade', x: b.x + 50, y: b.y });
  expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'zone' });
  expect(all(s, 'barricade', 0)).toHaveLength(0); expect(s.players[0]!.materials).toBe(100);
});
test('an idle worker repairs a damaged building nearby at 20 hp per second', () => {
  const s = newGame(); const b = base(s); const t = spawnEntity(s, 'turret', 0, b.x + 5, b.y + 5); t.hp = 100;
  const w = all(s, 'worker', 0)[0]!; w.x = b.x + 4; w.y = b.y + 7;
  run(s, 200); expect(t.hp).toBe(200);
});
test('two workers add up, progress clamps at 1 and both orders end', () => {
  const s = newGame(); const b = base(s); const [w1, w2] = all(s, 'worker', 0);
  for (const w of [w1!, w2!]) { w.x = b.x + 9; w.y = b.y + 10; }
  applyCommand(s, 0, { type: 'build', ids: [w1!.id, w2!.id], kind: 'turret', x: b.x + 10, y: b.y + 10 });
  const t = only(s, 'turret', 0);
  run(s, 1); expect(t.buildProgress).toBeCloseTo(2 / 160, 10); expect(t.hp).toBeCloseTo(20 + 180 * 2 / 160, 5);
  run(s, 100); expect(t.buildProgress).toBe(1); expect(t.hp).toBe(200);
  expect(w1!.order).toBeNull(); expect(w2!.order).toBeNull();
});
test('a building removed while a worker walks to it ends the order', () => {
  const s = newGame(); const b = base(s); const w = all(s, 'worker', 0)[0]!; w.x = b.x + 20; w.y = b.y + 20;
  applyCommand(s, 0, { type: 'build', ids: [w.id], kind: 'barricade', x: b.x + 10, y: b.y });
  run(s, 3); expect(w.order).not.toBeNull();
  removeEntity(s, only(s, 'barricade', 0).id);
  expect(() => run(s, 2)).not.toThrow(); expect(w.order).toBeNull();
});
test('target gives a build order on an own unfinished building and still harvests deposits', () => {
  const s = newGame(); const b = base(s); const w = all(s, 'worker', 0)[0]!;
  const g = spawnEntity(s, 'generator', 0, b.x + 10, b.y + 10); g.buildProgress = 0.5;
  applyCommand(s, 0, { type: 'target', ids: [w.id], targetId: g.id, x: g.x, y: g.y });
  expect(w.order).toEqual({ type: 'build', targetId: g.id });
  const d = all(s, 'deposit')[0]!;
  applyCommand(s, 0, { type: 'target', ids: [w.id], targetId: d.id, x: d.x, y: d.y });
  expect(w.order).toEqual({ type: 'harvest', targetId: d.id });
});
test('auto-repair ignores an unfinished building in range', () => {
  const s = newGame(); const b = base(s); const t = spawnEntity(s, 'turret', 0, b.x + 5, b.y + 5); t.buildProgress = 0.5; t.hp = 50;
  const w = all(s, 'worker', 0)[0]!; w.x = b.x + 4; w.y = b.y + 7;
  run(s, 20); expect(t.hp).toBe(50); expect(t.buildProgress).toBe(0.5);
});
test('a worker given two placements in a row finishes both', () => {
  const s = newGame(); const b = base(s); const w = all(s, 'worker', 0)[0]!; w.x = b.x + 9; w.y = b.y + 10;
  applyCommand(s, 0, { type: 'build', ids: [w.id], kind: 'turret', x: b.x + 10, y: b.y + 10 });
  applyCommand(s, 0, { type: 'build', ids: [w.id], kind: 'generator', x: b.x + 13, y: b.y + 10 });
  run(s, 600);
  expect(only(s, 'turret', 0).buildProgress).toBe(1); expect(only(s, 'generator', 0).buildProgress).toBe(1);
});
test('a player demolishes its own barricades for half their scrap, never a rival\'s', () => {
  const s = newGame({ players: [{ name: 'A', color: 0 }, { name: 'B', color: 1 }] }); const b = base(s);
  const mine = spawnEntity(s, 'barricade', 0, b.x + 10, b.y + 10), theirs = spawnEntity(s, 'barricade', 1, b.x + 12, b.y + 10);
  const before = s.players[0]!.materials;
  applyCommand(s, 0, { type: 'demolish', ids: [mine.id, theirs.id, mine.id] });
  expect(s.entities.has(mine.id)).toBe(false); expect(s.entities.has(theirs.id)).toBe(true);
  expect(s.players[0]!.materials).toBe(before + 5);
  expect(canPlace(s, 0, 'barricade', b.x + 10, b.y + 10)).toBe('ok');
});
