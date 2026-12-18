import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { findPath, flowFieldFor } from './pathfinding';
import { spawnEntity } from './state';
import { step } from './step';
import { all, newGame, players, run } from './testkit';
import { HUMANS } from './types';

const ten = (humans = false) => newGame({ debug: true, humans, players: players(10) });

// Review Focus 5
test('a building far from a base leaves that base\'s flow field alone', () => {
  const s = ten(); const f0 = flowFieldFor(s, 0); const other = s.players[5]!, mine = s.players[0]!;
  spawnEntity(s, 'barricade', 5, other.baseX + 10, other.baseY + 10); expect(flowFieldFor(s, 0)).toBe(f0);
  spawnEntity(s, 'barricade', 0, mine.baseX + 10, mine.baseY + 10); expect(flowFieldFor(s, 0)).not.toBe(f0);
  expect(f0.size).toBeLessThanOrEqual(2 * BALANCE.flow.radius + 1);
});
test('a human outside the field window still walks to the socket', () => {
  const s = ten(); s.invincibleSocket = true; const p = s.players[0]!; const socket = s.entities.get(p.socketId)!;
  const h = spawnEntity(s, 'pillard', HUMANS, p.baseX - BALANCE.flow.radius - 20.5, p.baseY + 0.5); h.order = { type: 'unplug', targetId: socket.id };
  const d0 = Math.hypot(h.x - socket.x, h.y - socket.y); run(s, 200); expect(Math.hypot(h.x - socket.x, h.y - socket.y)).toBeLessThan(d0 - 20);
});
test('a robot finds its way across the largest map, quickly', () => {
  const s = ten(); const a = s.players[0]!, b = s.players[5]!; const go = () => findPath(s, a.baseX + 4.5, a.baseY + 4.5, b.baseX + 4.5, b.baseY + 4.5);
  expect(go()).not.toBeNull(); const t0 = performance.now(); for (let i = 0; i < 20; i++) go(); expect((performance.now() - t0) / 20).toBeLessThan(25);
});
test('a ten-player game with a big wave steps fast enough for the host', () => {
  const s = ten(true); s.invincibleSocket = true; step(s, [{ playerId: 0, cmd: { type: 'debug', action: { type: 'startWave', n: 8 } } }]);
  const t0 = performance.now(); run(s, 600); const perStep = (performance.now() - t0) / 600;
  expect(all(s, 'pillard').length).toBeGreaterThan(100); expect(perStep).toBeLessThan(10);
});
