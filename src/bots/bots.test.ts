import { expect, test } from 'vitest';
import { BALANCE } from '../sim/balance';
import { cellIndex } from '../sim/map';
import { canPlace } from '../sim/placement';
import { applyCommand } from '../sim/commands';
import { centerOf, removeEntity, spawnEntity } from '../sim/state';
import { step } from '../sim/step';
import { liftStorm } from '../sim/systems/storm';
import { eliminate } from '../sim/elimination';
import { gapToHull, hullRect } from '../sim/pipeline';
import { all, newGame, players, rowCells } from '../sim/testkit';
import { layPipeline } from './pipeline';
import type { GameState, Kind, SimEvent } from '../sim/types';
import { BOT_THINK_TICKS, botCommands, createBot } from './bot';
import type { Bot } from './bot';
import { inBaseZone } from '../sim/zone';

const play = (s: GameState, bots: Map<number, Bot>, ticks: number) => { const denied: SimEvent[] = []; for (let i = 0; i < ticks; i++) { step(s, botCommands(s, bots)); denied.push(...s.events.filter(e => e.type === 'denied')); } return denied; };
const finished = (s: GameState, kind: Kind) => all(s, kind, 0).filter(e => e.buildProgress >= 1).length;

test('the passive bot never gives an order', () => {
  const s = newGame(); expect(createBot('passive').think(s, 0)).toEqual([]);
});
test('the defender builds an economy and a defence, is never refused an order, and survives wave 3', () => {
  const s = newGame(); const denied = play(s, new Map([[0, createBot('defender')]]), 6000);
  expect(s.players[0]!.alive).toBe(true); expect(denied).toEqual([]);
  expect(finished(s, 'turret')).toBeGreaterThanOrEqual(2); expect(finished(s, 'generator')).toBeGreaterThanOrEqual(2); expect(finished(s, 'factory')).toBe(1);
  expect(all(s, 'worker', 0).some(w => w.order?.type === 'harvest')).toBe(true);
});
test('botCommands only speaks on think ticks, for living players, and can skip a seat', () => {
  const s = newGame({ players: players(2) }); const bots = new Map([[0, createBot('defender')], [1, createBot('defender')]]);
  expect(new Set(botCommands(s, bots).map(c => c.playerId))).toEqual(new Set([0, 1]));
  expect(botCommands(s, bots, id => id === 1).every(c => c.playerId === 0)).toBe(true);
  s.players[0]!.alive = false; expect(botCommands(s, bots).every(c => c.playerId === 1)).toBe(true);
  s.tick = 1; expect(botCommands(s, bots)).toEqual([]);
});
test('two runs of the same game with bots are identical', () => {
  const runOnce = () => { const s = newGame({ players: players(2) }); play(s, new Map([[0, createBot('defender')], [1, createBot('defender')]]), 2500); return [...s.entities.values()].map(e => [e.id, e.kind, e.x, e.y, e.hp]); };
  expect(runOnce()).toEqual(runOnce());
});
// Review Focus 5
test('a bot with no worker and no deposit left keeps going and rebuilds', () => {
  const s = newGame(); s.invincibleSocket = true; for (const e of [...all(s, 'worker', 0), ...all(s, 'deposit')]) removeEntity(s, e.id);
  const bots = new Map([[0, createBot('defender')]]); expect(() => play(s, bots, 600)).not.toThrow(); expect(all(s, 'worker', 0).length).toBeGreaterThan(0);
  const p = s.players[0]!; for (let y = 0; y < s.map.size; y++) for (let x = 0; x < s.map.size; x++) if (Math.hypot(x - p.baseX, y - p.baseY) > 4) s.map.blocked[cellIndex(s.map, x, y)] = 1;
  s.gridVersion++; p.materials = 999; expect(() => play(s, bots, 200)).not.toThrow();
});
test('an unfinished building no worker can reach does not stop the bot from building', () => {
  const s = newGame(); s.invincibleSocket = true; const p = s.players[0]!; const x = p.baseX - 12, y = p.baseY + 12;
  expect(canPlace(s, 0, 'turret', x, y)).toBe('ok');
  const t = spawnEntity(s, 'turret', 0, x, y); t.buildProgress = 0;
  for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) if (dx < 0 || dx > 1 || dy < 0 || dy > 1) s.map.blocked[cellIndex(s.map, x + dx, y + dy)] = 1;
  s.gridVersion++;
  expect(play(s, new Map([[0, createBot('defender')]]), 800)).toEqual([]);
  expect(t.buildProgress).toBe(0); expect(finished(s, 'generator')).toBeGreaterThanOrEqual(1);
});
test('a destroyed turret is rebuilt', () => {
  const s = newGame(); s.invincibleSocket = true; const bots = new Map([[0, createBot('defender')]]);
  play(s, bots, 4500); expect(finished(s, 'turret')).toBe(6);
  removeEntity(s, all(s, 'turret', 0)[0]!.id); play(s, bots, 600); expect(finished(s, 'turret')).toBe(6);
});

// Ruins round the hull keep the aggressor from winning the race, so the raid tests watch the raid.
const sealHull = (s: GameState) => {
  const h = hullRect(s.map);
  for (let y = h.y0 - 1; y <= h.y0 + h.size; y++) for (let x = h.x0 - 1; x <= h.x0 + h.size; x++) if (gapToHull(s.map, x, y) === 0 && !s.occupancy[cellIndex(s.map, x, y)]) s.map.blocked[cellIndex(s.map, x, y)] = 1;
  s.gridVersion++;
};
const duel = () => { const s = newGame({ players: players(2) }); sealHull(s); s.phaseEndsTick = 1e9; const p = s.players[0]!; p.materials = 5000; p.electricity = 5000; return s; };

test('the aggressor stays home during the storm', () => {
  const s = duel(); const p = s.players[0]!; const denied = play(s, new Map([[0, createBot('aggressor')]]), 3000);
  expect(denied).toEqual([]); expect([...s.entities.values()].filter(e => e.owner === 0).every(e => Math.hypot(e.x - p.baseX, e.y - p.baseY) <= BALANCE.baseRadius + 3)).toBe(true);
});
test('once the storm is lifted the aggressor raids the nearest player and destroys its mainframe', () => {
  const s = duel(); liftStorm(s); const bots = new Map([[0, createBot('aggressor')]]);
  for (let i = 0; i < 12000 && !s.outcome; i++) step(s, botCommands(s, bots));
  expect(s.outcome).toEqual({ winner: 0, uploaded: false }); expect(s.players[1]!.alive).toBe(false);
});
test('the aggressor destroys a turret of its target', () => {
  const s = duel(); liftStorm(s); s.invincibleSocket = true; const so = s.entities.get(s.players[1]!.socketId)!;
  const x = Math.floor(so.x) + BALANCE.kinds.socket.footprint + 1, y = Math.floor(so.y);
  expect(canPlace(s, 1, 'turret', x, y)).toBe('ok'); const t = spawnEntity(s, 'turret', 1, x, y);
  const denied = play(s, new Map([[0, createBot('aggressor')]]), 12000);
  expect(denied).toEqual([]); expect(s.entities.has(t.id)).toBe(false);
});

const R = BALANCE.bots.raid;
const army = (s: GameState, owner: number) => [...s.entities.values()].filter(e => e.owner === owner && (e.kind === 'soldier' || e.kind === 'heavy'));
const raidUntil = (s: GameState, bot: Bot, done: () => boolean, max = 12000) => { const bots = new Map([[0, bot]]); for (let i = 0; i < max && !done(); i++) step(s, botCommands(s, bots)); };
const duelWithTurret = () => {
  const s = duel(); liftStorm(s); s.invincibleSocket = true; const so = s.entities.get(s.players[1]!.socketId)!;
  const t = spawnEntity(s, 'turret', 1, Math.floor(so.x) + BALANCE.kinds.socket.footprint + 1, Math.floor(so.y)); return { s, so, t };
};

test('the aggressor gathers out of turret range', () => {
  const { s, so } = duelWithTurret(); const bot = createBot('aggressor'); const c = centerOf(so); let closest = Infinity;
  raidUntil(s, bot, () => {
    if (bot.raid!.stage !== 'assault') for (const e of army(s, 0)) closest = Math.min(closest, Math.hypot(e.x - c.x, e.y - c.y));
    return bot.raid!.stage === 'assault';
  });
  expect(bot.raid!.stage).toBe('assault'); expect(closest).toBeGreaterThan(15);
});
test('the aggressor sends its soldiers to the mainframe after its heavies', () => {
  const { s, t } = duelWithTurret(); s.invincibleUnits = true; const bot = createBot('aggressor'); const c = centerOf(t);
  const near = (kind: Kind) => all(s, kind, 0).filter(e => Math.hypot(e.x - c.x, e.y - c.y) <= BALANCE.kinds.soldier.range + 1).length;
  raidUntil(s, bot, () => near('soldier') > 0, 9000);
  expect(near('soldier')).toBeGreaterThan(0); expect(near('heavy')).toBe(all(s, 'heavy', 0).length);
});
test('the aggressor retreats when its army is broken, then re-arms', () => {
  const s = duel(); liftStorm(s); s.invincibleSocket = true; const bot = createBot('aggressor'); const bots = new Map([[0, bot]]);
  raidUntil(s, bot, () => bot.raid!.stage === 'assault');
  const survivors = army(s, 0).slice(0, 2); for (const e of army(s, 0).slice(2)) removeEntity(s, e.id);
  play(s, bots, BOT_THINK_TICKS); expect(bot.raid).toMatchObject({ stage: 'home', targetId: null });
  play(s, bots, 600); expect(survivors.every(e => inBaseZone(s.players[0]!, e.x, e.y))).toBe(true);
});
// Review Focus 4
test('the aggressor comes home when the waves unplug its target', () => {
  const s = newGame({ players: players(3) }); sealHull(s); s.phaseEndsTick = 1e9; liftStorm(s); const p = s.players[0]!; p.materials = 5000; p.electricity = 5000;
  const bot = createBot('aggressor'); const bots = new Map([[0, bot]]);
  raidUntil(s, bot, () => bot.raid!.stage === 'gather');
  eliminate(s, s.players[bot.raid!.targetId!]!); play(s, bots, BOT_THINK_TICKS); expect(bot.raid!.stage).toBe('home');
  raidUntil(s, bot, () => bot.raid!.stage === 'gather', 6000);
  expect(bot.raid!.stage).toBe('gather'); expect(army(s, 0).length).toBeGreaterThanOrEqual(R.minCombat);
});
test('the aggressor does not repeat its orders', () => {
  const s = duel(); liftStorm(s); const bot = createBot('aggressor');
  raidUntil(s, bot, () => bot.raid!.stage === 'gather');
  for (const e of army(s, 0)) e.order = null;
  const first = bot.think(s, 0); expect(first.some(c => c.type === 'move')).toBe(true);
  for (const cmd of first) applyCommand(s, 0, cmd);
  expect(bot.think(s, 0).filter(c => c.type === 'move')).toEqual([]);
});

// The first n finished segments of the owner's shortest row to the hull.
const layRowPart = (s: GameState, owner: number, n: number) => rowCells(s, owner).slice(0, n).map(c => spawnEntity(s, 'pipeline', owner, c.x, c.y));
const race = () => { const s = newGame({ players: players(2) }); liftStorm(s); return s; };
test('a defender bot connects its pipeline in an undisturbed game', () => {
  const s = race(); const bots = new Map([[1, createBot('defender')]]);
  for (let i = 0; i < 20000 && !s.outcome; i++) step(s, botCommands(s, bots));
  expect(s.outcome).toEqual({ winner: 1, uploaded: true });
});
test('the bot refills a gap', () => {
  const s = race(); const bots = new Map([[1, createBot('defender')]]);
  for (let i = 0; i < 20000 && s.players[1]!.pipeLinked < 10; i++) step(s, botCommands(s, bots));
  const relay = s.entities.get(s.players[1]!.socketId)!;
  const byDistance = all(s, 'pipeline', 1).filter(e => e.buildProgress >= 1).sort((a, b) => Math.hypot(a.x - relay.x, a.y - relay.y) - Math.hypot(b.x - relay.x, b.y - relay.y));
  removeEntity(s, byDistance[4]!.id); step(s); expect(s.players[1]!.pipeCut).toBe(true);
  for (let i = 0; i < 8000 && s.players[1]!.pipeCut; i++) step(s, botCommands(s, bots));
  expect(s.players[1]!.pipeCut).toBe(false);
});
// Review Focus 2
test('no route, no command', () => {
  const s = race(); const h = hullRect(s.map);
  for (let y = h.y0 - 1; y <= h.y0 + h.size; y++) for (let x = h.x0 - 1; x <= h.x0 + h.size; x++) {
    if (gapToHull(s.map, x, y) !== 0) continue;
    const i = cellIndex(s.map, x, y); s.map.blocked[i] = 0; if (s.occupancy[i]) removeEntity(s, s.occupancy[i]!);
    spawnEntity(s, 'pipeline', 0, x, y);
  }
  let cmds: ReturnType<typeof layPipeline> = [];
  expect(() => { cmds = layPipeline(s, 1); }).not.toThrow();
  expect(cmds.filter(c => c.type === 'build')).toEqual([]);
});
test('an aggressor sends a few idle warbots to the front of a rival line that is ahead', () => {
  const s = race(); const p = s.players[0]!;
  const row = layRowPart(s, 1, 20);
  s.players[1]!.pipeGap = 5; s.players[1]!.pipeLinked = row.length; p.pipeGap = 50;
  for (let i = 0; i < BALANCE.bots.cut.minCombat; i++) spawnEntity(s, 'soldier', 0, p.baseX + 3.5 + i, p.baseY + 3.5);
  const cmds = createBot('aggressor').think(s, 0).filter(c => c.type === 'target' && s.entities.get(c.targetId)?.kind === 'pipeline');
  const front = row.reduce((a, b) => (gapToHull(s.map, b.x, b.y) < gapToHull(s.map, a.x, a.y) ? b : a));
  expect(cmds).toHaveLength(1);
  expect(cmds[0]).toMatchObject({ targetId: front.id }); expect((cmds[0] as { ids: number[] }).ids).toHaveLength(BALANCE.bots.cut.squad);
});
