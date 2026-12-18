import { BALANCE } from '../sim/balance';
import { nextRandom } from '../sim/rng';
import { hullRect, inDisc } from '../sim/pipeline';
import type { GameMap } from '../sim/types';

// cover: the blocked cells show a rock outcrop, or a low pad under a landmark, instead of a ruin.
export interface RuinCell { cx: number; cy: number; height: number; building: number; cover?: 'rock' | 'site' }
export interface Prop {
  type: 'pylon' | 'wreck' | 'tower' | 'debris' | 'tank' | 'waterTower' | 'billboard' | 'plane' | 'deadTree' | 'pool' | 'pipe' | 'outcrop' | 'rubble' | 'crater';
  x: number; y: number; rotation: number; scale: number;
  // Drawn alone, without the neighbours it has out in the dunes, to fit on its own small site.
  solo?: boolean;
}
// Low enough to lie on walkable ground: units cross them as they cross sand.
// Radius of a crater's bowl and lip before its scale: nothing grows or lies inside it.
export const CRATER_RADIUS = 1.5;
export const FLAT_PROPS: ReadonlySet<Prop['type']> = new Set(['debris', 'pool', 'pipe', 'rubble', 'crater']);
export interface Road { x1: number; y1: number; x2: number; y2: number; width: number }
export interface Clutter {
  type: 'pebbles' | 'rock' | 'scrap' | 'tuft' | 'barrels' | 'sandbags' | 'boulder' | 'skeleton' | 'robotWreck' | 'basalt';
  x: number; y: number; rotation: number; scale: number;
  // Which robot a wreck was: 0 worker, 1 soldier, 2 heavy.
  variant?: number;
}
export interface Plant { type: 'grass' | 'shrub' | 'succulent' | 'cactus' | 'deadTree' | 'fern' | 'flower' | 'bush' | 'palm'; x: number; y: number; rotation: number; scale: number; lush: number }
export interface Track { points: { x: number; y: number }[] }
// pond: radius of the shallow water at the heart of a large meadow.
export interface Meadow { x: number; y: number; radius: number; pond?: number }
// A thicket: overlapping discs of dense, saturated vegetation.
export interface Jungle { discs: { x: number; y: number; radius: number }[] }
// Volcanic ground: overlapping discs of cracked basalt with lava showing through, and the vents that smoke on it.
export interface LavaField { discs: { x: number; y: number; radius: number }[]; vents: { x: number; y: number }[] }
export interface DecorPlan {
  ruins: RuinCell[]; props: Prop[]; roads: Road[]; clutter: Clutter[]; plants: Plant[]; tracks: Track[]; meadows: Meadow[]; jungles: Jungle[];
  lavaFields: LavaField[];
}

// With the camera pitched at 52°, a taller block hides units walking behind it: low near the bases, towers only far from them.
const LOW_RUIN_HEIGHT = 3.5;
const TOWER_EVERY = 3;
const TOWER_GROWTH = 2.2;
const TOWER_BASE_DISTANCE = 20;
export const MAX_RUIN_HEIGHT = LOW_RUIN_HEIGHT * TOWER_GROWTH;
const MIN_RUIN_HEIGHT = 1.2;
export const GUTTED_MIN_CELLS = 9;
const GUTTED_MIN_BASE = 2;
const EDGE_MAX_DROP = 0.9;
const INTERIOR_MIN_DROP = 0.5;
const INTERIOR_MAX_DROP = 2;
const PILE_MAX_HEIGHT = 1.8;
const PYLON_CHANCE = 0.6;
const WRECK_CHANCE = 0.7;
const OUTER_MIN = 20;
const OUTER_MAX = 120;
const OUTER_TOWERS = 48;
const OUTER_PYLONS = 24;
const DEBRIS_PER_CELL = 1 / 1100;
const DEBRIS_NEAR_RUIN = 0.6;
const DEBRIS_SPREAD = 4;
const ROAD_WIDTH = 4;
const ROAD_STOP_SHORT = 16;
const SOLO_ROAD_REACH = 0.45;
// Clumps per square metre of open ground, then items per clump: clutter gathers in patches with bare sand between them.
const CLUTTER_CLUMPS = 1 / 220;
const CLUMP_RADIUS: readonly [number, number] = [1.5, 5];
const CLUMP_ITEMS: Record<Clutter['type'], number> = { pebbles: 0.3, rock: 0.35, scrap: 0.15, tuft: 0.7, barrels: 0.05, sandbags: 0.04, boulder: 0.3, skeleton: 0, robotWreck: 0, basalt: 0 };
const SKELETON_REACH = [12, 30] as const;
const BASE_WRECK_REACH = [15, 30] as const;
const WRECKS_PER_CELL = 1 / 4000;
const WRECK_VARIANTS = 3;
const SCRAP_NEAR_RUIN = 3;
// Big landmarks stand just past the edge, where the dunes start, so they show from the border of the map.
const LANDMARK_REACH: readonly [number, number] = [19, 40];
const OUTER_LANDMARKS: [Prop['type'], number, number, number][] = [
  ['tank', 10, 0.8, 1.3], ['waterTower', 8, 0.9, 1.2], ['billboard', 10, 0.9, 1.3], ['plane', 4, 0.9, 1.1], ['deadTree', 40, 0.7, 1.4], ['wreck', 30, 1.2, 1.8],
];
// Rock outcrops ring the map past its edge, on the rising dunes.
const OUTCROPS = 40;
const OUTCROP_REACH: readonly [number, number] = [18, 45];
const RUBBLE_PER_GUTTED: readonly [number, number] = [3, 7];
const CRATERS_PER_CELL = 1 / 2500;
const COLLAPSE_CHANCE = 0.75;
const COLLAPSE_RADIUS = 1.6;
const INNER_POOLS = 3;
const INNER_PIPES = 5;
const DEAD_TREE_ON_RUIN = 0.25;
// Small piles turned into a rock outcrop, or into the site of a landmark, preferably far from every base.
const ROCK_PILE_CHANCE = 0.25;
const SITE_CHANCE = 0.3;
const SITE_MIN_CELLS = 4;
const COVER_MAX_CELLS = 16;
const SITE_BASE_DISTANCE = 25;
const SITE_LANDMARKS: readonly Prop['type'][] = ['waterTower', 'tank', 'billboard', 'waterTower', 'tank'];
// A plane section crashed into a large shell.
const PLANE_MIN_CELLS = 20;
const PLANE_IN_RUIN_CHANCE = 0.12;
const CRATERS_NEAR_GUTTED: readonly [number, number] = [0, 1.6];
const CRATER_REACH: readonly [number, number] = [2.5, 6];
// Plant clumps per square metre, denser and greener close to ruins, pools and pipes, where some water lingers.
const PLANT_CLUMPS = 1 / 200;
const PLANT_CLUMP_RADIUS: readonly [number, number] = [1, 3.5];
const PLANT_ITEMS: readonly [number, number] = [4, 14];
const WET_RADIUS = 9;
const OASIS_PLANTS = 26;
// Around the mainframe and the socket only flat clutter, so nothing pokes through the starting buildings.
const BASE_CLEAR = BALANCE.socketOffset + 4;
const TRACKS_PER_CELL = 1 / 1300;
const MEADOWS_PER_CELL = 1 / 900;
const MEADOW_RADIUS = [1.5, 3.5] as const;
const MEADOW_LUSH = 0.8;
const MEADOW_BESIDE_OASIS = [3, 6] as const;
// A few wide meadows, each around a pond, away from the bases so nothing gets built in the water.
const GREAT_MEADOWS_PER_CELL = 1 / 2800;
const GREAT_MEADOW_RADIUS = [6, 10] as const;
const POND_SHARE = [0.4, 0.55] as const;
const POND_BASE_DISTANCE = 22;
const GREAT_MEADOW_GAP = 14;
const REEDS_PER_METRE = 10;
// Grass per square metre: a wide meadow must read as a green carpet, not as scattered tufts.
const GREAT_MEADOW_GRASS = 5;
// Jungles stay far from the bases, so their palms never hide a player's own units.
const JUNGLES_PER_CELL = 1 / 6000;
const JUNGLE_DISCS = [4, 8] as const;
const JUNGLE_DISC_RADIUS = [3, 6] as const;
const JUNGLE_SPREAD = [2.5, 6] as const;
const JUNGLE_BASE_DISTANCE = 28;
const JUNGLE_GAP = 10;
const JUNGLE_PLANTS = 2.2;
const JUNGLE_MIX: readonly [Plant['type'], number][] = [['grass', 0.3], ['fern', 0.3], ['bush', 0.2], ['flower', 0.12], ['palm', 0.08]];
// Lava fields stay far from the bases and from anything green: nobody builds on them and nothing grows there.
const LAVA_FIELDS_PER_CELL = 1 / 7000;
const LAVA_DISCS = [3, 6] as const;
const LAVA_DISC_RADIUS = [3, 5.5] as const;
const LAVA_SPREAD = [2.5, 5] as const;
const LAVA_BASE_DISTANCE = 26;
const LAVA_HULL_GAP = 6;
const LAVA_GAP = 8;
const LAVA_VENTS = [1, 3] as const;
const VENT_CLEAR = 1.2;
const BASALT_PER_M2 = 0.1;
const BURNT_CLUTTER: ReadonlySet<Clutter['type']> = new Set(['tuft', 'barrels', 'sandbags', 'scrap']);
const TRACK_STEP = 2;
const TRACK_TURN = 0.14;
// How far from the ruins' walls each thing keeps, about its own radius, so none of it pokes into a building.
const CLEARANCE: Record<Clutter['type'] | 'debris' | 'pool' | 'pipe' | 'rubble' | 'plant' | 'tree', number> = {
  pebbles: 0.2, rock: 0.4, scrap: 0.4, tuft: 0.2, barrels: 0.6, sandbags: 0.8, boulder: 1.2, skeleton: 1, robotWreck: 1.5, basalt: 0.6,
  debris: 0.8, pool: 3.5, pipe: 5.5, rubble: 0.5, plant: 0.3, tree: 0.7,
};
const TRACK_STEPS: readonly [number, number] = [15, 50];

export function planDecor(map: GameMap, seed: number): DecorPlan {
  const rng = { rngState: (seed ^ 0x9e3779b9) >>> 0 };
  const rand = (min = 0, max = 1): number => min + nextRandom(rng) * (max - min);
  const { size, blocked } = map;
  // Off-disc cells are blocked in the sim but are not part of the map: they get no ruin, and nothing stands past the rim, under the hull or on its arms.
  const onMap = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= size || y >= size) return false;
    const cx = Math.floor(x), cy = Math.floor(y), h = hullRect(map);
    return inDisc(map, cx, cy) && !map.arms[cy * size + cx] && !(cx >= h.x0 && cy >= h.y0 && cx < h.x0 + h.size && cy < h.y0 + h.size);
  };
  const ruinMap: GameMap = { ...map, blocked: blocked.map((b, i) => (b && inDisc(map, i % size, Math.floor(i / size)) ? 1 : 0)) };
  const ruins = planRuins(ruinMap, rand);
  const props: Prop[] = [];
  const prop = (type: Prop['type'], x: number, y: number, minScale: number, maxScale: number): void => {
    props.push({ type, x, y, rotation: rand(0, 2 * Math.PI), scale: rand(minScale, maxScale) });
  };

  const byBuilding = new Map<number, RuinCell[]>();
  for (const r of ruins) {
    const cells = byBuilding.get(r.building);
    if (cells) cells.push(r); else byBuilding.set(r.building, [r]);
  }
  const crashed = new Set<number>();
  for (const cells of byBuilding.values()) {
    const gutted = cells.length >= GUTTED_MIN_CELLS;
    const centre = centreCell(cells);
    if (gutted && cells.length >= PLANE_MIN_CELLS && rand() < PLANE_IN_RUIN_CHANCE) {
      prop('plane', centre.cx + 0.5, centre.cy + 0.5, 0.55, 0.7);
      crashed.add(centre.building);
      continue;
    }
    if (cells.length >= 3 && cells.length <= COVER_MAX_CELLS) {
      const roll = rand();
      const far = map.bases.every((b) => Math.hypot(centre.cx - b.x, centre.cy - b.y) > SITE_BASE_DISTANCE);
      if (roll < ROCK_PILE_CHANCE) {
        for (const r of cells) r.cover = 'rock';
        continue;
      }
      if (cells.length >= SITE_MIN_CELLS && far && roll < ROCK_PILE_CHANCE + SITE_CHANCE) {
        for (const r of cells) r.cover = 'site';
        // Sized to the footprint, so the landmark covers the blocked cells without spilling far past them.
        const half = Math.sqrt(cells.length) / 2;
        const type = SITE_LANDMARKS[Math.floor(rand(0, SITE_LANDMARKS.length))]!;
        const fit = type === 'waterTower' ? half / 1.3 : type === 'tank' ? half / 1.9 : half / 2.4;
        props.push({ type, x: centre.cx + 0.5, y: centre.cy + 0.5, rotation: rand(0, 2 * Math.PI), scale: Math.min(1.1, Math.max(0.55, fit)), solo: true });
        continue;
      }
    }
    if (rand() >= (gutted ? PYLON_CHANCE : WRECK_CHANCE)) continue;
    const cell = cells[Math.floor(rand(0, cells.length))]!;
    prop(gutted ? 'pylon' : 'wreck', cell.cx + 0.5, cell.cy + 0.5, 0.8, 1.1);
  }

  const outside = (): { x: number; y: number } => {
    for (;;) {
      const x = rand(-OUTER_MAX, size + OUTER_MAX), y = rand(-OUTER_MAX, size + OUTER_MAX);
      const d = Math.hypot(Math.max(0, -x, x - size), Math.max(0, -y, y - size));
      if (d >= OUTER_MIN && d <= OUTER_MAX) return { x, y };
    }
  };
  for (let i = 0; i < OUTER_TOWERS; i++) { const p = outside(); prop('tower', p.x, p.y, 0.7, 1.4); }
  for (let i = 0; i < OUTER_PYLONS; i++) { const p = outside(); prop('pylon', p.x, p.y, 1.2, 1.8); }
  const nearOutside = (): { x: number; y: number } => {
    for (;;) {
      const x = rand(-LANDMARK_REACH[1], size + LANDMARK_REACH[1]), y = rand(-LANDMARK_REACH[1], size + LANDMARK_REACH[1]);
      const d = Math.hypot(Math.max(0, -x, x - size), Math.max(0, -y, y - size));
      if (d >= LANDMARK_REACH[0] && d <= LANDMARK_REACH[1]) return { x, y };
    }
  };
  for (const [type, n, min, max] of OUTER_LANDMARKS) for (let i = 0; i < n; i++) { const p = type === 'deadTree' || type === 'wreck' ? outside() : nearOutside(); prop(type, p.x, p.y, min, max); }
  for (const r of ruins) if (!r.cover && !crashed.has(r.building) && r.height < 2 && rand() < DEAD_TREE_ON_RUIN / 10) prop('deadTree', r.cx + 0.5, r.cy + 0.5, 0.6, 1);

  const debris = Math.round(size * size * DEBRIS_PER_CELL);
  for (let i = 0; i < debris; i++) {
    let x: number, y: number;
    if (ruins.length && rand() < DEBRIS_NEAR_RUIN) {
      const r = ruins[Math.floor(rand(0, ruins.length))]!;
      x = r.cx + 0.5 + rand(-DEBRIS_SPREAD, DEBRIS_SPREAD);
      y = r.cy + 0.5 + rand(-DEBRIS_SPREAD, DEBRIS_SPREAD);
    } else {
      x = rand(0, size);
      y = rand(0, size);
    }
    if (nearBlocked(map, x, y, CLEARANCE.debris)) continue;
    prop('debris', x, y, 0.6, 1.4);
  }

  const roads = planRoads(map, rand);
  const open = openGround(map, roads);
  // Remnants of water: an empty pool or a leaking pipe, each with a green fringe.
  const oases: { x: number; y: number }[] = [];
  for (const [type, n] of [['pool', INNER_POOLS], ['pipe', INNER_PIPES]] as const) {
    for (let i = 0, tries = 0; i < n && tries < 200; tries++) {
      const x = rand(8, size - 8), y = rand(8, size - 8);
      if (!open(x, y, 6, CLEARANCE[type])) continue;
      prop(type, x, y, 0.9, 1.2);
      oases.push({ x, y });
      i++;
    }
  }
  for (let i = 0; i < OUTCROPS; i++) {
    for (;;) {
      const x = rand(-OUTCROP_REACH[1], size + OUTCROP_REACH[1]), y = rand(-OUTCROP_REACH[1], size + OUTCROP_REACH[1]);
      const d = Math.hypot(Math.max(0, -x, x - size), Math.max(0, -y, y - size));
      if (d < OUTCROP_REACH[0] || d > OUTCROP_REACH[1]) continue;
      prop('outcrop', x, y, 0.7, 1.5);
      break;
    }
  }
  // Shelled blocks: collapsed floors heaped at the foot of their walls, craters around them.
  for (const cells of byBuilding.values()) {
    if (cells.length < GUTTED_MIN_CELLS || cells[0]!.cover) continue;
    for (let k = 0, n = Math.round(rand(...RUBBLE_PER_GUTTED)); k < n; k++) {
      const c = cells[Math.floor(rand(0, cells.length))]!;
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rand(0, 4))]!;
      const x = c.cx + 0.5 + dx! * rand(0.8, 1.6), y = c.cy + 0.5 + dy! * rand(0.8, 1.6);
      if (open(x, y, -BASE_CLEAR, CLEARANCE.rubble)) prop('rubble', x, y, 1.1, 1.9);
    }
  }
  // The shells that gutted a block left craters round it.
  for (const cells of byBuilding.values()) {
    if (cells.length < GUTTED_MIN_CELLS || cells[0]!.cover) continue;
    for (let k = 0, n = Math.round(rand(...CRATERS_NEAR_GUTTED)); k < n; k++) {
      const c = cells[Math.floor(rand(0, cells.length))]!, a = rand(0, 2 * Math.PI), d = rand(...CRATER_REACH);
      const x = c.cx + 0.5 + Math.cos(a) * d, y = c.cy + 0.5 + Math.sin(a) * d;
      if (open(x, y, 1.5, CRATER_RADIUS * 1.1)) prop('crater', x, y, 0.6, 1.1);
    }
  }
  for (let i = 0, n = Math.round(size * size * CRATERS_PER_CELL); i < n; i++) {
    const x = rand(0, size), y = rand(0, size);
    if (open(x, y, 2, CRATER_RADIUS * 1.5)) prop('crater', x, y, 0.7, 1.5);
  }
  const craters = props.filter((p) => p.type === 'crater');
  const clear = <T extends { x: number; y: number }>(items: T[]): T[] => items.filter((c) => craters.every((p) => Math.hypot(c.x - p.x, c.y - p.y) > CRATER_RADIUS * p.scale));
  const clutter = clear(planClutter(map, ruins, open, rand)), plants = clear(planPlants(map, ruins, oases, open, rand)), tracks = planTracks(map, rand);
  // Drawn last, so existing seeds keep the ruins, props and roads they had before meadows existed.
  const meadows = planMeadows(map, oases, open, rand);
  const dry = clutter.filter((c) => meadows.every((m) => m.pond === undefined || Math.hypot(c.x - m.x, c.y - m.y) > m.pond + 0.5));
  const grown = withMeadowGrass(plants, meadows, open, rand);
  // Drawn after the meadows for the same reason.
  const jungles = planJungles(map, meadows, open, rand);
  const lush = withJunglePlants(grown, jungles, meadows, open, rand);
  // Drawn last of all, for the same reason again.
  const lavaFields = planLavaFields(map, meadows, jungles, open, rand).filter((f) => f.discs.every((d) => onMap(d.x, d.y)));
  const burnt = withLava(dry, lush, lavaFields, open, rand);
  const kept = <T extends { x: number; y: number }>(items: T[]): T[] => items.filter((i) => onMap(i.x, i.y));
  return {
    ruins, props: kept(props), roads, clutter: kept(burnt.clutter), plants: kept(burnt.plants), tracks,
    meadows: kept(meadows), jungles: jungles.filter((j) => j.discs.every((d) => onMap(d.x, d.y))), lavaFields,
  };
}

// The cell closest to the middle of a building, so that what stands there stays on blocked ground.
function centreCell(cells: RuinCell[]): RuinCell {
  const mx = cells.reduce((s, r) => s + r.cx, 0) / cells.length, my = cells.reduce((s, r) => s + r.cy, 0) / cells.length;
  return cells.reduce((best, r) => (Math.hypot(r.cx - mx, r.cy - my) < Math.hypot(best.cx - mx, best.cy - my) ? r : best));
}

// Whether a ruin cell lies within `reach` metres of the point, so what is placed there would poke into its walls.
function nearBlocked(map: GameMap, x: number, y: number, reach: number): boolean {
  const { size, blocked } = map;
  for (let cy = Math.floor(y - reach); cy <= Math.floor(y + reach); cy++) {
    for (let cx = Math.floor(x - reach); cx <= Math.floor(x + reach); cx++) {
      if (cx < 0 || cy < 0 || cx >= size || cy >= size || !blocked[cy * size + cx]) continue;
      if (Math.hypot(Math.max(cx - x, 0, x - cx - 1), Math.max(cy - y, 0, y - cy - 1)) < reach) return true;
    }
  }
  return false;
}

type Open = (x: number, y: number, margin?: number, reach?: number) => boolean;

// Walkable ground at least `margin` metres from the starting buildings, `reach` metres from the ruins, and off the roads.
function openGround(map: GameMap, roads: Road[]): Open {
  const { size, blocked } = map;
  return (x, y, margin = 0, reach = 0) => {
    if (x < 0 || y < 0 || x >= size || y >= size || blocked[Math.floor(y) * size + Math.floor(x)]) return false;
    if (reach > 0 && nearBlocked(map, x, y, reach)) return false;
    if (map.bases.some((b) => Math.hypot(x - b.x, y - b.y) < margin + BASE_CLEAR)) return false;
    return roads.every((r) => segmentDistance(x, y, r) > r.width / 2 + margin);
  };
}

function segmentDistance(x: number, y: number, r: Road): number {
  const dx = r.x2 - r.x1, dy = r.y2 - r.y1, len2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - r.x1) * dx + (y - r.y1) * dy) / len2));
  return Math.hypot(x - r.x1 - t * dx, y - r.y1 - t * dy);
}

function planPlants(map: GameMap, ruins: RuinCell[], oases: { x: number; y: number }[], open: Open, rand: (min?: number, max?: number) => number): Plant[] {
  const out: Plant[] = [];
  const ruinSet = new Set(ruins.map((r) => r.cy * map.size + r.cx));
  const nearRuin = (x: number, y: number): boolean => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (ruinSet.has((Math.floor(y) + dy) * map.size + Math.floor(x) + dx)) return true;
    return false;
  };
  const wetness = (x: number, y: number): number => Math.max(0, ...oases.map((o) => 1 - Math.hypot(x - o.x, y - o.y) / WET_RADIUS));
  const clump = (cx: number, cy: number, items: number, radius: number): void => {
    for (let k = 0; k < items; k++) {
      const a = rand(0, 2 * Math.PI), d = radius * Math.sqrt(rand());
      const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
      const roll = rand(), rotation = rand(0, 2 * Math.PI), scale = rand(0.7, 1.3);
      const type: Plant['type'] = roll < 0.5 ? 'grass' : roll < 0.8 ? 'shrub' : roll < 0.93 ? 'succulent' : roll < 0.985 ? 'cactus' : 'deadTree';
      if (!open(x, y, 0, type === 'deadTree' || type === 'cactus' ? CLEARANCE.tree : CLEARANCE.plant)) continue;
      const lush = Math.min(1, wetness(x, y) + (nearRuin(x, y) ? 0.35 : 0) + rand(0, 0.2));
      out.push({ type, x, y, rotation, scale, lush });
    }
  };
  const n = Math.round(map.size * map.size * PLANT_CLUMPS);
  for (let i = 0; i < n; i++) {
    let x = rand(0, map.size), y = rand(0, map.size);
    if (ruins.length && rand() < 0.4) {
      const r = ruins[Math.floor(rand(0, ruins.length))]!;
      x = r.cx + 0.5 + rand(-3, 3);
      y = r.cy + 0.5 + rand(-3, 3);
    }
    clump(x, y, Math.round(rand(...PLANT_ITEMS)), rand(...PLANT_CLUMP_RADIUS));
  }
  for (const o of oases) clump(o.x, o.y, OASIS_PLANTS, WET_RADIUS * 0.7);
  return shuffled(out, rand);
}

function planClutter(map: GameMap, ruins: RuinCell[], open: Open, rand: (min?: number, max?: number) => number): Clutter[] {
  const { size } = map;
  const out: Clutter[] = [];
  const clumps = Math.round(size * size * CLUTTER_CLUMPS);
  for (let i = 0; i < clumps; i++) {
    let cx = rand(0, size), cy = rand(0, size);
    // Scrap gathers at the foot of the ruins it fell from.
    if (ruins.length && rand() < 0.35) {
      const r = ruins[Math.floor(rand(0, ruins.length))]!;
      cx = r.cx + 0.5 + rand(-SCRAP_NEAR_RUIN, SCRAP_NEAR_RUIN);
      cy = r.cy + 0.5 + rand(-SCRAP_NEAR_RUIN, SCRAP_NEAR_RUIN);
    }
    const radius = rand(...CLUMP_RADIUS);
    for (const type of Object.keys(CLUMP_ITEMS) as Clutter['type'][]) {
      if (!CLUMP_ITEMS[type]) continue;
      const n = Math.floor(CLUMP_ITEMS[type] * rand(0, 2) * radius);
      for (let k = 0; k < n; k++) {
        const a = rand(0, 2 * Math.PI), d = radius * rand() ** 0.7;
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
        const rotation = rand(0, 2 * Math.PI), scale = rand(0.6, 1.4);
        // Only pebbles lie round the starting buildings, so nothing pokes through them.
        if (!open(x, y, type === 'pebbles' ? -BASE_CLEAR : 0, CLEARANCE[type])) continue;
        out.push({ type, x, y, rotation, scale });
      }
    }
  }
  const shuffledClumps = shuffled(out, rand);
  // Placed after the clumps so existing seeds keep their clutter, and kept in front of the shuffled rest so low detail does not thin them away.
  const remains: Clutter[] = [];
  const around = (b: { x: number; y: number }, reach: readonly [number, number]): { x: number; y: number } | null => {
    for (let tries = 0; tries < 100; tries++) {
      const a = rand(0, 2 * Math.PI), d = rand(...reach);
      const x = b.x + Math.cos(a) * d, y = b.y + Math.sin(a) * d;
      if (open(x, y, 0, CLEARANCE.robotWreck)) return { x, y };
    }
    return null;
  };
  const wreck = (p: { x: number; y: number }): Clutter => ({ type: 'robotWreck', ...p, rotation: rand(0, 2 * Math.PI), scale: 1, variant: Math.floor(rand(0, WRECK_VARIANTS)) });
  if (map.bases.length) {
    const home = map.bases[Math.floor(rand(0, map.bases.length))]!;
    for (let k = 0, n = rand() < 0.5 ? 1 : 2; k < n; k++) {
      const p = around(home, SKELETON_REACH);
      if (p) remains.push({ type: 'skeleton', ...p, rotation: rand(0, 2 * Math.PI), scale: rand(0.95, 1.05) });
    }
  }
  for (const b of map.bases) {
    const p = around(b, BASE_WRECK_REACH);
    if (p) remains.push(wreck(p));
  }
  for (let i = 0, n = Math.round(size * size * WRECKS_PER_CELL), tries = 0; i < n && tries < n * 20; tries++) {
    const x = rand(0, size), y = rand(0, size);
    if (!open(x, y, 0, CLEARANCE.robotWreck)) continue;
    remains.push(wreck({ x, y }));
    i++;
  }
  return [...remains, ...shuffledClumps];
}

function planMeadows(map: GameMap, oases: { x: number; y: number }[], open: Open, rand: (min?: number, max?: number) => number): Meadow[] {
  const out: Meadow[] = [];
  for (let i = 0, n = Math.round(map.size * map.size * MEADOWS_PER_CELL), tries = 0; i < n && tries < n * 20; tries++) {
    const x = rand(0, map.size), y = rand(0, map.size);
    if (!open(x, y)) continue;
    out.push({ x, y, radius: rand(...MEADOW_RADIUS) });
    i++;
  }
  for (const o of oases) {
    for (let tries = 0; tries < 20; tries++) {
      const a = rand(0, 2 * Math.PI), d = rand(...MEADOW_BESIDE_OASIS);
      const x = o.x + Math.cos(a) * d, y = o.y + Math.sin(a) * d;
      if (!open(x, y)) continue;
      out.push({ x, y, radius: rand(...MEADOW_RADIUS) });
      break;
    }
  }
  const great: Meadow[] = [];
  for (let n = Math.max(2, Math.round(map.size * map.size * GREAT_MEADOWS_PER_CELL)), tries = 0; great.length < n && tries < n * 60; tries++) {
    const x = rand(0, map.size), y = rand(0, map.size), radius = rand(...GREAT_MEADOW_RADIUS), pond = radius * rand(...POND_SHARE);
    // The whole pond on open ground, not just its centre.
    const wet = [0, 1, 2, 3, 4, 5, 6, 7].every((k) => open(x + Math.cos(k * Math.PI / 4) * pond, y + Math.sin(k * Math.PI / 4) * pond, 1));
    if (!open(x, y, 1, pond + 1) || !wet) continue;
    if (map.bases.some((b) => Math.hypot(x - b.x, y - b.y) < POND_BASE_DISTANCE + pond)) continue;
    if (great.some((g) => Math.hypot(x - g.x, y - g.y) < g.radius + radius + GREAT_MEADOW_GAP)) continue;
    great.push({ x, y, radius, pond });
  }
  // A small meadow lying in a pond would have nowhere to grow.
  const dry = out.filter((m) => great.every((g) => Math.hypot(m.x - g.x, m.y - g.y) > g.pond! + m.radius));
  return [...dry, ...great];
}

// Plants already standing in a meadow turn green with it, and each meadow gets a dense lawn of its own.
function withMeadowGrass(plants: Plant[], meadows: Meadow[], open: Open, rand: (min?: number, max?: number) => number): Plant[] {
  const inPond = (x: number, y: number): boolean => meadows.some((m) => m.pond !== undefined && Math.hypot(x - m.x, y - m.y) < m.pond);
  plants = plants.filter((p) => !inPond(p.x, p.y));
  for (const p of plants) if (meadows.some((m) => Math.hypot(p.x - m.x, p.y - m.y) <= m.radius)) p.lush = Math.max(p.lush, MEADOW_LUSH);
  const lawn: Plant[] = [];
  for (const m of meadows) {
    for (let k = 0, n = Math.max(12, Math.round(m.radius * m.radius * (m.pond === undefined ? 3 : GREAT_MEADOW_GRASS))); k < n; k++) {
      let x = 0, y = 0, found = false;
      for (let tries = 0; tries < 50; tries++) {
        const a = rand(0, 2 * Math.PI), d = m.radius * Math.sqrt(rand());
        const tx = m.x + Math.cos(a) * d, ty = m.y + Math.sin(a) * d;
        if (open(tx, ty, 0, CLEARANCE.plant) && !inPond(tx, ty)) { x = tx; y = ty; found = true; break; }
      }
      // No room left on that meadow: under a wall or in a pond.
      if (!found) continue;
      lawn.push({ type: 'grass', x, y, rotation: rand(0, 2 * Math.PI), scale: rand(0.7, 1.3), lush: rand(MEADOW_LUSH, 1) });
    }
  }
  // Reeds: tall grass crowding the shore.
  for (const m of meadows) {
    if (m.pond === undefined) continue;
    for (let k = 0, n = Math.round(m.pond * REEDS_PER_METRE); k < n; k++) {
      const a = rand(0, 2 * Math.PI), d = m.pond * rand(1.05, 1.3);
      const x = m.x + Math.cos(a) * d, y = m.y + Math.sin(a) * d, rotation = rand(0, 2 * Math.PI), scale = rand(1.5, 2.2);
      if (open(x, y, 0, CLEARANCE.plant)) lawn.push({ type: 'grass', x, y, rotation, scale, lush: 1 });
    }
  }
  return interleave(plants, lawn);
}

function planJungles(map: GameMap, meadows: Meadow[], open: Open, rand: (min?: number, max?: number) => number): Jungle[] {
  const out: Jungle[] = [];
  const centres: { x: number; y: number; reach: number }[] = [];
  const wet = (x: number, y: number, r: number): boolean => meadows.some((m) => m.pond !== undefined && Math.hypot(x - m.x, y - m.y) < m.pond + r);
  for (let n = Math.max(2, Math.round(map.size * map.size * JUNGLES_PER_CELL)), tries = 0; out.length < n && tries < n * 60; tries++) {
    const x = rand(0, map.size), y = rand(0, map.size);
    if (!open(x, y, 2) || wet(x, y, JUNGLE_GAP)) continue;
    if (map.bases.some((b) => Math.hypot(x - b.x, y - b.y) < JUNGLE_BASE_DISTANCE + JUNGLE_SPREAD[1])) continue;
    if (centres.some((c) => Math.hypot(x - c.x, y - c.y) < c.reach * 2 + JUNGLE_GAP)) continue;
    const discs: Jungle['discs'] = [{ x, y, radius: rand(...JUNGLE_DISC_RADIUS) }];
    for (let k = 1, m = Math.round(rand(...JUNGLE_DISCS)); k < m; k++) {
      const from = discs[Math.floor(rand(0, discs.length))]!, a = rand(0, 2 * Math.PI), d = rand(...JUNGLE_SPREAD);
      const dx = from.x + Math.cos(a) * d, dy = from.y + Math.sin(a) * d;
      if (!open(dx, dy) || wet(dx, dy, 2) || map.bases.some((b) => Math.hypot(dx - b.x, dy - b.y) < JUNGLE_BASE_DISTANCE)) continue;
      discs.push({ x: dx, y: dy, radius: rand(...JUNGLE_DISC_RADIUS) });
    }
    centres.push({ x, y, reach: Math.max(...discs.map((c) => Math.hypot(c.x - x, c.y - y) + c.radius)) });
    out.push({ discs });
  }
  return out;
}

// A dense undergrowth for each jungle; what already grew there turns green with it.
function withJunglePlants(plants: Plant[], jungles: Jungle[], meadows: Meadow[], open: Open, rand: (min?: number, max?: number) => number): Plant[] {
  const inJungle = (x: number, y: number): boolean => jungles.some((j) => j.discs.some((c) => Math.hypot(x - c.x, y - c.y) <= c.radius));
  const inPond = (x: number, y: number): boolean => meadows.some((m) => m.pond !== undefined && Math.hypot(x - m.x, y - m.y) < m.pond);
  for (const p of plants) if (inJungle(p.x, p.y)) p.lush = 1;
  const growth: Plant[] = [];
  for (const j of jungles) {
    for (const c of j.discs) {
      for (let k = 0, n = Math.round(Math.PI * c.radius * c.radius * JUNGLE_PLANTS); k < n; k++) {
        const a = rand(0, 2 * Math.PI), d = c.radius * Math.sqrt(rand());
        const x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d;
        let roll = rand(), type: Plant['type'] = 'grass';
        for (const [t, share] of JUNGLE_MIX) { if (roll < share) { type = t; break; } roll -= share; }
        const rotation = rand(0, 2 * Math.PI), scale = rand(0.8, 1.3);
        if (!open(x, y, 0, type === 'palm' || type === 'bush' ? CLEARANCE.tree : CLEARANCE.plant) || inPond(x, y)) continue;
        growth.push({ type, x, y, rotation, scale, lush: 1 });
      }
    }
  }
  return interleave(plants, shuffled(growth, rand));
}

function planLavaFields(map: GameMap, meadows: Meadow[], jungles: Jungle[], open: Open, rand: (min?: number, max?: number) => number): LavaField[] {
  const out: LavaField[] = [];
  const centres: { x: number; y: number; reach: number }[] = [];
  const hull = hullRect(map).size / 2 + LAVA_HULL_GAP;
  const taken = (x: number, y: number, r: number): boolean =>
    meadows.some((m) => Math.hypot(x - m.x, y - m.y) < m.radius + r + 1)
    || jungles.some((j) => j.discs.some((c) => Math.hypot(x - c.x, y - c.y) < c.radius + r + 1))
    || map.bases.some((b) => Math.hypot(x - b.x, y - b.y) < LAVA_BASE_DISTANCE + r)
    || Math.hypot(x - map.size / 2, y - map.size / 2) < hull + r;
  const farthest = LAVA_SPREAD[1] + LAVA_DISC_RADIUS[1];
  for (let n = Math.max(2, Math.round(map.size * map.size * LAVA_FIELDS_PER_CELL)), tries = 0; out.length < n && tries < n * 80; tries++) {
    const x = rand(0, map.size), y = rand(0, map.size), radius = rand(...LAVA_DISC_RADIUS);
    if (!open(x, y, 2, 1.5) || taken(x, y, radius)) continue;
    if (centres.some((c) => Math.hypot(x - c.x, y - c.y) < c.reach + farthest + LAVA_GAP)) continue;
    const discs: LavaField['discs'] = [{ x, y, radius }];
    for (let k = 1, m = Math.round(rand(...LAVA_DISCS)); k < m; k++) {
      const from = discs[Math.floor(rand(0, discs.length))]!, a = rand(0, 2 * Math.PI), d = rand(...LAVA_SPREAD), r = rand(...LAVA_DISC_RADIUS);
      const dx = from.x + Math.cos(a) * d, dy = from.y + Math.sin(a) * d;
      if (!open(dx, dy, 2) || taken(dx, dy, r) || Math.hypot(dx - x, dy - y) > LAVA_SPREAD[1]) continue;
      discs.push({ x: dx, y: dy, radius: r });
    }
    const vents: LavaField['vents'] = [];
    for (let k = 0, m = Math.round(rand(...LAVA_VENTS)); k < m; k++) {
      const c = discs[Math.floor(rand(0, discs.length))]!, a = rand(0, 2 * Math.PI), d = c.radius * rand(0, 0.5);
      const vx = c.x + Math.cos(a) * d, vy = c.y + Math.sin(a) * d;
      if (open(vx, vy, 0, VENT_CLEAR) && vents.every((v) => Math.hypot(v.x - vx, v.y - vy) > 2 * VENT_CLEAR)) vents.push({ x: vx, y: vy });
    }
    centres.push({ x, y, reach: Math.max(...discs.map((c) => Math.hypot(c.x - x, c.y - y) + c.radius)) });
    out.push({ discs, vents });
  }
  return out;
}

// What burns is gone from the lava, charred trunks still stand, and basalt columns rise from the crust.
function withLava(clutter: Clutter[], plants: Plant[], fields: LavaField[], open: Open, rand: (min?: number, max?: number) => number): { clutter: Clutter[]; plants: Plant[] } {
  const inLava = (x: number, y: number): boolean => fields.some((f) => f.discs.some((c) => Math.hypot(x - c.x, y - c.y) <= c.radius));
  const basalt: Clutter[] = [];
  for (const f of fields) {
    for (const c of f.discs) {
      for (let k = 0, n = Math.round(Math.PI * c.radius * c.radius * BASALT_PER_M2); k < n; k++) {
        const a = rand(0, 2 * Math.PI), d = c.radius * Math.sqrt(rand());
        const x = c.x + Math.cos(a) * d, y = c.y + Math.sin(a) * d, rotation = rand(0, 2 * Math.PI), scale = rand(0.7, 1.5);
        if (open(x, y, 0, CLEARANCE.basalt) && f.vents.every((v) => Math.hypot(v.x - x, v.y - y) > VENT_CLEAR)) basalt.push({ type: 'basalt', x, y, rotation, scale });
      }
    }
  }
  return {
    clutter: interleave(clutter.filter((c) => !(BURNT_CLUTTER.has(c.type) && inLava(c.x, c.y))), shuffled(basalt, rand)),
    plants: plants.filter((p) => p.type === 'deadTree' || !inLava(p.x, p.y)),
  };
}

// Spread evenly through the list, so a thinned prefix keeps its share of both.
function interleave<T>(base: T[], extra: T[]): T[] {
  const out: T[] = [];
  const total = base.length + extra.length;
  for (let i = 0, a = 0, b = 0; i < total; i++) {
    if (b < extra.length && (a >= base.length || (b + 1) * total <= (i + 1) * extra.length)) out.push(extra[b++]!);
    else out.push(base[a++]!);
  }
  return out;
}

// Shuffled, so that any prefix is an even thinning of the whole set.
function shuffled<T>(items: T[], rand: (min?: number, max?: number) => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rand(0, i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}

function planTracks(map: GameMap, rand: (min?: number, max?: number) => number): Track[] {
  const { size } = map;
  const tracks: Track[] = [];
  const n = Math.max(2, Math.round(size * size * TRACKS_PER_CELL));
  for (let i = 0; i < n; i++) {
    let x = rand(0, size), y = rand(0, size), heading = rand(0, 2 * Math.PI), turn = rand(-TRACK_TURN, TRACK_TURN);
    const points = [{ x, y }];
    const steps = Math.round(rand(...TRACK_STEPS));
    for (let k = 0; k < steps; k++) {
      turn = Math.max(-TRACK_TURN, Math.min(TRACK_TURN, turn + rand(-0.05, 0.05)));
      heading += turn;
      x += Math.cos(heading) * TRACK_STEP;
      y += Math.sin(heading) * TRACK_STEP;
      if (x < 0 || y < 0 || x >= size || y >= size) break;
      points.push({ x, y });
    }
    if (points.length > 3) tracks.push({ points });
  }
  return tracks;
}

function planRuins(map: GameMap, rand: (min?: number, max?: number) => number): RuinCell[] {
  const { size, blocked } = map;
  const building = new Int32Array(size * size).fill(-1);
  const ruins: RuinCell[] = [];
  let count = 0;
  for (let start = 0; start < blocked.length; start++) {
    if (!blocked[start] || building[start]! >= 0) continue;
    const id = count++;
    const cells = [start];
    building[start] = id;
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k]!, cx = i % size;
      for (const j of [cx > 0 ? i - 1 : -1, cx < size - 1 ? i + 1 : -1, i - size, i + size]) {
        if (j >= 0 && j < blocked.length && blocked[j] && building[j] === -1) { building[j] = id; cells.push(j); }
      }
    }
    const gutted = cells.length >= GUTTED_MIN_CELLS;
    // Picked by id, not by a draw, so existing seeds keep the rest of their decor.
    const tower = gutted && id % TOWER_EVERY === 0
      && cells.every((i) => map.bases.every((b) => Math.hypot((i % size) + 0.5 - b.x, Math.floor(i / size) + 0.5 - b.y) > TOWER_BASE_DISTANCE));
    const base = rand(GUTTED_MIN_BASE, LOW_RUIN_HEIGHT) * (tower ? TOWER_GROWTH : 1);
    const first = ruins.length;
    for (const i of cells) {
      const cx = i % size, cy = Math.floor(i / size);
      let height: number;
      if (gutted) {
        // Outer walls stand higher than the gutted interior, so the block reads as a burnt-out shell.
        const interior = isRuin(cx - 1, cy) && isRuin(cx + 1, cy) && isRuin(cx, cy - 1) && isRuin(cx, cy + 1);
        const drop = interior ? rand(INTERIOR_MIN_DROP, INTERIOR_MAX_DROP) : rand(0, EDGE_MAX_DROP) ** 2;
        height = Math.max(MIN_RUIN_HEIGHT, base - drop);
      } else {
        height = rand(MIN_RUIN_HEIGHT, PILE_MAX_HEIGHT);
      }
      ruins.push({ cx, cy, height, building: id });
    }
    // A shell took out one corner: the walls around it fall to a stump.
    const corners = ruins.slice(first).filter((r) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => !isRuin(r.cx + dx!, r.cy + dy!)).length >= 2);
    if (gutted && corners.length && rand() < COLLAPSE_CHANCE) {
      const hit = corners[Math.floor(rand(0, corners.length))]!;
      for (const r of ruins.slice(first)) {
        if (Math.hypot(r.cx - hit.cx, r.cy - hit.cy) <= COLLAPSE_RADIUS) r.height = Math.max(MIN_RUIN_HEIGHT, r.height * rand(0.35, 0.6));
      }
    }
  }
  return ruins;

  function isRuin(cx: number, cy: number): boolean {
    return cx >= 0 && cy >= 0 && cx < size && cy < size && blocked[cy * size + cx] === 1;
  }
}

function planRoads(map: GameMap, rand: (min?: number, max?: number) => number): Road[] {
  const c = map.size / 2;
  if (map.bases.length >= 2) {
    return map.bases.map((b) => {
      const dx = b.x - c, dy = b.y - c, d = Math.hypot(dx, dy);
      const k = (d - ROAD_STOP_SHORT) / d;
      return { x1: c, y1: c, x2: c + dx * k, y2: c + dy * k, width: ROAD_WIDTH };
    });
  }
  if (!map.bases.length) return [];
  const reach = map.size * SOLO_ROAD_REACH;
  const a = rand(0, Math.PI);
  return [a, a + Math.PI / 2].map((angle) => {
    const dx = Math.cos(angle) * reach, dy = Math.sin(angle) * reach;
    return { x1: c - dx, y1: c - dy, x2: c + dx, y2: c + dy, width: ROAD_WIDTH };
  });
}
