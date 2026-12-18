import { BALANCE } from '../sim/balance';
import { findPath } from '../sim/pathfinding';
import { canPlace } from '../sim/placement';
import { centerOf, footprintCells, hasResearch, isBuilding, isFreeCell, isRobot } from '../sim/state';
import { hasWorkshop, robotCount } from '../sim/systems/economy';
import type { BuildingKind, Command, Entity, GameState, Kind, PlayerId, ResearchKind, RobotKind } from '../sim/types';
import { inBaseZone } from '../sim/zone';

export interface Plan {
  goals: [BuildingKind, number][];
  workers: number;
  army: Partial<Record<RobotKind, number>>;
  research: ResearchKind[];
}

const ARMY_ORDER: RobotKind[] = ['soldier', 'heavy'];

const SITE_BANDS: Partial<Record<BuildingKind, { min: number; max: number }>> = BALANCE.bots.siteBands;

// The orders of one think share a budget, so two of them never spend the same resources.
interface Budget { electricity: number; materials: number; robots: number }

function spend(budget: Budget, kind: Kind): boolean {
  const c = BALANCE.kinds[kind].cost;
  if (budget.electricity < c.electricity || budget.materials < c.materials) return false;
  budget.electricity -= c.electricity;
  budget.materials -= c.materials;
  return true;
}

function nearest(units: Entity[], x: number, y: number): Entity | undefined {
  let best: Entity | undefined, bestD = Infinity;
  for (const u of units) {
    const d = Math.hypot(u.x - x, u.y - y);
    if (d < bestD) { best = u; bestD = d; }
  }
  return best;
}

function borderFree(state: GameState, kind: BuildingKind, x: number, y: number): boolean {
  const n = BALANCE.kinds[kind].footprint;
  for (let dy = -1; dy <= n; dy++) {
    for (let dx = -1; dx <= n; dx++) {
      const inside = dx >= 0 && dx < n && dy >= 0 && dy < n;
      if (!inside && !isFreeCell(state, x + dx, y + dy)) return false;
    }
  }
  return true;
}

function withinWorkReach(x: number, y: number, b: Entity): boolean {
  const n = BALANCE.kinds[b.kind].footprint;
  return Math.hypot(Math.max(b.x - x, 0, x - (b.x + n)), Math.max(b.y - y, 0, y - (b.y + n))) <= BALANCE.workReach;
}

// The construction system walks toward the centre; a path that ends out of work reach leaves the worker stuck with its order.
function canReach(state: GameState, w: Entity, b: Entity): boolean {
  if (withinWorkReach(w.x, w.y, b)) return true;
  const c = centerOf(b);
  const end = findPath(state, w.x, w.y, c.x, c.y)?.at(-1);
  return !!end && withinWorkReach(end.x, end.y, b);
}

// canPlace ignores robots: a footprint over one of our robots would wall it in.
function robotCells(state: GameState, playerId: PlayerId): Set<string> {
  const cells = new Set<string>();
  for (const e of state.entities.values()) if (e.owner === playerId && isRobot(e.kind)) cells.add(`${Math.floor(e.x)},${Math.floor(e.y)}`);
  return cells;
}

function findSite(state: GameState, playerId: PlayerId, kind: BuildingKind): { x: number; y: number } | null {
  const p = state.players[playerId]!;
  const robots = robotCells(state, playerId);
  const band = SITE_BANDS[kind];
  if (!band) return null;
  const anchor = state.entities.get(kind === 'turret' ? p.socketId : p.mainframeId);
  if (!anchor) return null;
  const a = centerOf(anchor);
  const half = BALANCE.kinds[kind].footprint / 2;
  let best: { x: number; y: number } | null = null, bestD = Infinity;
  const r = Math.ceil(band.max + half);
  for (let y = Math.floor(a.y) - r; y <= Math.floor(a.y) + r; y++) {
    for (let x = Math.floor(a.x) - r; x <= Math.floor(a.x) + r; x++) {
      const d = Math.hypot(x + half - a.x, y + half - a.y);
      if (d < band.min || d > band.max || d >= bestD) continue;
      if (canPlace(state, playerId, kind, x, y) !== 'ok' || !borderFree(state, kind, x, y)) continue;
      if (footprintCells(kind, x, y).some(c => robots.has(`${c.cx},${c.cy}`))) continue;
      best = { x, y }; bestD = d;
    }
  }
  return best;
}

export function manageBase(state: GameState, playerId: PlayerId, plan: Plan): Command[] {
  const p = state.players[playerId];
  if (!p) return [];
  const cmds: Command[] = [];
  const budget: Budget = { electricity: p.electricity, materials: p.materials, robots: robotCount(state, playerId) };
  const mine = [...state.entities.values()].filter(e => e.owner === playerId);
  const workers = mine.filter(e => e.kind === 'worker');
  const busy = new Set<number>();

  // Workers at the mainframe.
  const mainframe = state.entities.get(p.mainframeId);
  if (mainframe && mainframe.queue.length === 0 && workers.length < plan.workers && budget.robots < BALANCE.robotCap && spend(budget, 'worker')) {
    cmds.push({ type: 'produce', buildingId: mainframe.id, kind: 'worker' });
    budget.robots++;
  }

  // Construction: finish what is started before placing anything new, unless no worker can reach it.
  let finishing = false;
  for (const b of mine) {
    // Pipeline sites are the pipewelders' business, see layPipeline.
    if (!isBuilding(b.kind) || b.buildProgress >= 1 || b.kind === 'pipeline') continue;
    if (workers.some(w => w.order?.type === 'build' && w.order.targetId === b.id && canReach(state, w, b))) { finishing = true; continue; }
    const c = centerOf(b);
    if (!inBaseZone(p, c.x, c.y)) continue;
    const w = workers
      .filter(u => !busy.has(u.id))
      .sort((u, v) => Math.hypot(u.x - c.x, u.y - c.y) - Math.hypot(v.x - c.x, v.y - c.y) || u.id - v.id)
      .find(u => canReach(state, u, b));
    if (!w) continue;
    finishing = true;
    busy.add(w.id);
    cmds.push({ type: 'target', ids: [w.id], targetId: b.id, x: c.x, y: c.y });
  }
  if (!finishing) {
    for (const [kind, count] of plan.goals) {
      if (mine.filter(e => e.kind === kind).length >= count) continue;
      const cost = BALANCE.kinds[kind].cost;
      if (budget.electricity < cost.electricity || budget.materials < cost.materials) break;
      const site = findSite(state, playerId, kind);
      if (!site) continue;
      const n = BALANCE.kinds[kind].footprint;
      const w = nearest(workers, site.x + n / 2, site.y + n / 2);
      if (!w) break;
      spend(budget, kind);
      busy.add(w.id);
      cmds.push({ type: 'build', ids: [w.id], kind, x: site.x, y: site.y });
      break;
    }
  }

  // After construction, so an idle worker given a build order this think is not sent to harvest over it.
  const deposits = [...state.entities.values()].filter(e => e.kind === 'deposit' && inBaseZone(p, centerOf(e).x, centerOf(e).y));
  for (const w of workers) {
    if (w.order !== null || busy.has(w.id)) continue;
    const d = nearest(deposits, w.x, w.y);
    if (!d) break;
    const c = centerOf(d);
    cmds.push({ type: 'target', ids: [w.id], targetId: d.id, x: c.x, y: c.y });
  }

  // Army at a finished factory.
  const factory = mine.find(e => e.kind === 'factory' && e.buildProgress >= 1 && e.queue.length === 0);
  if (factory) {
    for (const kind of ARMY_ORDER) {
      const wanted = plan.army[kind] ?? 0;
      const have = mine.filter(e => e.kind === kind).length + mine.reduce((n, e) => n + e.queue.filter(q => q.kind === kind).length, 0);
      if (have >= wanted || (kind === 'heavy' && !hasWorkshop(state, playerId))) continue;
      if (budget.robots < BALANCE.robotCap && spend(budget, kind)) {
        cmds.push({ type: 'produce', buildingId: factory.id, kind });
        budget.robots++;
      }
      break;
    }
  }

  // Research at a finished workshop.
  const workshop = mine.find(e => e.kind === 'workshop' && e.buildProgress >= 1);
  const tech = plan.research.find(t => !hasResearch(p, t));
  if (workshop && tech && budget.electricity >= BALANCE.research[tech].electricity) {
    budget.electricity -= BALANCE.research[tech].electricity;
    cmds.push({ type: 'research', buildingId: workshop.id, tech });
  }
  return cmds;
}

