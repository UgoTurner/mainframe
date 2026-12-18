import { expect, test } from 'vitest';
import { centerOf, removeEntity, spawnEntity } from './state';
import { all, newGame, only, run } from './testkit';
import { HUMANS } from './types';
import type { GameState } from './types';

function lonePillardAtSocket(s: GameState) {
  for (const e of [...all(s, 'soldier', 0)]) removeEntity(s, e.id);
  const so = centerOf(only(s, 'socket', 0)); return spawnEntity(s, 'pillard', HUMANS, so.x + 1, so.y);
}
test('a pillard unplugs the socket in 4 seconds', () => {
  const s = newGame({ humans: true }); lonePillardAtSocket(s); run(s, 5); expect(s.unplug.has(0)).toBe(true);
  run(s, 70); expect(s.players[0]!.alive).toBe(true);
  run(s, 15); expect(s.players[0]!.alive).toBe(false); expect(s.outcome).toEqual({ winner: null, uploaded: false }); expect(all(s, 'worker', 0)).toHaveLength(0);
});
test('killing the channeler resets the progress', () => {
  const s = newGame({ humans: true }); const p = lonePillardAtSocket(s); run(s, 50); removeEntity(s, p.id); run(s, 2); expect(s.unplug.has(0)).toBe(false);
  lonePillardAtSocket(s); run(s, 60); expect(s.players[0]!.alive).toBe(true);
});
test('invincibleSocket blocks elimination', () => {
  const s = newGame({ humans: true }); s.invincibleSocket = true; lonePillardAtSocket(s); run(s, 400); expect(s.players[0]!.alive).toBe(true);
});
test('invincibleSocket stops channeling, and switching it off restarts from 0', () => {
  const s = newGame({ humans: true }); lonePillardAtSocket(s); run(s, 20); expect(s.unplug.has(0)).toBe(true);
  s.invincibleSocket = true; run(s, 1); expect(s.events).toContainEqual({ type: 'unplugStop', playerId: 0 });
  run(s, 199); expect(s.unplug.size).toBe(0);
  s.invincibleSocket = false; run(s, 80); expect(s.players[0]!.alive).toBe(true);
  run(s, 1); expect(s.players[0]!.alive).toBe(false);
});
