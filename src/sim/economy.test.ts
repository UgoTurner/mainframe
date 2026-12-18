import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { applyCommand } from './commands';
import { removeEntity, spawnEntity } from './state';
import { step } from './step';
import { all, newGame, only, run } from './testkit';

test('the mainframe gives 2 electricity per second', () => {
  const s = newGame(); run(s, 200); expect(s.players[0]!.electricity).toBeCloseTo(70, 5);
});
test('an operational generator adds 1 per second, an unfinished one nothing', () => {
  const s = newGame(); spawnEntity(s, 'generator', 0, 70, 70).buildProgress = 1; spawnEntity(s, 'generator', 0, 74, 70).buildProgress = 0.5;
  run(s, 200); expect(s.players[0]!.electricity).toBeCloseTo(80, 5);
});
test('harvesting moves materials from the deposit to the player', () => {
  const s = newGame(); const w = all(s, 'worker', 0)[0]!; const d = all(s, 'deposit')[0]!; const start = d.amount;
  applyCommand(s, 0, { type: 'target', ids: [w.id], targetId: d.id, x: d.x, y: d.y }); run(s, 600);
  // The mainframe's passive income is not harvested material.
  const gained = Math.round(s.players[0]!.materials - 100 - BALANCE.mainframeMaterialIncome * 600 / BALANCE.tickRate); expect(gained).toBeGreaterThan(0); expect(gained % 5).toBe(0);
  expect(d.amount).toBe(start - gained);
});
test('workers move on when a deposit runs out', () => {
  const s = newGame(); const [a] = all(s, 'deposit'); const w = all(s, 'worker', 0)[0]!;
  a!.amount = 5; applyCommand(s, 0, { type: 'target', ids: [w.id], targetId: a!.id, x: a!.x, y: a!.y }); run(s, 600);
  expect(s.entities.has(a!.id)).toBe(false); expect(w.order?.type).toBe('harvest');
  for (const d of all(s, 'deposit')) removeEntity(s, d.id); run(s, 5); expect(w.order).toBeNull();
});
test('the mainframe produces a worker in 6 seconds for 20 electricity', () => {
  const s = newGame(); const mf = only(s, 'mainframe', 0);
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' });
  expect(s.players[0]!.electricity).toBe(30); run(s, 119); expect(all(s, 'worker', 0)).toHaveLength(3);
  run(s, 2); expect(all(s, 'worker', 0)).toHaveLength(4);
});
test('production is denied without resources or above the cap', () => {
  const s = newGame(); const mf = only(s, 'mainframe', 0); s.players[0]!.electricity = 10;
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' });
  expect(mf.queue).toHaveLength(0); expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'cost' });
  s.players[0]!.electricity = 999; for (let i = 0; i < 26; i++) spawnEntity(s, 'worker', 0, 62, 50);
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' });
  expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'cap' });
});
test('the mainframe refuses soldiers, the factory refuses workers', () => {
  const s = newGame(); s.players[0]!.electricity = 999; s.players[0]!.materials = 999;
  const mf = only(s, 'mainframe', 0); const f = spawnEntity(s, 'factory', 0, 70, 70); f.buildProgress = 1;
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'soldier' });
  applyCommand(s, 0, { type: 'produce', buildingId: f.id, kind: 'worker' });
  expect(mf.queue).toHaveLength(0); expect(f.queue).toHaveLength(0);
});
test('a production loop waits for resources and never overdraws', () => {
  const s = newGame(); s.invincibleSocket = true; const p = s.players[0]!; p.electricity = 35; p.materials = 15;
  const f = spawnEntity(s, 'factory', 0, p.baseX + 10, p.baseY + 10); f.buildProgress = 1;
  applyCommand(s, 0, { type: 'setLoop', buildingId: f.id, kind: 'soldier' });
  for (let i = 0; i < 2000; i++) { run(s, 1); expect(p.electricity).toBeGreaterThanOrEqual(0); expect(p.materials).toBeGreaterThanOrEqual(0); }
  // Materials bind (10 per soldier, 15 at start plus the passive income); the start soldier counts too.
  expect(all(s, 'soldier', 0)).toHaveLength(1 + Math.floor((15 + BALANCE.mainframeMaterialIncome * 2000 / BALANCE.tickRate) / 10));
});
test('a produced robot stays on its spawn cell until a rally point is set', () => {
  const s = newGame(); s.stormActive = false; s.players[0]!.electricity = 999; const mf = only(s, 'mainframe', 0);
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' }); run(s, 121);
  const known = new Set(all(s, 'worker', 0).slice(0, 3).map(w => w.id));
  const first = all(s, 'worker', 0).find(w => !known.has(w.id))!;
  expect(first.order).toBeNull(); expect(first.postX).toBe(first.x); expect(first.postY).toBe(first.y);
  applyCommand(s, 0, { type: 'setRally', buildingId: mf.id, x: 30, y: 30 });
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' }); run(s, 121);
  const second = all(s, 'worker', 0).find(w => !known.has(w.id) && w.id !== first.id)!;
  expect(second.order).toEqual({ type: 'move', x: 30, y: 30 });
});
test('two robots produced back to back appear on different cells', () => {
  const s = newGame(); s.players[0]!.electricity = 999; const mf = only(s, 'mainframe', 0); const known = new Set(all(s, 'worker', 0).map(w => w.id));
  applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' }); applyCommand(s, 0, { type: 'produce', buildingId: mf.id, kind: 'worker' });
  run(s, 242);
  const made = all(s, 'worker', 0).filter(w => !known.has(w.id)); expect(made).toHaveLength(2);
  expect(`${Math.floor(made[0]!.x)},${Math.floor(made[0]!.y)}`).not.toBe(`${Math.floor(made[1]!.x)},${Math.floor(made[1]!.y)}`);
});

test('saboteurs and heavies count toward the 30-robot cap', () => {
  const s = newGame(); const p = s.players[0]!; p.electricity = 999;
  for (let i = 0; i < 13; i++) { spawnEntity(s, 'saboteur', 0, 70.5, 70.5); spawnEntity(s, 'heavy', 0, 71.5, 70.5); }
  step(s, [{ playerId: 0, cmd: { type: 'produce', buildingId: p.mainframeId, kind: 'worker' } }]);
  expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'cap' });
});
test('a workshop is placed like any building', () => {
  const s = newGame(); const p = s.players[0]!; p.materials = 999; p.electricity = 999; const w = all(s, 'worker', 0)[0]!;
  step(s, [{ playerId: 0, cmd: { type: 'build', ids: [w.id], kind: 'workshop', x: p.baseX + 6, y: p.baseY + 6 } }]);
  expect(only(s, 'workshop', 0).buildProgress).toBe(0); expect(p.materials).toBeCloseTo(899, 0);
});
test('the factory makes heavies only with a finished workshop', () => {
  const s = newGame(); const p = s.players[0]!; p.materials = 999; p.electricity = 999;
  const f = spawnEntity(s, 'factory', 0, p.baseX + 10, p.baseY + 10);
  const ask = (kind: 'heavy') => step(s, [{ playerId: 0, cmd: { type: 'produce', buildingId: f.id, kind } }]);
  ask('heavy'); expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'locked' }); expect(f.queue).toHaveLength(0);
  const w = spawnEntity(s, 'workshop', 0, p.baseX - 12, p.baseY + 10); w.buildProgress = 0.5; ask('heavy'); expect(f.queue).toHaveLength(0);
  w.buildProgress = 1; ask('heavy'); expect(f.queue.map(q => q.kind)).toEqual(['heavy']);
  removeEntity(s, w.id); ask('heavy'); expect(f.queue).toHaveLength(1);
  run(s, BALANCE.kinds.heavy.buildTicks + 2);
  expect(all(s, 'heavy', 0)).toHaveLength(1);
});

test('a produced robot appears south of its building, the side the camera sees, one cell clear of its wall', () => {
  const s = newGame(); const p = s.players[0]!; p.electricity = p.materials = 1000; const m = s.entities.get(p.mainframeId)!;
  for (let i = 0; i < 3; i++) {
    const before = new Set(s.entities.keys());
    step(s, [{ playerId: 0, cmd: { type: 'produce', buildingId: m.id, kind: 'worker' } }]);
    run(s, BALANCE.kinds.worker.buildTicks + 1);
    const born = [...s.entities.values()].find((e) => !before.has(e.id) && e.kind === 'worker')!;
    expect(born.y).toBeGreaterThan(m.y + BALANCE.kinds.mainframe.footprint + 1);
  }
});

test('a building walled in on its south side still produces', () => {
  const s = newGame(); const p = s.players[0]!; p.electricity = p.materials = 1000; const m = s.entities.get(p.mainframeId)!; const n = BALANCE.kinds.mainframe.footprint;
  for (let cy = Math.floor(m.y) + n; cy < s.map.size; cy++) for (let cx = 0; cx < s.map.size; cx++) s.map.blocked[cy * s.map.size + cx] = 1;
  const count = all(s, 'worker').length;
  step(s, [{ playerId: 0, cmd: { type: 'produce', buildingId: m.id, kind: 'worker' } }]);
  run(s, BALANCE.kinds.worker.buildTicks + 1);
  expect(all(s, 'worker')).toHaveLength(count + 1);
});
