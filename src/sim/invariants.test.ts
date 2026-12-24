import { expect, test } from 'vitest';
import { maxOpenPipeCells } from './balance';
import { checkInvariants } from './invariants';
import { cellIndex } from './map';
import { removeEntity, spawnEntity } from './state';
import { all, newGame, only, players, rowCells, run } from './testkit';
import type { GameState } from './types';

const fresh = () => newGame({ players: players(4) });
const worker = (s: GameState) => all(s, 'worker', 0)[0]!;
const mainframe = (s: GameState) => s.entities.get(s.players[0]!.mainframeId)!;

test('a fresh game has no violation', () => {
  expect(checkInvariants(newGame({ players: players(4) }))).toEqual([]);
});

test('a game after 3700 ticks has no violation', () => {
  const s = fresh(); run(s, 3700);
  expect(checkInvariants(s)).toEqual([]);
});

test('an order aimed at an entity removed by the last step is no violation', () => {
  const s = fresh(); const d = all(s, 'deposit')[0]!;
  worker(s).order = { type: 'harvest', targetId: d.id };
  s.events = []; removeEntity(s, d.id);
  expect(checkInvariants(s)).toEqual([]);
});

test.each<[string, string, (s: GameState) => void]>([
  ['non-finite x', 'x', s => { worker(s).x = NaN; }],
  ['non-finite y', 'y', s => { worker(s).y = Infinity; }],
  ['non-finite hp', 'hp', s => { worker(s).hp = NaN; }],
  ['non-finite buildProgress', 'buildProgress', s => { mainframe(s).buildProgress = NaN; }],
  ['non-finite amount', 'amount', s => { all(s, 'deposit')[0]!.amount = Infinity; }],
  ['non-finite cooldown', 'cooldown', s => { worker(s).cooldown = -Infinity; }],
  ['hp at zero', 'hp', s => { worker(s).hp = 0; }],
  ['hp above maxHp', 'hp', s => { const w = worker(s); w.hp = w.maxHp + 1; }],
  ['position off the grid', 'position', s => { worker(s).x = -1; }],
  ['building cell missing from occupancy', 'occupancy', s => { const m = mainframe(s); s.occupancy[cellIndex(s.map, m.x, m.y)] = 0; }],
  ['occupancy names a removed entity', 'occupancy', s => { const w = worker(s); s.occupancy[cellIndex(s.map, Math.floor(w.x), Math.floor(w.y))] = 99999; }],
  ['occupancy names a building that does not cover the cell', 'occupancy', s => { const w = worker(s); s.occupancy[cellIndex(s.map, Math.floor(w.x), Math.floor(w.y))] = mainframe(s).id; }],
  ['building on a blocked cell', 'blocked', s => { const m = mainframe(s); s.map.blocked[cellIndex(s.map, m.x, m.y)] = 1; }],
  ['building off the disc', 'disc', s => { s.map.blocked[0] = 0; spawnEntity(s, 'barricade', 0, 0, 0); }],
  ['order aimed at a removed entity', 'targetId', s => { worker(s).order = { type: 'harvest', targetId: 99999 }; }],
  ['queue on a building that cannot produce', 'queue', s => { all(s, 'deposit')[0]!.queue.push({ kind: 'worker', ticksLeft: 10 }); }],
  ['non-finite electricity', 'electricity', s => { s.players[0]!.electricity = NaN; }],
  ['negative materials', 'materials', s => { s.players[0]!.materials = -1; }],
  ['live player with a removed mainframe', 'mainframeId', s => { s.players[0]!.mainframeId = 99999; }],
  ['live player with another player\'s relay', 'socketId', s => { s.players[0]!.socketId = s.players[1]!.socketId; }],
  ['dead player still owning entities', 'owns', s => { s.players[1]!.alive = false; }],
  ['more linked segments than segments', 'pipeLinked', s => { s.players[0]!.pipeLinked = 1; }],
  ['non-finite pipeGap', 'pipeGap', s => { s.players[0]!.pipeGap = Infinity; }],
  ['no mothership', 'mothership', s => { removeEntity(s, only(s, 'mothership').id); }],
  ['mothership owned by a player', 'mothership', s => { only(s, 'mothership').owner = 0; }],
  ['too many open pipeline sites', 'maxOpenSites', s => {
    for (const c of rowCells(s, 0).slice(0, maxOpenPipeCells(s.map.lineGap) + 1)) spawnEntity(s, 'pipeline', 0, c.x, c.y).buildProgress = 0;
  }],
  ['winner not alive', 'winner', s => { s.outcome = { winner: 7, uploaded: false }; }],
])('%s is one violation about %s', (_name, field, corrupt) => {
  const s = fresh(); corrupt(s);
  const v = checkInvariants(s);
  expect(v).toHaveLength(1);
  expect(v[0]).toContain(field);
});
