import { expect, test } from 'vitest';
import { BALANCE } from './balance';
import { spawnEntity } from './state';
import { step } from './step';
import { all, newGame, run } from './testkit';
import { HUMANS } from './types';
import type { PlayerState } from './types';
import { inBaseZone, zonePoint } from './zone';

const at = (p: PlayerState, beyond: number, angle = 0) => zonePoint(p, angle, -beyond);
const far = (p: PlayerState) => at(p, 5);

test('orders outside the base zone are refused while the storm blows', () => {
  const s = newGame(); const p = s.players[0]!; const w = all(s, 'worker')[0]!;
  step(s, [{ playerId: 0, cmd: { type: 'move', ids: [w.id], ...far(p) } }]);
  expect(w.order).toBeNull(); expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'storm' });
  step(s, [{ playerId: 0, cmd: { type: 'move', ids: [w.id], x: p.baseX + 20, y: p.baseY } }]); expect(w.order?.type).toBe('move');
});
test('the storm warns at 2:45 and lifts at 3:00, once', () => {
  const s = newGame(); s.invincibleSocket = true; s.invincibleUnits = true; const seen: string[] = [];
  for (let i = 0; i < BALANCE.storm.liftAtTick + 10; i++) { step(s); for (const e of s.events) if (e.type.startsWith('storm')) seen.push(`${e.type}@${s.tick}`); }
  expect(seen).toEqual([`stormWarning@${BALANCE.storm.warnAtTick}`, `stormLifted@${BALANCE.storm.liftAtTick}`]); expect(s.stormActive).toBe(false);
  const w = all(s, 'worker')[0]!;
  step(s, [{ playerId: 0, cmd: { type: 'move', ids: [w.id], ...far(s.players[0]!) } }]); expect(w.order?.type).toBe('move');
});
test('a robot outside its zone is called back, and a soldier does not chase out of it', () => {
  const s = newGame(); const p = s.players[0]!; const w = all(s, 'worker')[0]!; ({ x: w.x, y: w.y } = at(p, 6));
  run(s, BALANCE.storm.recallEveryTicks + 1); expect(w.order?.type).toBe('move'); run(s, 100); expect(inBaseZone(p, w.x, w.y)).toBe(true);
  const soldier = all(s, 'soldier')[0]!; const post = at(p, -2); soldier.x = soldier.postX = post.x; soldier.y = soldier.postY = post.y; soldier.order = null;
  const raider = at(p, 4.5); spawnEntity(s, 'pillard', HUMANS, raider.x, raider.y).order = null;
  run(s, 10); expect(soldier.order).toBeNull();
});
test('debug can lift the storm early', () => {
  const s = newGame({ debug: true }); step(s, [{ playerId: 0, cmd: { type: 'debug', action: { type: 'liftStorm' } } }]);
  expect(s.stormActive).toBe(false); expect(s.events).toContainEqual({ type: 'stormLifted' });
  run(s, 5); expect(s.events.some(e => e.type === 'stormLifted')).toBe(false);
});

test('the storm recalls every kind of robot', () => {
  const s = newGame(); const p = s.players[0]!;
  const out = [0, 1.3, 2.6, 3.9, 5.2].flatMap(a => (['saboteur', 'heavy'] as const).map(k => { const q = at(p, 5.5, a); return spawnEntity(s, k, 0, q.x, q.y); }));
  run(s, BALANCE.storm.recallEveryTicks + 1); for (const e of out) expect(e.order?.type).toBe('move');
  run(s, 200); for (const e of out) expect(inBaseZone(p, e.x, e.y)).toBe(true);
});
