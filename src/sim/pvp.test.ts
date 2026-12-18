import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { spawnEntity } from './state';
import { step } from './step';
import { all, newGame, players, run } from './testkit';

const game = (n: number) => { const s = newGame({ debug: true, players: players(n) }); s.stormActive = false; return s; };
const unplug = (playerId: number) => ({ playerId: 0, cmd: { type: 'debug' as const, action: { type: 'unplugPlayer' as const, playerId } } });

test('turrets fire at enemy robots on their own; soldiers do not pick enemy buildings by themselves', () => {
  const s = game(2); const b = s.players[1]!; const t = spawnEntity(s, 'turret', 1, b.baseX + 10, b.baseY + 10);
  const raider = spawnEntity(s, 'soldier', 0, t.x + 5.5, t.y + 0.5); run(s, 40);
  expect(raider.hp).toBeLessThan(raider.maxHp); expect(t.hp).toBe(t.maxHp);
});
test('a soldier ordered onto an enemy building destroys it; a socket cannot be attacked', () => {
  const s = game(2); const b = s.players[1]!; for (const e of [...all(s, 'worker', 1), ...all(s, 'soldier', 1)]) s.entities.delete(e.id);
  const wall = spawnEntity(s, 'barricade', 1, b.baseX + 10, b.baseY + 10); const raider = spawnEntity(s, 'soldier', 0, wall.x + 4.5, wall.y + 0.5);
  step(s, [{ playerId: 0, cmd: { type: 'target', ids: [raider.id], targetId: wall.id, x: wall.x, y: wall.y } }]);
  expect(raider.order).toEqual({ type: 'attack', targetId: wall.id }); run(s, 450); expect(s.entities.has(wall.id)).toBe(false);
  step(s, [{ playerId: 0, cmd: { type: 'target', ids: [raider.id], targetId: b.socketId, x: raider.x, y: raider.y } }]);
  expect(raider.order?.type).not.toBe('attack');
});
// Review Focus 1
test('eliminating a player mid-build leaves nothing of it and no order pointing at its entities', () => {
  const s = game(3); const b = s.players[1]!; const worker = all(s, 'worker', 1)[0]!;
  step(s, [{ playerId: 1, cmd: { type: 'build', ids: [worker.id], kind: 'barricade', x: b.baseX + 8, y: b.baseY + 8 } }]);
  const site = all(s, 'barricade', 1)[0]!; expect(worker.order).toEqual({ type: 'build', targetId: site.id });
  const biter = spawnEntity(s, 'soldier', 0, site.x + 3.5, site.y + 0.5); biter.order = { type: 'attack', targetId: site.id };
  step(s, [unplug(1)]); expect(() => run(s, 5)).not.toThrow();
  expect([...s.entities.values()].filter(e => e.owner === 1)).toHaveLength(0); expect(s.entities.has(b.socketId)).toBe(false);
  for (const e of s.entities.values()) if (e.order && 'targetId' in e.order) expect(s.entities.has(e.order.targetId)).toBe(true);
  expect(s.outcome).toBeNull();
});
test('the last living mainframe wins', () => {
  const s = game(3); step(s, [unplug(1)]); expect(s.outcome).toBeNull(); step(s, [unplug(2)]); expect(s.outcome).toEqual({ winner: 0, uploaded: false });
  const solo = game(1); step(solo, [unplug(0)]); expect(solo.outcome).toEqual({ winner: null, uploaded: false });
});
test('the last two players eliminated in the same tick make a draw', () => {
  const s = game(2); step(s, [unplug(0), unplug(1)]); expect(s.outcome).toEqual({ winner: null, uploaded: false });
});
test('a mainframe dies under an explicit attack order and its owner is eliminated', () => {
  const s = game(2); const mf = s.entities.get(s.players[1]!.mainframeId)!;
  for (const e of all(s, 'soldier', 1)) s.entities.delete(e.id);
  const army = Array.from({ length: 10 }, (_, i) => spawnEntity(s, 'soldier', 0, mf.x - 3.5 + (i % 5), mf.y - 2.5 - Math.floor(i / 5)));
  step(s, [{ playerId: 0, cmd: { type: 'target', ids: army.map(e => e.id), targetId: mf.id, x: mf.x, y: mf.y } }]);
  for (let i = 0; i < 3000 && !s.outcome; i++) step(s);
  expect(s.outcome).toEqual({ winner: 0, uploaded: false }); expect([...s.entities.values()].some(e => e.owner === 1)).toBe(false);
});
test('combat robots never pick a mainframe on their own', () => {
  const s = game(2); const mf = s.entities.get(s.players[1]!.mainframeId)!;
  for (let i = 0; i < 10; i++) spawnEntity(s, 'soldier', 0, mf.x - 3.5 + (i % 5), mf.y - 2.5 - Math.floor(i / 5));
  for (const e of [...all(s, 'soldier', 1), ...all(s, 'worker', 1)]) s.entities.delete(e.id);
  run(s, 200); expect(mf.hp).toBe(mf.maxHp);
});
test('a one-colony game does not end on its own', () => {
  const s = game(1); run(s, 400); expect(s.outcome).toBeNull();
});
test('a heavy triples its damage on buildings and not on robots', () => {
  const s = game(2); const b = s.players[1]!; for (const e of [...all(s, 'worker', 1), ...all(s, 'soldier', 1)]) s.entities.delete(e.id);
  const wall = spawnEntity(s, 'barricade', 1, b.baseX + 10, b.baseY + 10); const heavy = spawnEntity(s, 'heavy', 0, wall.x + 4.5, wall.y + 0.5);
  step(s, [{ playerId: 0, cmd: { type: 'target', ids: [heavy.id], targetId: wall.id, x: wall.x, y: wall.y } }]);
  expect(heavy.order).toEqual({ type: 'attack', targetId: wall.id });
  for (let i = 0; i < 100 && wall.hp === wall.maxHp; i++) step(s); expect(wall.hp).toBe(wall.maxHp - 3 * BALANCE.kinds.heavy.damage);
  const prey = spawnEntity(s, 'worker', 1, heavy.x - 4, heavy.y); prey.hp = prey.maxHp = 1000;
  s.entities.delete(wall.id); for (let i = 0; i < 100 && prey.hp === 1000; i++) step(s); expect(prey.hp).toBe(1000 - BALANCE.kinds.heavy.damage);
});
