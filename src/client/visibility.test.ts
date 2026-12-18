import { expect, test } from 'vitest';
import { BALANCE } from '../sim/balance';
import { HUMANS, NEUTRAL, type Kind, type PlayerState } from '../sim/types';
import { isVisible, pointVisible, sightOf } from './visibility';

const P = (baseX: number, alive = true) => ({ id: 0, baseX, baseY: 100, alive }) as PlayerState;
const E = (owner: number, x: number, kind: Kind = 'soldier') => ({ owner, kind, x, y: 100 });
test('during the storm a player sees their own units and what stands in their disk', () => {
  const me = P(100), r = BALANCE.baseRadius;
  expect(isVisible(sightOf(true, me, [], false), E(0, 100 + r + 20))).toBe(true);
  expect(isVisible(sightOf(true, me, [], false), E(HUMANS, 100 + r - 1, 'pillard'))).toBe(true);
  expect(isVisible(sightOf(true, me, [], false), E(1, 100 + r + 1))).toBe(false);
  expect(isVisible(sightOf(true, me, [], true), E(1, 100 + r + 1))).toBe(true);
  expect(isVisible(sightOf(true, P(100, false), [], false), E(1, 300))).toBe(true);
  expect(isVisible(sightOf(true, null, [], false), E(1, 300))).toBe(true);
});
test('after the storm the whole map is visible', () => {
  const me = P(100); const sight = sightOf(false, me, [E(0, 100, 'mainframe')], false);
  expect(isVisible(sight, E(1, 400))).toBe(true); expect(pointVisible(sight, 500, 500)).toBe(true);
});
test('the mothership is always visible, a rival mainframe only once the fog lifts', () => {
  const fog = sightOf(true, P(100), [], false);
  expect(isVisible(fog, E(NEUTRAL, 400, 'mothership'))).toBe(true); expect(isVisible(fog, E(1, 400, 'mainframe'))).toBe(false);
});
test('a point is visible like an enemy unit standing there', () => {
  const me = { id: 0, alive: true, baseX: 50, baseY: 50 } as PlayerState; const mine = [{ owner: 0, kind: 'soldier' as const, x: 80, y: 80 }];
  expect(pointVisible(sightOf(true, me, mine, false), 60, 50)).toBe(true); expect(pointVisible(sightOf(true, me, mine, false), 120, 50)).toBe(false);
  expect(pointVisible(sightOf(false, me, mine, true), 500, 500)).toBe(true);
});
