import { expect, test } from 'vitest';
import { makeSnapshot } from '../net/protocol';
import { newGame } from '../sim/testkit';
import { nextTip, type TipId } from './tips';

test('tips come in order, each when its moment has come', () => {
  const snap = makeSnapshot(newGame(), []); const me = snap.players[0]!; const worker = snap.entities.find(e => e.kind === 'worker')!; const none = new Set<TipId>();
  expect(nextTip(snap, me, [], none)).toBe('select');
  expect(nextTip(snap, me, [worker], none)).toBe('harvest');
  expect(nextTip(snap, me, [worker], new Set<TipId>(['select', 'harvest']))).toBe('build');
  expect(nextTip(snap, me, [], new Set<TipId>(['select']))).toBeNull();
  expect(nextTip({ ...snap, stormActive: false }, me, [], new Set<TipId>(['select']))).toBe('raid');
});
