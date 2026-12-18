import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { cellIndex } from './map';
import { isWalkable, nearestCellWhere } from './pathfinding';
import { centerOf, removeEntity, spawnEntity } from './state';
import { step } from './step';
import { fire } from './systems/combat';
import { humansTargeting, startWave } from './systems/waves';
import { all, newGame, only, players, run } from './testkit';
import { HUMANS } from './types';
import type { GameState } from './types';

test('the clock follows the timeline', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true;
  run(s, 1199); expect(s.phase).toBe('build'); expect(s.waveNumber).toBe(0);
  run(s, 1); expect(s.phase).toBe('wave'); expect(s.waveNumber).toBe(1); expect(s.phaseEndsTick).toBe(2100);
  run(s, 900); expect(s.phase).toBe('build'); expect(s.phaseEndsTick).toBe(3000);
  run(s, 900); expect(s.waveNumber).toBe(2);
});
test('wave 1 sends 4 pillards from the two announced directions', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true; s.invincibleUnits = false; const dirs = [...s.nextWaveDirs];
  for (const e of [...all(s, 'soldier', 0)]) removeEntity(s, e.id);
  run(s, 1200); expect(s.pendingSpawns).toHaveLength(4); expect(new Set(s.pendingSpawns.map(p => p.dir))).toEqual(new Set(dirs));
  run(s, 601); expect(s.pendingSpawns).toHaveLength(0); expect(all(s, 'pillard', HUMANS)).toHaveLength(4);
});
test('no more than 40 humans target one base', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true; for (const e of [...all(s, 'soldier', 0)]) removeEntity(s, e.id);
  startWave(s, 30); run(s, 700); expect([...s.entities.values()].filter(e => e.owner === HUMANS).length).toBeLessThanOrEqual(40);
});
test('the final phase starts at 12:00', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true; s.tick = 14399; run(s, 1);
  expect(s.phase).toBe('final'); expect(s.phaseEndsTick).toBe(18000); expect(s.events).toContainEqual({ type: 'finalStart' });
});
// Review Focus 1
test('a debug final at 1000 announces itself and starts at plain strength', () => {
  const s = newGame({ debug: true, humans: true }); s.invincibleSocket = true; s.tick = 1000;
  step(s, [{ playerId: 0, cmd: { type: 'debug', action: { type: 'startFinal' } } }]);
  expect(s.events).toContainEqual({ type: 'finalStart' }); expect(s.finalSpawn.nextTick).toBe(1001 + 40);
  const p = s.players[0]!; const wall = spawnEntity(s, 'barricade', 0, p.baseX + 10, p.baseY + 10); wall.buildProgress = 1;
  fire(s, spawnEntity(s, 'pillard', HUMANS, p.baseX + 12, p.baseY + 10), wall); expect(wall.hp).toBe(wall.maxHp - 3);
});
test.each([[2, 1], [1, 0]])('a final wave of %i players overruns %i times at 15:00', (n, expected) => {
  const s = newGame({ players: players(n), humans: true }); s.invincibleSocket = true; s.tick = 17999;
  let overruns = 0;
  // A finished game no longer steps, so its last events would be counted again.
  for (let i = 0; i <= 100 && !s.outcome; i++) { step(s); overruns += s.events.filter(e => e.type === 'overrun').length; }
  expect(overruns).toBe(expected);
});
// Review Focus 5
test('the overrun final wave keeps 40 humans at most on one base', () => {
  const s = newGame({ players: players(2), humans: true }); s.invincibleSocket = true; s.tick = 24000;
  for (let i = 0; i < 400; i++) { step(s); for (const p of s.players) expect(humansTargeting(s, p.socketId)).toBeLessThanOrEqual(40); }
  expect(s.phase).toBe('final');
});
test('a pillard walks to the socket', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true; for (const e of [...all(s, 'soldier', 0)]) removeEntity(s, e.id);
  const so = centerOf(only(s, 'socket', 0)); const p = spawnEntity(s, 'pillard', HUMANS, so.x + 30, so.y);
  run(s, 300); expect(Math.hypot(p.x - so.x, p.y - so.y)).toBeLessThanOrEqual(BALANCE.unplugReach + 0.1);
});
// Review Focus 2
test('humans break through a fully walled socket', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true; for (const e of [...all(s, 'soldier', 0), ...all(s, 'worker', 0)]) removeEntity(s, e.id);
  const sock = only(s, 'socket', 0);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
    if (Math.max(Math.abs(dx), Math.abs(dy)) === 2 && isWalkable(s, sock.x + dx, sock.y + dy)) spawnEntity(s, 'barricade', 0, sock.x + dx, sock.y + dy).buildProgress = 1;
  const walls = all(s, 'barricade', 0).length; const so = centerOf(sock);
  const p = spawnEntity(s, 'pillard', HUMANS, so.x + 20, so.y);
  expect(() => run(s, 3000)).not.toThrow();
  expect(all(s, 'barricade', 0).length).toBeLessThan(walls); expect(Math.hypot(p.x - so.x, p.y - so.y)).toBeLessThanOrEqual(1.5);
});
test('after a debug wave the clock continues from that wave', () => {
  const s = newGame({ debug: true, humans: true }); s.invincibleSocket = true;
  run(s, 100); startWave(s, 5);
  run(s, 901); expect(s.phase).toBe('build'); expect(s.phaseEndsTick).toBe(101 + 1800);
  run(s, 900); expect(s.phase).toBe('wave'); expect(s.waveNumber).toBe(6);
});

const bare = () => { const s = newGame({ humans: true }); s.invincibleSocket = true; for (const e of [...all(s, 'soldier', 0), ...all(s, 'worker', 0)]) removeEntity(s, e.id); return s; };
// Snapped to a walkable cell: 30 m from the base there can be a ruin.
const far = (s: GameState, kind: 'buggy' | 'belier', dx: number, dy = 0) => {
  const p = s.players[0]!; const c = nearestCellWhere(s, p.baseX + dx, p.baseY + dy, (x, y) => isWalkable(s, x, y))!;
  return spawnEntity(s, kind, HUMANS, c.cx + 0.5, c.cy + 0.5);
};

test('a buggy drops its 2 pillards near the socket, once, and does not unplug', () => {
  const s = bare(); s.invincibleSocket = false; const b = far(s, 'buggy', 36); run(s, 200);
  expect(all(s, 'pillard', HUMANS)).toHaveLength(2); expect(b.cargo).toBe(0);
  for (const p of all(s, 'pillard')) removeEntity(s, p.id); run(s, 200);
  expect(all(s, 'pillard')).toHaveLength(0); expect(s.players[0]!.alive).toBe(true);
});
test('a ram truck goes for the barricades first and flattens them', () => {
  const s = bare(); const p = s.players[0]!;
  const gen = spawnEntity(s, 'generator', 0, p.baseX + 11, p.baseY + 6), wall = spawnEntity(s, 'barricade', 0, p.baseX + 6, p.baseY + 6);
  far(s, 'belier', 30, 6);   // the generator stands between the truck and the barricade
  for (let i = 0; i < 1000 && s.entities.has(wall.id); i++) step(s);
  expect(s.entities.has(wall.id)).toBe(false); expect(gen.hp).toBe(gen.maxHp);
  run(s, 600); expect(s.entities.has(gen.id)).toBe(false);
});
// Review Focus 3
test('a ram truck with nothing to ram, or an unreachable aim, walks to the socket', () => {
  const empty = bare(); const t1 = far(empty, 'belier', 30); const so1 = centerOf(only(empty, 'socket', 0));
  expect(() => run(empty, 1500)).not.toThrow(); expect(Math.hypot(t1.x - so1.x, t1.y - so1.y)).toBeLessThanOrEqual(BALANCE.unplugReach + 0.1); expect(empty.unplug.size).toBe(0);
  // A turret that does not shoot, sealed behind two rings of ruins: the truck can neither reach it nor hit it from outside.
  const s = bare(); const p = s.players[0]!; const tx = p.baseX - 9, ty = p.baseY + 7; const turret = spawnEntity(s, 'turret', 0, tx, ty); turret.buildProgress = 0.5;
  for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) if (dx < 0 || dx > 1 || dy < 0 || dy > 1) s.map.blocked[cellIndex(s.map, tx + dx, ty + dy)] = 1;
  s.gridVersion++; const t2 = far(s, 'belier', -30, 7); const so2 = centerOf(only(s, 'socket', 0));
  expect(() => run(s, 1500)).not.toThrow(); expect(Math.hypot(t2.x - so2.x, t2.y - so2.y)).toBeLessThanOrEqual(BALANCE.unplugReach + 0.1); expect(turret.hp).toBe(turret.maxHp);
});
