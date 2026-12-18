import { BALANCE } from '../sim/balance';
import { applyCommand } from '../sim/commands';
import { hullRect } from '../sim/map';
import { canPlace } from '../sim/placement';
import { centerOf, createGame, spawnEntity } from '../sim/state';
import { step } from '../sim/step';
import { liftStorm } from '../sim/systems/storm';
import { rowCells } from '../sim/testkit';
import type { BuildingKind, Entity, GameState, RobotKind, SimEvent } from '../sim/types';

// The intro's second act is a real game, played by this script instead of a player, and filmed in fast motion.
export type Beat = 'harvest' | 'grow' | 'raid' | 'line' | 'done';

export const COLONY_SEED = 7;
const ME = 0;
// The script never runs short: what the colony earns is not what the film is about.
const PLENTY = 1e6;
export const RAID_AT_TICK = 3000;
// Ahead of the tick at which the game lifts the Smog by itself.
export const LIFT_AT_TICK = 3500;
const GROW_AT_TICK = 600;
const WORKERS = 9;
const SOLDIERS = 6;
const BUILDERS_PER_SITE = 2;
// Open sites kept ahead of the welders: the line visibly grows from its head instead of appearing whole.
const SITES_AHEAD = 7;
// The rival colony's war party, sent at the mainframe once the Smog no longer holds it back.
const RIVAL = 1;
const RIVAL_COLOR = 1;
const RAID: readonly (readonly [RobotKind, number])[] = [['soldier', 9], ['heavy', 1]];
const RAID_DISTANCE = 30;

// Where each building goes, in cells from the mainframe: `along` toward the Mothership, `across` to its right.
interface Site { at: number; kind: BuildingKind; along: number; across: number }
const wall = (at: number, along: number, from: number, to: number): Site[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ at: at + i * 15, kind: 'barricade' as const, along, across: from + i }));
const PLAN: readonly Site[] = [
  { at: 100, kind: 'generator', along: -7, across: -6 },
  { at: 240, kind: 'generator', along: -7, across: -2 },
  { at: 400, kind: 'factory', along: -1, across: -11 },
  { at: 680, kind: 'generator', along: -7, across: 2 },
  { at: 850, kind: 'turret', along: 10, across: -7 },
  { at: 1020, kind: 'turret', along: 10, across: 6 },
  { at: 1230, kind: 'generator', along: -7, across: 6 },
  { at: 1450, kind: 'workshop', along: -1, across: 9 },
  { at: 1700, kind: 'turret', along: 4, across: -12 },
  { at: 1870, kind: 'turret', along: 4, across: 11 },
  { at: 2040, kind: 'generator', along: -11, across: -4 },
  { at: 2125, kind: 'generator', along: -11, across: 2 },
  ...wall(2250, 14, -9, -4),
  ...wall(2350, 14, 4, 9),
];

export interface Colony {
  readonly state: GameState;
  // The ticks at which the colony starts growing, at which the Smog lifts and the rival raids, and at which the welding starts.
  readonly ticks: { grow: number; raid: number; lift: number };
  // Centres the film aims at.
  readonly base: { x: number; y: number };
  readonly relay: { x: number; y: number };
  readonly ship: { x: number; y: number };
  readonly front: { x: number; y: number };
  beat(): Beat;
  // One tick of the game, the script's orders included.
  step(): SimEvent[];
  // Share of the line welded, from 0 to 1.
  lineProgress(): number;
  // The far end of the welded line, or the relay before the first segment.
  lineHead(): { x: number; y: number };
}

export function createColony(color: number): Colony {
  const state = createGame({ seed: COLONY_SEED, players: [{ name: '', color }, { name: '', color: color === RIVAL_COLOR ? 0 : RIVAL_COLOR }], debug: false, humans: false });
  const me = state.players[ME]!;
  me.materials = PLENTY;
  me.electricity = PLENTY;
  const mainframe = state.entities.get(me.mainframeId)!, relayEntity = state.entities.get(me.socketId)!;
  const hull = hullRect(state.map);
  const ship = { x: hull.x0 + hull.size / 2, y: hull.y0 + hull.size / 2 };
  const base = { x: me.baseX + 0.5, y: me.baseY + 0.5 };
  const reach = Math.hypot(ship.x - base.x, ship.y - base.y);
  const u = { x: Math.round((ship.x - base.x) / reach), y: Math.round((ship.y - base.y) / reach) };
  const v = { x: -u.y, y: u.x };
  const cell = (along: number, across: number): { x: number; y: number } => ({ x: me.baseX + along * u.x + across * v.x, y: me.baseY + along * u.y + across * v.y });
  const relay = centerOf(relayEntity);
  const front = cell(RAID_DISTANCE, 0);

  const mine = (kind: Entity['kind']): Entity[] => [...state.entities.values()].filter((e) => e.owner === ME && e.kind === kind);
  const harvesters = new Set(mine('worker').map((w) => w.id));
  const deposits = [...state.entities.values()].filter((e) => e.kind === 'deposit')
    .sort((a, b) => Math.hypot(a.x - base.x, a.y - base.y) - Math.hypot(b.x - base.x, b.y - base.y));
  const send = (cmd: Parameters<typeof applyCommand>[2]): void => applyCommand(state, ME, cmd);
  const harvest = (ids: number[], n: number): void => {
    const d = deposits.filter((e) => state.entities.has(e.id))[n % 2];
    if (d && ids.length) send({ type: 'target', ids, targetId: d.id, x: d.x, y: d.y });
  };

  let planned = 0;
  let row: { x: number; y: number }[] = [];
  let laid = 0;
  let raided = false;
  let lifted = false;
  let welders = 0;

  // The nearest spot to the planned one that the game accepts: a ruin or a heap may sit on the plan.
  const place = (site: Site): { x: number; y: number } | null => {
    for (let r = 0; r <= 4; r++) {
      for (let da = -r; da <= r; da++) for (let dc = -r; dc <= r; dc++) {
        if (Math.max(Math.abs(da), Math.abs(dc)) !== r) continue;
        const c = cell(site.along + da, site.across + dc);
        if (canPlace(state, ME, site.kind, c.x, c.y) === 'ok') return c;
      }
    }
    return null;
  };

  const script = (): void => {
    const t = state.tick;
    if (t === 0) {
      [...harvesters].forEach((id, i) => harvest([id], i));
      send({ type: 'setLoop', buildingId: mainframe.id, kind: 'worker' });
      const rally = cell(5, 0);
      send({ type: 'setRally', buildingId: mainframe.id, x: rally.x + 0.5, y: rally.y + 3.5 });
    }
    const workers = mine('worker');
    if (mainframe.loop === 'worker' && workers.length + mainframe.queue.length >= WORKERS) send({ type: 'setLoop', buildingId: mainframe.id, kind: null });
    const free = workers.filter((w) => !harvesters.has(w.id) && w.order?.type !== 'build' && w.order?.type !== 'harvest');

    const site = PLAN[planned];
    if (site && t >= site.at && free.length > 0) {
      const c = place(site);
      const near = (w: Entity): number => (c ? Math.hypot(w.x - c.x, w.y - c.y) : 0);
      if (c) send({ type: 'build', ids: free.sort((a, b) => near(a) - near(b)).slice(0, BUILDERS_PER_SITE).map((w) => w.id), kind: site.kind, x: c.x, y: c.y });
      planned++;
    } else if (!site) {
      // The colony is built: the builders join the harvest.
      free.forEach((w, i) => { harvesters.add(w.id); harvest([w.id], i); });
    }

    for (const factory of mine('factory')) {
      if (factory.buildProgress < 1) continue;
      if (factory.rallyX < 0) {
        const rally = cell(12, 0);
        send({ type: 'setRally', buildingId: factory.id, x: rally.x + 0.5, y: rally.y + 0.5 });
        send({ type: 'setLoop', buildingId: factory.id, kind: 'soldier' });
      }
      if (factory.loop && mine('soldier').length + factory.queue.length >= SOLDIERS) send({ type: 'setLoop', buildingId: factory.id, kind: null });
    }

    if (t >= RAID_AT_TICK && !raided) {
      raided = true;
      // The Smog kept every colony at home: it lifts, and the rival's robots are at the gate.
      liftStorm(state);
      const party: number[] = [];
      let i = 0;
      for (const [kind, count] of RAID) {
        for (let k = 0; k < count; k++, i++) {
          const c = cell(RAID_DISTANCE + (i % 3) * 2, ((i * 7) % 15) - 7);
          party.push(spawnEntity(state, kind, RIVAL, c.x + 0.5, c.y + 0.5).id);
        }
      }
      applyCommand(state, RIVAL, { type: 'target', ids: party, targetId: mainframe.id, x: base.x, y: base.y });
    }

    if (t >= LIFT_AT_TICK) {
      if (!lifted) {
        lifted = true;
        row = rowCells(state, ME);
        send({ type: 'setRally', buildingId: mainframe.id, x: relay.x + u.x * 2 + v.x * 2, y: relay.y + u.y * 2 + v.y * 2 });
      }
      if (welders < BALANCE.pipeline.pipewelderCap && mainframe.queue.length === 0) {
        send({ type: 'produce', buildingId: mainframe.id, kind: 'pipewelder' });
        welders++;
      }
      const ids = mine('pipewelder').map((w) => w.id);
      const open = mine('pipeline').filter((s) => s.buildProgress < 1).length;
      if (ids.length > 0 && laid < row.length && open < SITES_AHEAD) {
        const c = row[laid]!;
        if (canPlace(state, ME, 'pipeline', c.x, c.y) === 'ok') {
          send({ type: 'build', ids, kind: 'pipeline', x: c.x, y: c.y });
          laid++;
        }
      }
    }
  };

  return {
    state, base, relay, ship, front,
    ticks: { grow: GROW_AT_TICK, raid: RAID_AT_TICK, lift: LIFT_AT_TICK },
    beat(): Beat {
      if (state.outcome) return 'done';
      if (state.tick < GROW_AT_TICK) return 'harvest';
      if (state.tick < RAID_AT_TICK) return 'grow';
      return state.tick < LIFT_AT_TICK ? 'raid' : 'line';
    },
    step(): SimEvent[] {
      if (state.outcome) return [];
      // step() clears the events: what the script's own orders raised is kept aside.
      state.events = [];
      script();
      const scripted = state.events;
      step(state);
      return [...scripted, ...state.events];
    },
    lineProgress(): number {
      if (row.length === 0) return 0;
      let done = 0;
      for (const s of mine('pipeline')) done += s.buildProgress;
      return done / row.length;
    },
    lineHead(): { x: number; y: number } {
      let head = relay, far = -1;
      for (const s of mine('pipeline')) {
        if (s.buildProgress < 1) continue;
        const d = Math.hypot(s.x + 0.5 - relay.x, s.y + 0.5 - relay.y);
        if (d > far) { far = d; head = { x: s.x + 0.5, y: s.y + 0.5 }; }
      }
      return head;
    },
  };
}
