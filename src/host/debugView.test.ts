import { expect, test } from 'vitest';
import { spawnEntity } from '../sim/state';
import { step } from '../sim/step';
import { all, newGame } from '../sim/testkit';
import { HUMANS } from '../sim/types';
import { makeDebugView } from './debugView';

test('orders point at their target and the field is sent once per version', () => {
  const s = newGame(); const p = s.players[0]!; const soldier = all(s, 'soldier', 0)[0]!; const worker = all(s, 'worker', 0)[0]!;
  const foe = spawnEntity(s, 'pillard', HUMANS, p.baseX + 20.5, p.baseY + 0.5);
  step(s, [{ playerId: 0, cmd: { type: 'target', ids: [soldier.id], targetId: foe.id, x: foe.x, y: foe.y } }, { playerId: 0, cmd: { type: 'move', ids: [worker.id], x: p.baseX + 5, y: p.baseY + 5 } }]);
  const v = makeDebugView(s, 0, -1);
  expect(v.orders).toContainEqual([soldier.id, foe.id, foe.x, foe.y]); expect(v.orders).toContainEqual([worker.id, 0, p.baseX + 5, p.baseY + 5]);
  const f = v.field!; expect(f.player).toBe(0); expect(f.dirs).toHaveLength(f.size * f.size); expect(f.dirs).toMatch(/^[0-8]+$/); expect(f.dirs).toMatch(/[1-8]/);
  expect(makeDebugView(s, 0, f.version).field).toBeNull();
});
