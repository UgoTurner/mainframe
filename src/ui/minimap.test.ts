import { expect, test } from 'vitest';
import { css, HUMAN_COLOR, NEUTRAL_COLOR, PLAYER_COLORS } from '../client/palette';
import { HUMANS, NEUTRAL } from '../sim/types';
import type { Kind, PlayerState } from '../sim/types';
import { sightOf } from '../client/visibility';
import { DEPOSIT_COLOR, minimapDots } from './minimap';

const E = (owner: number, x: number, kind: Kind) => ({ owner, kind, x, y: 100 });
test('minimap dots follow visibility, player colours and show deposits in orange', () => {
  const ps = [{ id: 0, color: 3, alive: true, baseX: 100, baseY: 100 }, { id: 1, color: 5, alive: true, baseX: 300, baseY: 100 }] as PlayerState[];
  const es = [E(0, 100, 'mainframe'), E(1, 300, 'mainframe'), E(HUMANS, 110, 'pillard'), E(NEUTRAL, 120, 'deposit')];
  const storm = minimapDots(sightOf(true, ps[0]!, es, false), ps, es); expect(storm).toHaveLength(3);
  expect(storm[0]).toMatchObject({ color: css(PLAYER_COLORS[3]!), size: 3 }); expect(storm[1]).toMatchObject({ color: css(HUMAN_COLOR), size: 1 });
  const clear = minimapDots(sightOf(false, ps[0]!, es, false), ps, es); expect(clear).toHaveLength(4); expect(clear[1]!.color).toBe(css(PLAYER_COLORS[5]!)); expect(clear[3]!.color).toBe(DEPOSIT_COLOR);
  ps[1]!.alive = false; expect(minimapDots(sightOf(false, ps[0]!, es, false), ps, es)[1]!.color).toBe(css(NEUTRAL_COLOR));
});
