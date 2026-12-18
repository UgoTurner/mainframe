import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { step } from './step';
import { all, newGame, players, run } from './testkit';
import type { DebugAction } from './types';

const debugCmd = (action: DebugAction) => [{ playerId: 0, cmd: { type: 'debug' as const, action } }];

test('every player gets the same start around their own base', () => {
  const s = newGame({ players: players(3) });
  for (const p of s.players) {
    expect(all(s, 'worker', p.id)).toHaveLength(3); expect(all(s, 'soldier', p.id)).toHaveLength(1); expect(p.color).toBe(p.id);
    const mf = s.entities.get(p.mainframeId)!; expect(Math.hypot(mf.x + 1.5 - (p.baseX + 0.5), mf.y + 1.5 - (p.baseY + 0.5))).toBeLessThan(1);
    expect(all(s, 'worker', p.id).every(w => Math.hypot(w.x - p.baseX, w.y - p.baseY) < 10)).toBe(true);
  }
});
test('the map has one rich deposit per player around the Mothership', () => {
  const s = newGame({ players: players(3) }); const c = s.map.size / 2;
  const rich = all(s, 'deposit').filter(d => d.amount === BALANCE.centre.depositAmount); expect(rich).toHaveLength(3);
  for (const d of rich) expect(Math.hypot(d.x + 0.5 - c, d.y + 0.5 - c)).toBeLessThan(BALANCE.centre.depositRadius + 1.5);
});
test('a wave sends each human to the base it was spawned for', () => {
  const s = newGame({ debug: true, humans: true, players: players(3) }); s.invincibleSocket = true; for (const e of all(s, 'soldier')) s.entities.delete(e.id);
  step(s, debugCmd({ type: 'startWave', n: 1 })); run(s, BALANCE.waves.spawnSpreadTicks + 1);
  for (const p of s.players) expect(all(s, 'pillard').filter(h => h.order?.type === 'unplug' && h.order.targetId === p.socketId)).toHaveLength(4);
});
test('an eliminated player can no longer give orders', () => {
  const s = newGame({ players: players(3) }); s.players[1]!.alive = false; const w = all(s, 'worker', 1)[0]!;
  step(s, [{ playerId: 1, cmd: { type: 'move', ids: [w.id], x: w.x + 3, y: w.y } }]); expect(w.order).toBeNull();
});
