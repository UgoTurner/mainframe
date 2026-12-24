import { clampCell, isWalkable, planPath } from './pathfinding';
import { canPlace } from './placement';
import { BALANCE, pipeCellCost } from './balance';
import { isHostileTarget } from './systems/combat';
import { freeSite, sitesTaken } from './systems/construction';
import { canAfford, canEverProduce, enqueue, pay } from './systems/economy';
import { centerOf, footprintCells, hasResearch, isBuilding, isCombatRobot, isFreeCell, RESEARCH, removeEntity, spawnEntity } from './state';
import { liftStorm } from './systems/storm';
import { eliminate } from './elimination';
import { startFinal, startWave } from './systems/waves';
import type { Command, DebugAction, Entity, EntityId, GameState, PlayerId } from './types';
import { inBaseZone } from './zone';

// The first unit goes to the exact point, the others to the nearest walkable cell centres around it.
function spreadGoals(state: GameState, x: number, y: number, n: number): { x: number; y: number }[] {
  const goals = [{ x, y }];
  const cx = clampCell(state.map.size, x), cy = clampCell(state.map.size, y);
  for (let r = 1; goals.length < n && r < state.map.size; r++) {
    const ring: { dx: number; dy: number }[] = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isWalkable(state, cx + dx, cy + dy)) ring.push({ dx, dy });
      }
    }
    ring.sort((a, b) => a.dx * a.dx + a.dy * a.dy - (b.dx * b.dx + b.dy * b.dy));
    for (const c of ring) if (goals.length < n) goals.push({ x: cx + c.dx + 0.5, y: cy + c.dy + 0.5 });
  }
  return goals;
}

function moveUnits(state: GameState, playerId: PlayerId, ids: EntityId[], x: number, y: number): void {
  const units = [...new Set(ids)]
    .map((id) => state.entities.get(id))
    .filter((e): e is Entity => e?.owner === playerId && !isBuilding(e.kind))
    .sort((a, b) => a.id - b.id);
  const goals = spreadGoals(state, x, y, units.length);
  units.forEach((e, i) => {
    const g = goals[i] ?? { x, y };
    e.order = { type: 'move', x: g.x, y: g.y };
    e.postX = g.x; e.postY = g.y;
    planPath(state, e, g.x, g.y);
  });
}

function applyDebug(state: GameState, playerId: PlayerId, action: DebugAction): void {
  switch (action.type) {
    case 'give': {
      const p = state.players[playerId];
      if (p) { p.electricity += action.electricity; p.materials += action.materials; }
      break;
    }
    case 'startWave':
      if (state.phase !== 'final') startWave(state, action.n);
      break;
    case 'startFinal':
      if (state.phase !== 'final') startFinal(state);
      break;
    case 'spawn': {
      if (BALANCE.kinds[action.kind].footprint === 0) { spawnEntity(state, action.kind, action.owner, action.x, action.y); break; }
      const x = Math.floor(action.x), y = Math.floor(action.y);
      if (footprintCells(action.kind, x, y).every((c) => isFreeCell(state, c.cx, c.cy))) spawnEntity(state, action.kind, action.owner, x, y);
      break;
    }
    case 'kill':
      for (const id of action.ids) {
        const kind = state.entities.get(id)?.kind;
        if (kind !== 'mainframe' && kind !== 'socket' && kind !== 'mothership') removeEntity(state, id);
      }
      break;
    case 'liftStorm':
      liftStorm(state);
      break;
    case 'unplugPlayer': {
      const p = state.players[action.playerId];
      if (p) eliminate(state, p);
      break;
    }
    case 'invincibleSocket':
      state.invincibleSocket = action.on;
      break;
    case 'invincibleUnits':
      state.invincibleUnits = action.on;
      break;
  }
}

function stormDenies(state: GameState, playerId: PlayerId, cmd: Command): boolean {
  if (!state.stormActive) return false;
  const p = state.players[playerId];
  if (!p) return false;
  switch (cmd.type) {
    case 'move':
    case 'setRally':
      return !inBaseZone(p, cmd.x, cmd.y);
    case 'target': {
      const t = state.entities.get(cmd.targetId);
      if (!t) return false;
      const c = centerOf(t);
      return !inBaseZone(p, c.x, c.y);
    }
    default:
      return false;
  }
}

export function applyCommand(state: GameState, playerId: PlayerId, cmd: Command): void {
  if (cmd.type !== 'debug' && !state.players[playerId]?.alive) return;
  if (stormDenies(state, playerId, cmd)) { state.events.push({ type: 'denied', playerId, reason: 'storm' }); return; }
  switch (cmd.type) {
    case 'move':
      moveUnits(state, playerId, cmd.ids, cmd.x, cmd.y);
      break;
    case 'target': {
      const t = state.entities.get(cmd.targetId);
      const hostile = !!t && isHostileTarget(playerId, t);
      const isDeposit = t?.kind === 'deposit';
      const workable = !!t && t.owner === playerId && isBuilding(t.kind) && (t.buildProgress < 1 || t.hp < t.maxHp);
      const builder = t?.kind === 'pipeline' ? 'pipewelder' : 'worker';
      const unhandled: EntityId[] = [];
      // Several pipewelders sent to one open site: the first takes it, the others the nearest sites still free.
      const spread = workable && t.kind === 'pipeline' && t.buildProgress < 1;
      const taken = spread ? sitesTaken(state, playerId, new Set(cmd.ids)) : new Set<EntityId>();
      taken.delete(cmd.targetId);
      let first = true;
      for (const id of cmd.ids) {
        const e = state.entities.get(id);
        if (e?.owner !== playerId) continue;
        if (hostile && isCombatRobot(e.kind)) { e.order = { type: 'attack', targetId: t.id }; e.path = null; }
        else if (isDeposit && e.kind === 'worker') { e.order = { type: 'harvest', targetId: t.id }; e.cooldown = 0; }
        else if (workable && e.kind === builder) {
          const site = spread && !first ? freeSite(state, e, taken) ?? t : t;
          first = false;
          taken.add(site.id);
          e.order = { type: 'build', targetId: site.id }; e.path = null;
        }
        else unhandled.push(id);
      }
      moveUnits(state, playerId, unhandled, cmd.x, cmd.y);
      break;
    }
    case 'build': {
      const p = state.players[playerId];
      if (!p) break;
      if (cmd.kind === 'pipeline' && state.stormActive) { state.events.push({ type: 'denied', playerId, reason: 'storm' }); break; }
      const place = canPlace(state, playerId, cmd.kind, cmd.x, cmd.y);
      if (place !== 'ok') { state.events.push({ type: 'denied', playerId, reason: place }); break; }
      const cellCost = pipeCellCost(state.map.lineGap);
      if (cmd.kind === 'pipeline' ? p.materials < cellCost : !canAfford(p, cmd.kind)) { state.events.push({ type: 'denied', playerId, reason: 'cost' }); break; }
      if (cmd.kind === 'pipeline') p.materials -= cellCost;
      else pay(p, cmd.kind);
      const b = spawnEntity(state, cmd.kind, playerId, Math.floor(cmd.x), Math.floor(cmd.y));
      b.buildProgress = 0;
      b.hp = b.maxHp * BALANCE.buildStartHpRatio;
      if (cmd.kind === 'pipeline') {
        // One pipewelder per new site, the nearest with no site of its own: a planned row is shared out, not swarmed.
        const free = cmd.ids.map((id) => state.entities.get(id)).filter((e): e is Entity => {
          if (e?.owner !== playerId || e.kind !== 'pipewelder') return false;
          const site = e.order?.type === 'build' ? state.entities.get(e.order.targetId) : undefined;
          return !(site?.kind === 'pipeline' && site.buildProgress < 1);
        });
        const d = (e: Entity): number => Math.hypot(e.x - b.x - 0.5, e.y - b.y - 0.5);
        const layer = free.sort((u, v) => d(u) - d(v) || u.id - v.id)[0];
        if (layer) { layer.order = { type: 'build', targetId: b.id }; layer.path = null; }
        break;
      }
      for (const id of cmd.ids) {
        const e = state.entities.get(id);
        if (e?.owner !== playerId || e.kind !== 'worker') continue;
        e.order = { type: 'build', targetId: b.id };
        e.path = null;
      }
      break;
    }
    case 'produce': {
      const b = state.entities.get(cmd.buildingId);
      if (b?.owner === playerId) enqueue(state, b, cmd.kind, true);
      break;
    }
    case 'setLoop': {
      const b = state.entities.get(cmd.buildingId);
      if (b?.owner === playerId && (cmd.kind === null || canEverProduce(b, cmd.kind))) b.loop = cmd.kind;
      break;
    }
    case 'setRally': {
      const b = state.entities.get(cmd.buildingId);
      if (b?.owner === playerId) { b.rallyX = cmd.x; b.rallyY = cmd.y; }
      break;
    }
    case 'research': {
      const p = state.players[playerId], b = state.entities.get(cmd.buildingId);
      const cost = BALANCE.research[cmd.tech]?.electricity;
      if (!p || cost === undefined || b?.owner !== playerId || b.kind !== 'workshop' || b.buildProgress < 1 || hasResearch(p, cmd.tech)) break;
      if (p.electricity < cost) { state.events.push({ type: 'denied', playerId, reason: 'cost' }); break; }
      p.electricity -= cost;
      p.research |= 1 << RESEARCH.indexOf(cmd.tech);
      break;
    }
    case 'demolish': {
      const p = state.players[playerId];
      if (!p) break;
      for (const id of new Set(cmd.ids)) {
        const b = state.entities.get(id);
        if (b?.owner !== playerId || b.kind !== 'barricade') continue;
        p.materials += Math.floor(BALANCE.kinds.barricade.cost.materials * BALANCE.demolishRefund);
        removeEntity(state, id);
      }
      break;
    }
    case 'debug':
      if (state.debug) applyDebug(state, playerId, cmd.action);
      break;
  }
}
