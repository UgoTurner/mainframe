import { expect, test } from 'vitest';
import { generateMap } from '../sim/map';
import { hullRect, inDisc } from '../sim/pipeline';
import { planDecor } from './decor';

test('no prop stands past the rim of the disc or under the hull', () => {
  const map = generateMap(7, 3); const h = hullRect(map);
  for (const p of planDecor(map, 7).props) {
    const cx = Math.floor(p.x), cy = Math.floor(p.y);
    expect(inDisc(map, cx, cy)).toBe(true);
    expect(cx >= h.x0 && cy >= h.y0 && cx < h.x0 + h.size && cy < h.y0 + h.size).toBe(false);
  }
});
