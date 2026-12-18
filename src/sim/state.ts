import { BALANCE } from './balance';
import { cellIndex, generateMap, hullRect, relayOrigin } from './map';
import { fieldWindow } from './pathfinding';
import { nextRandom } from './rng';
import { NEUTRAL } from './types';
import type { Entity, EntityId, GameConfig, GameMap, GameState, Kind, PlayerId, PlayerState, ResearchKind } from './types';

const BUILDINGS: ReadonlySet<Kind> = new Set(['generator', 'barricade', 'turret', 'factory', 'workshop', 'mainframe', 'socket', 'pipeline', 'mothership']);

export const RESEARCH: readonly ResearchKind[] = ['turretRange', 'turretRate', 'armor'];
export function hasResearch(p: PlayerState | undefined, tech: ResearchKind): boolean {
  return !!p && (p.research & (1 << RESEARCH.indexOf(tech))) !== 0;
}

export function isBuilding(kind: Kind): boolean {
  return BUILDINGS.has(kind);
}

export function isHuman(kind: Kind): boolean {
  return kind === 'pillard' || kind === 'tireur' || kind === 'buggy' || kind === 'belier';
}

export function isRobot(kind: Kind): boolean {
  return kind === 'worker' || kind === 'soldier' || kind === 'saboteur' || kind === 'heavy' || kind === 'pipewelder';
}

export function isCombatRobot(kind: Kind): boolean {
  return kind === 'soldier' || kind === 'heavy';
}

export function footprintCells(kind: Kind, x: number, y: number): { cx: number; cy: number }[] {
  const n = BALANCE.kinds[kind].footprint;
  const cells: { cx: number; cy: number }[] = [];
  for (let dy = 0; dy < n; dy++) for (let dx = 0; dx < n; dx++) cells.push({ cx: Math.floor(x) + dx, cy: Math.floor(y) + dy });
  return cells;
}

export function isFreeCell(state: GameState, cx: number, cy: number): boolean {
  if (cx < 0 || cy < 0 || cx >= state.map.size || cy >= state.map.size) return false;
  const i = cellIndex(state.map, cx, cy);
  return state.map.blocked[i] === 0 && state.occupancy[i] === 0;
}

export function centerOf(e: Entity): { x: number; y: number } {
  const n = BALANCE.kinds[e.kind].footprint;
  return { x: e.x + n / 2, y: e.y + n / 2 };
}

export function nearestLivingSocket(state: GameState, x: number, y: number): EntityId {
  let best: EntityId = 0, bestD = Infinity;
  for (const p of state.players) {
    const socket = p.alive ? state.entities.get(p.socketId) : undefined;
    if (!socket) continue;
    const c = centerOf(socket);
    const d = Math.hypot(c.x - x, c.y - y);
    if (d < bestD) { best = socket.id; bestD = d; }
  }
  return best;
}

function bumpFieldVersions(state: GameState, kind: Kind, x: number, y: number): void {
  const n = BALANCE.kinds[kind].footprint;
  const fx = Math.floor(x), fy = Math.floor(y);
  for (const p of state.players) {
    const w = fieldWindow(state, p.id);
    if (w && fx < w.x0 + w.size && fx + n > w.x0 && fy < w.y0 + w.size && fy + n > w.y0) state.fieldVersions[p.id] = (state.fieldVersions[p.id] ?? 0) + 1;
  }
}

export function spawnEntity(state: GameState, kind: Kind, owner: PlayerId, x: number, y: number): Entity {
  const maxHp = BALANCE.kinds[kind].hp;
  const e: Entity = {
    id: state.nextId++, kind, owner, x, y, hp: maxHp, maxHp,
    order: null, path: null, pathVersion: -1, pathGoalX: x, pathGoalY: y, postX: x, postY: y, cooldown: 0,
    buildProgress: 1, amount: kind === 'deposit' ? BALANCE.depositAmount : 0,
    queue: [], loop: null, rallyX: -1, rallyY: -1,
    cargo: kind === 'buggy' ? BALANCE.buggy.cargo : 0, aimId: 0,
  };
  if (isHuman(kind)) {
    const socketId = nearestLivingSocket(state, x, y);
    if (socketId) e.order = { type: 'unplug', targetId: socketId };
  }
  state.entities.set(e.id, e);
  if (BALANCE.kinds[kind].footprint > 0) {
    for (const c of footprintCells(kind, x, y)) state.occupancy[cellIndex(state.map, c.cx, c.cy)] = e.id;
    state.gridVersion++;
    bumpFieldVersions(state, kind, x, y);
  }
  return e;
}

export function removeEntity(state: GameState, id: EntityId): void {
  const e = state.entities.get(id);
  if (!e) return;
  if (BALANCE.kinds[e.kind].footprint > 0) {
    for (const c of footprintCells(e.kind, e.x, e.y)) {
      const i = cellIndex(state.map, c.cx, c.cy);
      if (state.occupancy[i] === id) state.occupancy[i] = 0;
    }
    state.gridVersion++;
    bumpFieldVersions(state, e.kind, e.x, e.y);
  }
  state.entities.delete(id);
  const centre = centerOf(e);
  state.events.push({ type: 'death', id, kind: e.kind, x: centre.x, y: centre.y });
}

const DEPOSIT_CLEARANCE = 2;

function ruinWithin(map: GameMap, cx: number, cy: number, cells: number): boolean {
  for (let y = cy - cells; y <= cy + cells; y++) {
    for (let x = cx - cells; x <= cx + cells; x++) {
      if (x >= 0 && y >= 0 && x < map.size && y < map.size && map.blocked[cellIndex(map, x, y)]) return true;
    }
  }
  return false;
}

export function createGame(config: GameConfig): GameState {
  const map = generateMap(config.seed, config.players.length);
  const state: GameState = {
    tick: 0, seed: config.seed, rngState: config.seed, debug: config.debug, humans: config.humans ?? false,
    phase: 'build', phaseEndsTick: BALANCE.waves.firstAtTick, waveNumber: 0,
    nextWaveDirs: [], pendingSpawns: [], players: [],
    entities: new Map(), nextId: 1, map,
    occupancy: new Int32Array(map.size * map.size), gridVersion: 0,
    fieldVersions: config.players.map(() => 0), flowFields: new Map(), finalSpawn: { nextTick: 0, count: 0 },
    unplug: new Map(), stormActive: true, invincibleSocket: false, invincibleUnits: false,
    events: [], outcome: null,
  };
  state.nextWaveDirs = [nextRandom(state) * 2 * Math.PI, nextRandom(state) * 2 * Math.PI];

  const isFree = (cx: number, cy: number): boolean => isFreeCell(state, cx, cy);
  // clearance: cells round the picked one that must hold no ruin either.
  const pickCell = (base: { x: number; y: number }, minD: number, maxD: number, clearance = 0): { cx: number; cy: number } => {
    for (;;) {
      const a = nextRandom(state) * 2 * Math.PI;
      const d = minD + nextRandom(state) * (maxD - minD);
      const cx = Math.floor(base.x + Math.cos(a) * d), cy = Math.floor(base.y + Math.sin(a) * d);
      if (isFree(cx, cy) && !ruinWithin(map, cx, cy, clearance)) return { cx, cy };
    }
  };

  const hull = hullRect(map);
  spawnEntity(state, 'mothership', NEUTRAL, hull.x0, hull.y0);

  config.players.forEach((p, id) => {
    const base = map.bases[id]!;
    const mainframe = spawnEntity(state, 'mainframe', id, base.x - 1, base.y - 1);
    const relay = relayOrigin(map.size, base);
    const socket = spawnEntity(state, 'socket', id, relay.x, relay.y);
    state.players.push({
      id, name: p.name, alive: true,
      electricity: BALANCE.start.electricity, materials: BALANCE.start.materials,
      mainframeId: mainframe.id, socketId: socket.id, baseX: base.x, baseY: base.y, color: p.color, research: 0,
      pipeLinked: 0, pipeTotal: 0, pipeGap: 0, pipeCut: false,
    });
    for (let i = 0; i < BALANCE.depositsPerBase; i++) {
      // Off the walls, so the heap is neither hidden behind a ruin nor hemmed in for the workers.
      const c = pickCell(base, 18, 30, DEPOSIT_CLEARANCE);
      spawnEntity(state, 'deposit', NEUTRAL, c.cx, c.cy);
    }
    const robots: ('worker' | 'soldier')[] = [
      ...Array<'worker'>(BALANCE.start.workers).fill('worker'),
      ...Array<'soldier'>(BALANCE.start.soldiers).fill('soldier'),
    ];
    for (const kind of robots) {
      const c = pickCell(base, 3, 8);
      spawnEntity(state, kind, id, c.cx + 0.5, c.cy + 0.5);
    }
  });

  const n = config.players.length;
  const c = map.size / 2, sector = (2 * Math.PI) / n, r = BALANCE.centre.depositRadius;
  for (let i = 0; i < n; i++) {
    const a = i * sector + sector / 2;
    const cx = Math.floor(c + Math.cos(a) * r), cy = Math.floor(c + Math.sin(a) * r);
    if (!isFree(cx, cy)) continue;
    const d = spawnEntity(state, 'deposit', NEUTRAL, cx, cy);
    d.amount = BALANCE.centre.depositAmount;
  }
  return state;
}

