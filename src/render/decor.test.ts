import { expect, test } from 'vitest';
import { generateMap } from '../sim/map';
import { inDisc } from '../sim/pipeline';
import { CRATER_RADIUS, FLAT_PROPS, MAX_RUIN_HEIGHT, planDecor } from './decor';

const map = generateMap(7, 3);

test('the same seed gives the same decor', () => {
  expect(planDecor(map, 7)).toEqual(planDecor(map, 7)); expect(planDecor(map, 8)).not.toEqual(planDecor(map, 7));
});

test('one ruin per blocked cell of the disc, none elsewhere, none too tall', () => {
  const plan = planDecor(map, 7); const seen = new Set(plan.ruins.map(r => r.cy * map.size + r.cx));
  expect(plan.ruins).toHaveLength(seen.size);
  for (let i = 0; i < map.blocked.length; i++) expect(seen.has(i)).toBe(map.blocked[i] === 1 && inDisc(map, i % map.size, Math.floor(i / map.size)));
  for (const r of plan.ruins) { expect(r.height).toBeGreaterThanOrEqual(1.2); expect(r.height).toBeLessThanOrEqual(MAX_RUIN_HEIGHT); }
});

test('only flat things stand on walkable ground', () => {
  for (const p of planDecor(map, 7).props) {
    const inside = p.x >= 0 && p.y >= 0 && p.x < map.size && p.y < map.size;
    if (!FLAT_PROPS.has(p.type) && inside) expect(map.blocked[Math.floor(p.y) * map.size + Math.floor(p.x)]).toBe(1);
    if (p.type === 'tower') expect(inside).toBe(false);
  }
  for (const c of [...planDecor(map, 7).clutter, ...planDecor(map, 7).plants]) expect(map.blocked[Math.floor(c.y) * map.size + Math.floor(c.x)]).toBe(0);
});

// Distance from a point to the nearest ruin cell's edge, looked up to 3 m away.
const wallDistance = (x: number, y: number): number => {
  let best = Infinity;
  for (let cy = Math.floor(y) - 3; cy <= Math.floor(y) + 3; cy++) for (let cx = Math.floor(x) - 3; cx <= Math.floor(x) + 3; cx++) {
    if (cx < 0 || cy < 0 || cx >= map.size || cy >= map.size || !map.blocked[cy * map.size + cx]) continue;
    best = Math.min(best, Math.hypot(Math.max(cx - x, 0, x - cx - 1), Math.max(cy - y, 0, y - cy - 1)));
  }
  return best;
};

test('craters, clutter and plants keep clear of the ruin walls', () => {
  const plan = planDecor(map, 7);
  for (const p of plan.props) if (p.type === 'crater') expect(wallDistance(p.x, p.y)).toBeGreaterThanOrEqual(CRATER_RADIUS * p.scale);
  for (const c of [...plan.clutter, ...plan.plants]) expect(wallDistance(c.x, c.y)).toBeGreaterThanOrEqual(0.2);
});

test('a road leads from the centre toward each base and stops short of it', () => {
  const plan = planDecor(map, 7); expect(plan.roads).toHaveLength(3);
  plan.roads.forEach((r, i) => expect(Math.hypot(r.x2 - map.bases[i]!.x, r.y2 - map.bases[i]!.y)).toBeCloseTo(16, 0));
  expect(planDecor(generateMap(7, 1), 7).roads).toHaveLength(2);
});

test('meadows lie on open ground and are full of lush grass', () => {
  const plan = planDecor(map, 7);
  expect(plan.meadows.length).toBeGreaterThanOrEqual(Math.floor((map.size * map.size) / 2000));
  for (const m of plan.meadows) {
    expect(m.radius).toBeGreaterThanOrEqual(1.5); expect(m.radius).toBeLessThanOrEqual(m.pond === undefined ? 3.5 : 10);
    expect(map.blocked[Math.floor(m.y) * map.size + Math.floor(m.x)]).toBe(0);
    const grass = plan.plants.filter((p) => p.type === 'grass' && Math.hypot(p.x - m.x, p.y - m.y) <= m.radius);
    expect(grass.length).toBeGreaterThanOrEqual(10);
    expect(Math.min(...grass.map((g) => g.lush))).toBeGreaterThanOrEqual(0.8);
  }
  const ponds = plan.meadows.filter((m) => m.pond !== undefined);
  expect(ponds.length).toBeGreaterThanOrEqual(2);
  // No pond where a base builds, and nothing growing in the water.
  for (const m of ponds) {
    for (const b of map.bases) expect(Math.hypot(m.x - b.x, m.y - b.y)).toBeGreaterThan(22);
    expect(plan.plants.filter((p) => Math.hypot(p.x - m.x, p.y - m.y) < m.pond! * 0.95)).toHaveLength(0);
  }
});

test('one or two skeletons near a base, and a robot wreck near every base', () => {
  for (const seed of [7, 8, 9]) {
    const plan = planDecor(map, seed);
    const near = (c: { x: number; y: number }, min: number, max: number) => map.bases.some((b) => { const d = Math.hypot(c.x - b.x, c.y - b.y); return d >= min && d <= max; });
    const skeletons = plan.clutter.filter((c) => c.type === 'skeleton');
    expect(skeletons.length).toBeGreaterThanOrEqual(1); expect(skeletons.length).toBeLessThanOrEqual(2);
    for (const s of skeletons) expect(near(s, 12, 30)).toBe(true);
    const wrecks = plan.clutter.filter((c) => c.type === 'robotWreck');
    for (const b of map.bases) expect(wrecks.some((w) => { const d = Math.hypot(w.x - b.x, w.y - b.y); return d >= 15 && d <= 30; })).toBe(true);
    for (const w of wrecks) expect([0, 1, 2]).toContain(w.variant);
  }
});

test('jungles lie far from the bases, thick with plants of their own', () => {
  const plan = planDecor(map, 7);
  expect(plan.jungles.length).toBeGreaterThanOrEqual(2);
  for (const c of plan.jungles.flatMap((j) => j.discs)) {
    for (const b of map.bases) expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeGreaterThanOrEqual(28);
    const growth = plan.plants.filter((p) => Math.hypot(p.x - c.x, p.y - c.y) <= c.radius);
    expect(growth.length).toBeGreaterThanOrEqual(c.radius * c.radius);
    expect(growth.some((p) => p.type === 'fern' || p.type === 'bush')).toBe(true);
  }
});

test('lava fields lie far from the bases and from everything green, and only charred trunks stand in them', () => {
  const plan = planDecor(map, 7);
  expect(plan.lavaFields.length).toBeGreaterThanOrEqual(2);
  for (const f of plan.lavaFields) {
    for (const c of f.discs) {
      for (const b of map.bases) expect(Math.hypot(c.x - b.x, c.y - b.y)).toBeGreaterThanOrEqual(26);
      for (const m of plan.meadows) expect(Math.hypot(c.x - m.x, c.y - m.y)).toBeGreaterThan(c.radius + m.radius);
      expect(plan.plants.filter((p) => p.type !== 'deadTree' && Math.hypot(p.x - c.x, p.y - c.y) <= c.radius)).toHaveLength(0);
    }
    expect(plan.clutter.some((k) => k.type === 'basalt' && Math.hypot(k.x - f.discs[0]!.x, k.y - f.discs[0]!.y) <= f.discs[0]!.radius)).toBe(true);
  }
});
