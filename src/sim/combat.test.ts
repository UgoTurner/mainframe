import { expect, test } from 'vitest';
import { HUMANS } from './types';
import { removeEntity, spawnEntity } from './state';
import { newGame, only, run } from './testkit';
import { fire } from './systems/combat';

test('a turret kills a pillard in range', () => {
  const s = newGame({ humans: true }); const b = s.players[0]!; const t = spawnEntity(s, 'turret', 0, b.baseX + 10, b.baseY + 10); t.buildProgress = 1;
  const p = spawnEntity(s, 'pillard', HUMANS, b.baseX + 16, b.baseY + 11); run(s, 100);
  expect(s.entities.has(p.id)).toBe(false);
});
test('an unfinished turret does not shoot', () => {
  const s = newGame(); removeEntity(s, only(s, 'soldier', 0).id); const t = spawnEntity(s, 'turret', 0, 70, 70); t.buildProgress = 0.5;
  const p = spawnEntity(s, 'tireur', HUMANS, 76, 71); const hp = p.hp; run(s, 20); expect(p.hp).toBe(hp);
});
test('a soldier engages then returns to its post', () => {
  const s = newGame(); const so = only(s, 'soldier', 0); const px = so.postX, py = so.postY;
  const p = spawnEntity(s, 'pillard', HUMANS, so.x + 11, so.y); p.hp = 16;
  run(s, 200); expect(s.entities.has(p.id)).toBe(false); expect(Math.hypot(so.x - px, so.y - py)).toBeLessThan(1);
});
test('a tireur damages a turret from 8 metres', () => {
  const s = newGame(); const t = spawnEntity(s, 'turret', 0, 70, 70); t.buildProgress = 1;
  spawnEntity(s, 'tireur', HUMANS, 78.5, 71); run(s, 40); expect(t.hp).toBeLessThan(200);
});
test('invincibleUnits protects player entities only', () => {
  const s = newGame(); s.invincibleUnits = true; const t = spawnEntity(s, 'turret', 0, 70, 70); t.buildProgress = 1;
  const h = spawnEntity(s, 'tireur', HUMANS, 78.5, 71); run(s, 200); expect(t.hp).toBe(200); expect(s.entities.has(h.id)).toBe(false);
});
test.each([['final', 5 / 3.5, 10.5], ['wave', 5, 3]] as const)('in phase %s at 15:15 a turret shot removes %f hp from a pillard, a pillard blow %f from a barricade', (phase, toPillard, toWall) => {
  const s = newGame(); s.phase = phase; s.tick = 18300;
  const t = spawnEntity(s, 'turret', 0, 70, 70); t.buildProgress = 1; const wall = spawnEntity(s, 'barricade', 0, 80, 70); wall.buildProgress = 1;
  const p = spawnEntity(s, 'pillard', HUMANS, 76, 71);
  fire(s, t, p); expect(p.maxHp - p.hp).toBeCloseTo(toPillard, 9);
  fire(s, p, wall); expect(wall.maxHp - wall.hp).toBeCloseTo(toWall, 9);
});
