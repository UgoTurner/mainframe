import { expect, test } from 'vitest';
import { cellIndex } from './map';
import { centerOf, footprintCells, removeEntity, spawnEntity } from './state';
import { BALANCE } from './balance';
import { hullRect } from './pipeline';
import { HUMANS, NEUTRAL } from './types';
import { all, newGame, only, players, run } from './testkit';

test('a new game has the starting kit', () => {
  const s = newGame(); const p = s.players[0]!;
  expect(all(s, 'worker', 0)).toHaveLength(3); expect(all(s, 'soldier', 0)).toHaveLength(1);
  expect(p.materials).toBe(100); expect(p.electricity).toBe(50);
  expect(all(s, 'deposit')).toHaveLength(5);
  expect(s.phase).toBe('build'); expect(s.phaseEndsTick).toBe(1200); expect(s.nextWaveDirs).toHaveLength(2);
});
test('buildings occupy their cells and removal frees them', () => {
  const s = newGame(); const t = spawnEntity(s, 'turret', 0, 70, 70);
  const cells = footprintCells('turret', 70, 70); expect(cells).toHaveLength(4);
  for (const c of cells) expect(s.occupancy[cellIndex(s.map, c.cx, c.cy)]).toBe(t.id);
  const v = s.gridVersion; removeEntity(s, t.id);
  for (const c of cells) expect(s.occupancy[cellIndex(s.map, c.cx, c.cy)]).toBe(0);
  expect(s.gridVersion).toBeGreaterThan(v); expect(s.events.some(e => e.type === 'death' && e.id === t.id)).toBe(true);
});
test('deposits occupy their own distinct cell', () => {
  const s = newGame(); const cells = new Set<number>();
  for (const d of all(s, 'deposit')) {
    const i = cellIndex(s.map, Math.floor(d.x), Math.floor(d.y));
    expect(s.occupancy[i]).toBe(d.id); cells.add(i);
  }
  expect(cells.size).toBe(5);
});
test.each([2, 8, 15])('deposits keep two cells clear of the ruins, seed %i', (seed) => {
  const s = newGame({ seed });
  for (const d of all(s, 'deposit')) {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) expect(s.map.blocked[cellIndex(s.map, Math.floor(d.x) + dx, Math.floor(d.y) + dy)]).toBe(0);
  }
});

test('the mothership sits at the centre and each sacred relay stands on its side of the mainframe', () => {
  const s = newGame({ players: players(2) }); const ship = only(s, 'mothership'); const h = hullRect(s.map);
  expect(ship.owner).toBe(NEUTRAL); expect([ship.x, ship.y]).toEqual([h.x0, h.y0]);
  const c = s.map.size / 2;
  for (const p of s.players) {
    const socket = s.entities.get(p.socketId)!; const mf = s.entities.get(p.mainframeId)!;
    expect(footprintCells('socket', socket.x, socket.y)).toHaveLength(4);
    const dist = (e: typeof socket) => Math.hypot(centerOf(e).x - c, centerOf(e).y - c);
    expect(dist(socket)).toBeLessThan(dist(mf));
    for (const cell of footprintCells('socket', socket.x, socket.y)) {
      expect(s.occupancy[cellIndex(s.map, cell.cx, cell.cy)]).toBe(socket.id);
      expect(s.map.blocked[cellIndex(s.map, cell.cx, cell.cy)]).toBe(0);
    }
  }
});
test('no human comes and the mainframe trickles scrap', () => {
  const s = newGame({ players: players(2) }); const before = s.players[0]!.materials;
  run(s, 60);
  expect([...s.entities.values()].some(e => e.owner === HUMANS)).toBe(false);
  expect(s.players[0]!.materials - before).toBeCloseTo(BALANCE.mainframeMaterialIncome * 3, 5);
});
