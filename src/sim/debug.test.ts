import { expect, test } from 'vitest';
import { applyCommand } from './commands';
import { all, newGame, only } from './testkit';

test('debug actions are ignored outside debug games', () => {
  const s = newGame(); applyCommand(s, 0, { type: 'debug', action: { type: 'give', electricity: 500, materials: 500 } });
  expect(s.players[0]!.materials).toBe(100);
});
test('debug actions work in debug games', () => {
  const s = newGame({ debug: true });
  applyCommand(s, 0, { type: 'debug', action: { type: 'give', electricity: 500, materials: 500 } }); expect(s.players[0]!.materials).toBe(600);
  applyCommand(s, 0, { type: 'debug', action: { type: 'startWave', n: 5 } }); expect(s.waveNumber).toBe(5); expect(s.phase).toBe('wave');
  applyCommand(s, 0, { type: 'debug', action: { type: 'spawn', kind: 'turret', owner: 0, x: 70, y: 70 } }); expect(only(s, 'turret', 0).buildProgress).toBe(1);
  applyCommand(s, 0, { type: 'debug', action: { type: 'kill', ids: [only(s, 'turret', 0).id] } }); expect(all(s, 'turret', 0)).toHaveLength(0);
  const mf = only(s, 'mainframe', 0); const socket = only(s, 'socket', 0);
  applyCommand(s, 0, { type: 'debug', action: { type: 'kill', ids: [mf.id, socket.id] } }); expect(s.entities.has(mf.id)).toBe(true); expect(s.entities.has(socket.id)).toBe(true);
  applyCommand(s, 0, { type: 'debug', action: { type: 'spawn', kind: 'barricade', owner: 0, x: 70.7, y: 71.2 } }); expect(only(s, 'barricade', 0)).toMatchObject({ x: 70, y: 71 });
  applyCommand(s, 0, { type: 'debug', action: { type: 'spawn', kind: 'turret', owner: 0, x: mf.x, y: mf.y } }); expect(all(s, 'turret', 0)).toHaveLength(0);
  applyCommand(s, 0, { type: 'debug', action: { type: 'invincibleSocket', on: true } }); expect(s.invincibleSocket).toBe(true);
  applyCommand(s, 0, { type: 'debug', action: { type: 'startFinal' } }); expect(s.phase).toBe('final'); const finalSpawn = { ...s.finalSpawn };
  s.tick += 100; applyCommand(s, 0, { type: 'debug', action: { type: 'startFinal' } }); expect(s.finalSpawn).toEqual(finalSpawn);
});
