import { expect, test } from 'vitest';
import { finalSpawnInterval, finalStrength, waveComposition } from './balance';
import { applyCommand } from './commands';
import { all, newGame, run } from './testkit';

// Spec §5.12 targets, adapted to stage 1 content.
test('a player who harvests and builds 3 turrets near the socket survives past wave 3', () => {
  const s = newGame(); const b = { x: s.players[0]!.baseX, y: s.players[0]!.baseY }; const ws = all(s, 'worker', 0); const ds = all(s, 'deposit');
  applyCommand(s, 0, { type: 'build', ids: [ws[0]!.id], kind: 'turret', x: b.x + 8, y: b.y - 3 });
  applyCommand(s, 0, { type: 'build', ids: [ws[1]!.id], kind: 'turret', x: b.x + 8, y: b.y + 2 });
  applyCommand(s, 0, { type: 'target', ids: [ws[2]!.id], targetId: ds[0]!.id, x: ds[0]!.x, y: ds[0]!.y });
  run(s, 600);
  applyCommand(s, 0, { type: 'build', ids: [ws[0]!.id], kind: 'turret', x: b.x + 3, y: b.y + 3 });
  applyCommand(s, 0, { type: 'target', ids: [ws[1]!.id], targetId: ds[1]!.id, x: ds[1]!.x, y: ds[1]!.y });
  expect(all(s, 'turret', 0)).toHaveLength(3);
  run(s, 5100);   // tick 5700: end of wave 3
  expect(s.outcome).toBeNull(); expect(s.players[0]!.alive).toBe(true);
});

test.each([[1, 4, 0, 0, 0], [2, 7, 2, 0, 0], [3, 10, 4, 0, 0], [4, 13, 6, 1, 0], [6, 19, 10, 2, 1], [8, 25, 14, 3, 2]])('wave %i is %i raiders, %i gunners, %i buggies, %i rams', (n, pillard, tireur, buggy, belier) => {
  expect(waveComposition(n)).toEqual({ pillard, tireur, buggy, belier });
});
test.each([[1000, 1], [14400, 1], [15600, 1.25], [18000, 1.75], [18300, 3.5], [19200, 28]])('finalStrength(%i) = %f', (tick, strength) => {
  expect(finalStrength(tick)).toBeCloseTo(strength, 9);
});
test('finalStrength stays finite long after 16:00', () => expect(Number.isFinite(finalStrength(36000))).toBe(true));
test.each([[0, 40], [199, 40], [200, 36], [1800, 4], [9000, 4]])('finalSpawnInterval(%i) = %i', (ticks, interval) => {
  expect(finalSpawnInterval(ticks)).toBe(interval);
});
