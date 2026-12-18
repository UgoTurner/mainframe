import { expect, test } from 'vitest';
import { HUMANS, type EntityId, type Kind, type PlayerId } from '../sim/types';
import { buildCues, cuesFor, spawnCues, type CueContext } from './cues';

const ENTS = new Map<EntityId, { kind: Kind; owner: PlayerId; x: number; y: number }>([
  [1, { kind: 'turret', owner: 0, x: 10, y: 10 }], [2, { kind: 'pillard', owner: HUMANS, x: 20, y: 12 }], [3, { kind: 'heavy', owner: 1, x: 30, y: 30 }], [4, { kind: 'socket', owner: 0, x: 11, y: 11 }],
]);
const ctx = (visible: CueContext['visible'] = () => true): CueContext => ({ entity: (id) => ENTS.get(id), visible, localPlayer: 0, base: (p) => (p === 0 ? { x: 5, y: 5 } : { x: 90, y: 90 }) });
test('a shot gives a tracer from the shooter and an impact on the target', () => {
  expect(cuesFor({ type: 'shot', fromId: 1, toId: 2 }, ctx())).toEqual([
    { fx: 'muzzle', sound: 'shot', at: { x: 10, y: 10 }, to: { x: 20, y: 12 }, owner: 0, kind: 'turret' }, { fx: 'impact', at: { x: 20, y: 12 } }]);
  expect(cuesFor({ type: 'shot', fromId: 3, toId: 2 }, ctx())[0]).toMatchObject({ sound: 'cannon' });
  expect(cuesFor({ type: 'shot', fromId: 2, toId: 4 }, ctx())).toEqual([{ fx: 'sparks', sound: 'clang', at: { x: 11, y: 11 } }]);
});
test('a shot into the fog shows no tracer, a shot out of the fog only its impact', () => {
  const near = (x: number): boolean => x < 15;
  expect(cuesFor({ type: 'shot', fromId: 1, toId: 2 }, ctx(near))).toEqual([{ fx: 'muzzle', sound: 'shot', at: { x: 10, y: 10 }, owner: 0, kind: 'turret' }]);
  expect(cuesFor({ type: 'shot', fromId: 3, toId: 1 }, ctx(near))).toEqual([{ fx: 'impact', at: { x: 10, y: 10 } }]);
});
// Review Focus 5
test('nothing is cued for what is gone or hidden', () => {
  expect(cuesFor({ type: 'shot', fromId: 1, toId: 99 }, ctx())).toEqual([]); expect(cuesFor({ type: 'shot', fromId: 98, toId: 99 }, ctx())).toEqual([]);
  expect(cuesFor({ type: 'shot', fromId: 1, toId: 2 }, ctx(() => false))).toEqual([]);
  expect(cuesFor({ type: 'death', id: 2, kind: 'pillard', x: 20, y: 12 }, ctx(() => false))).toEqual([]);
  expect(cuesFor({ type: 'unplugStop', playerId: 0 }, ctx())).toEqual([]);
});
test('deaths, waves and refusals', () => {
  // The sim already reports a building's death at its centre (centerOf in sim/state.ts).
  expect(cuesFor({ type: 'death', id: 9, kind: 'factory', x: 41.5, y: 41.5 }, ctx())).toEqual([{ fx: 'collapse', sound: 'collapse', at: { x: 41.5, y: 41.5 } }]);
  expect(cuesFor({ type: 'death', id: 3, kind: 'heavy', x: 30, y: 30 }, ctx())).toEqual([{ fx: 'explosion', sound: 'explosion', at: { x: 30, y: 30 } }]);
  expect(cuesFor({ type: 'waveStart', n: 2 }, ctx())).toEqual([{ sound: 'horn', at: null }]);
  expect(cuesFor({ type: 'finalStart' }, ctx())).toEqual([{ sound: 'horn', at: null }]); expect(cuesFor({ type: 'overrun' }, ctx())).toEqual([{ sound: 'horn', at: null }]);
  expect(cuesFor({ type: 'denied', playerId: 0, reason: 'cost' }, ctx())).toEqual([{ sound: 'denied', at: null }]); expect(cuesFor({ type: 'denied', playerId: 1, reason: 'cost' }, ctx())).toEqual([]);
  expect(cuesFor({ type: 'eliminated', playerId: 1 }, ctx())).toEqual([{ fx: 'collapse', sound: 'powerDown', at: { x: 90, y: 90 } }]); expect(cuesFor({ type: 'eliminated', playerId: 0 }, ctx())).toEqual([{ sound: 'powerDown', at: null }]);
});
test('a building the local player finishes is cued once', () => {
  const done = [{ id: 7, kind: 'turret' as const, owner: 0, x: 12, y: 12, buildProgress: 1 }];
  expect(buildCues(new Map([[7, 0.9]]), done, 0)).toEqual([{ fx: 'sparks', sound: 'built', at: { x: 13, y: 13 } }]);
  expect(buildCues(new Map(), done, 0)).toEqual([]); expect(buildCues(new Map([[7, 0.9]]), done, 1)).toEqual([]);
});

test('a robot the local player gains is cued, not the starting ones', () => {
  const robots = [{ id: 5, kind: 'worker' as const, owner: 0, x: 20, y: 30 }, { id: 6, kind: 'worker' as const, owner: 1, x: 1, y: 1 }];
  expect(spawnCues(new Set([1]), robots, 0)).toEqual([{ fx: 'spawn', at: { x: 20, y: 30 } }]);
  expect(spawnCues(new Set([5]), robots, 0)).toEqual([]); expect(spawnCues(null, robots, 0)).toEqual([]);
});
