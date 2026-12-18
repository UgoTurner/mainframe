import { expect, test } from 'vitest';
import { QualityGovernor, snapToTexel, type QualityLevel } from './quality';

const feed = (g: QualityGovernor, fps: number, seconds: number): QualityLevel | null => { let out: QualityLevel | null = null; for (let i = 0; i < fps * seconds; i++) out = g.frame(1000 / fps) ?? out; return out; };

test('the governor steps down one level at a time and never back up', () => {
  const g = new QualityGovernor('high');
  expect(feed(g, 60, 10)).toBeNull();
  expect(feed(g, 30, 7)).toBe('medium');          // the window straddling 60 and 30 fps averages 50: no change yet
  expect(feed(g, 30, 1.5)).toBeNull();            // warm-up, then a window still open
  expect(feed(g, 30, 4)).toBe('low');
  expect(feed(g, 20, 10)).toBeNull(); expect(feed(g, 60, 30)).toBeNull(); expect(g.level).toBe('low');
});

test('long frames are ignored', () => {
  const g = new QualityGovernor('high'); for (let i = 0; i < 30; i++) expect(g.frame(1000)).toBeNull(); expect(g.level).toBe('high');
});

test('the shadow camera moves by whole texels', () => {
  const texel = 140 / 2048; const p = snapToTexel(140.37, 80.91, texel);
  expect(p.x / texel).toBeCloseTo(Math.round(p.x / texel), 6); expect(Math.abs(p.x - 140.37)).toBeLessThanOrEqual(texel);
  expect(snapToTexel(140.37 + texel / 4, 80.91, texel).x).toBe(p.x);
});
