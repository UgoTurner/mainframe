import { BALANCE, maxOpenPipeCells } from './balance';
import { cellIndex } from './map';
import { inDisc } from './pipeline';
import { footprintCells } from './state';
import { NEUTRAL } from './types';
import type { Entity, GameState } from './types';

const FINITE_FIELDS = ['x', 'y', 'hp', 'buildProgress', 'amount', 'cooldown'] as const;

const label = (e: Entity): string => `entity ${e.id} (${e.kind} of ${e.owner})`;

function checkEntity(state: GameState, e: Entity, justRemoved: ReadonlySet<number>, out: string[]): void {
  const { map } = state;
  for (const f of FINITE_FIELDS) if (!Number.isFinite(e[f])) out.push(`${label(e)}: ${f} is ${e[f]}`);
  // Indestructible kinds (relay, mothership, deposit) have no hit points at all.
  if (Number.isFinite(e.hp) && e.maxHp > 0 && !(e.hp > 0 && e.hp <= e.maxHp)) out.push(`${label(e)}: hp ${e.hp} outside (0, ${e.maxHp}]`);
  if (Number.isFinite(e.x) && Number.isFinite(e.y) && !(e.x >= 0 && e.y >= 0 && e.x < map.size && e.y < map.size)) {
    out.push(`${label(e)}: position (${e.x}, ${e.y}) off the ${map.size}-cell grid`);
  }
  // A target removed by this very step is let through: its readers drop or replace the order on their next pass (harvest moves on to the next deposit).
  if (e.order && 'targetId' in e.order && !state.entities.has(e.order.targetId) && !justRemoved.has(e.order.targetId)) {
    out.push(`${label(e)}: ${e.order.type} order targetId ${e.order.targetId} is not a live entity`);
  }
  if (e.queue.length > 0 && !((e.kind === 'mainframe' || e.kind === 'factory') && e.buildProgress >= 1)) {
    out.push(`${label(e)}: queue of ${e.queue.length} on something that is not a finished production building`);
  }
  if (BALANCE.kinds[e.kind].footprint === 0 || !Number.isFinite(e.x) || !Number.isFinite(e.y)) return;
  let missing = 0, blocked = 0, offDisc = 0;
  for (const c of footprintCells(e.kind, e.x, e.y)) {
    if (c.cx < 0 || c.cy < 0 || c.cx >= map.size || c.cy >= map.size) { missing++; continue; }
    const i = cellIndex(map, c.cx, c.cy);
    if (state.occupancy[i] !== e.id) missing++;
    if (e.kind === 'mothership') continue;
    if (map.blocked[i]) blocked++;
    if (!inDisc(map, c.cx, c.cy)) offDisc++;
  }
  if (missing) out.push(`${label(e)}: ${missing} footprint cells do not hold its id in occupancy`);
  if (blocked) out.push(`${label(e)}: ${blocked} footprint cells are blocked`);
  if (offDisc) out.push(`${label(e)}: ${offDisc} footprint cells are off the disc`);
}

function checkOccupancy(state: GameState, out: string[]): void {
  const { map } = state;
  for (let i = 0; i < state.occupancy.length; i++) {
    const id = state.occupancy[i]!;
    if (id === 0) continue;
    const e = state.entities.get(id);
    const cx = i % map.size, cy = Math.floor(i / map.size);
    if (!e) { out.push(`occupancy cell (${cx}, ${cy}) names ${id}, not a live entity`); continue; }
    const covers = BALANCE.kinds[e.kind].footprint > 0 && footprintCells(e.kind, e.x, e.y).some(c => c.cx === cx && c.cy === cy);
    if (!covers) out.push(`occupancy cell (${cx}, ${cy}) names ${label(e)}, whose footprint does not cover it`);
  }
}

// One sentence per broken rule of a sound game state; empty when the state is sound.
export function checkInvariants(state: GameState): string[] {
  const out: string[] = [];
  const owned = new Map<number, number>();
  const openSites = new Map<number, number>();
  let motherships = 0;
  const justRemoved = new Set<number>();
  for (const ev of state.events) if (ev.type === 'death') justRemoved.add(ev.id);
  for (const e of state.entities.values()) {
    checkEntity(state, e, justRemoved, out);
    owned.set(e.owner, (owned.get(e.owner) ?? 0) + 1);
    if (e.kind === 'pipeline' && e.buildProgress < 1) openSites.set(e.owner, (openSites.get(e.owner) ?? 0) + 1);
    if (e.kind === 'mothership') {
      motherships++;
      if (e.owner !== NEUTRAL) out.push(`${label(e)}: mothership is not owned by NEUTRAL`);
    }
  }
  checkOccupancy(state, out);
  if (motherships !== 1) out.push(`${motherships} mothership entities instead of exactly one`);

  for (const p of state.players) {
    const who = `player ${p.id}`;
    if (!Number.isFinite(p.electricity) || p.electricity < 0) out.push(`${who}: electricity is ${p.electricity}`);
    if (!Number.isFinite(p.materials) || p.materials < 0) out.push(`${who}: materials is ${p.materials}`);
    if (p.alive) {
      const mf = state.entities.get(p.mainframeId), relay = state.entities.get(p.socketId);
      if (mf?.kind !== 'mainframe' || mf.owner !== p.id) out.push(`${who}: mainframeId ${p.mainframeId} is not its live mainframe`);
      if (relay?.kind !== 'socket' || relay.owner !== p.id) out.push(`${who}: socketId ${p.socketId} is not its live relay`);
      if (!Number.isFinite(p.pipeGap)) out.push(`${who}: pipeGap is ${p.pipeGap}`);
    } else if (owned.get(p.id)) {
      out.push(`${who} is dead but still owns ${owned.get(p.id)} entities`);
    }
    if (!(p.pipeLinked <= p.pipeTotal)) out.push(`${who}: pipeLinked ${p.pipeLinked} > pipeTotal ${p.pipeTotal}`);
    const open = openSites.get(p.id) ?? 0;
    if (open > maxOpenPipeCells(state.map.lineGap)) out.push(`${who}: ${open} open pipeline sites > maxOpenSites ${maxOpenPipeCells(state.map.lineGap)}`);
  }

  const winner = state.outcome?.winner;
  if (winner !== undefined && winner !== null && !state.players[winner]?.alive) out.push(`outcome winner ${winner} is not a live player`);
  return out;
}
