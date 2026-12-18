import { expect, test } from 'vitest';
import type { Sight } from '../client/visibility';
import { sightKey } from './fog';

test('the fog is redrawn only when a viewpoint moves by a metre or more', () => {
  const sight = (x: number): Sight => ({ all: false, storm: false, viewer: null, points: [{ x, y: 20, radius: 12 }] });
  expect(sightKey(sight(10.1))).toBe(sightKey(sight(10.3))); expect(sightKey(sight(10.1))).not.toBe(sightKey(sight(11.2)));
  expect(sightKey({ ...sight(10), points: [] })).not.toBe(sightKey(sight(10)));
});
