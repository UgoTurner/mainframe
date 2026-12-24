import { expect, test } from 'vitest';
import { BALANCE, pipeSpan, pipelineBuildTicks } from './balance';
import { applyCommand } from './commands';
import { removeEntity, spawnEntity } from './state';
import { step } from './step';
import { damage } from './systems/combat';
import { liftStorm } from './systems/storm';
import { all, layRow, newGame, only, players, rowCells, run } from './testkit';
import type { BuildingKind, GameState } from './types';

const game = () => { const s = newGame({ debug: true, players: players(2) }); liftStorm(s); s.players[0]!.materials = 1000; return s; };
const build = (s: GameState, kind: BuildingKind, c: { x: number; y: number }, ids: number[] = []) => {
  s.events = []; applyCommand(s, 0, { type: 'build', ids, kind, x: c.x, y: c.y });
  return s.events.find(e => e.type === 'denied');
};
const denied = (reason: string) => ({ type: 'denied', playerId: 0, reason });
const segmentAt = (s: GameState, c: { x: number; y: number }) => all(s, 'pipeline', 0).find(e => e.x === c.x && e.y === c.y);

test('a segment must touch the relay or the attached chain', () => {
  const s = game(); const row = rowCells(s, 0);
  expect(build(s, 'pipeline', row[0]!)).toBeUndefined(); expect(segmentAt(s, row[0]!)?.buildProgress).toBe(0);
  expect(build(s, 'pipeline', row[3]!)).toEqual(denied('link'));
});
test('pipeline building is refused during the storm', () => {
  const s = newGame({ debug: true, players: players(2) }); const row = rowCells(s, 0); const mf = s.players[0]!.mainframeId;
  expect(build(s, 'pipeline', row[0]!)).toEqual(denied('storm'));
  s.events = []; applyCommand(s, 0, { type: 'produce', buildingId: mf, kind: 'pipewelder' }); expect(s.events).toContainEqual(denied('locked'));
  liftStorm(s);
  expect(build(s, 'pipeline', row[0]!)).toBeUndefined();
  applyCommand(s, 0, { type: 'produce', buildingId: mf, kind: 'pipewelder' }); expect(s.entities.get(mf)!.queue.map(q => q.kind)).toEqual(['pipewelder']);
});
test.each([[2, 10, 80, 422], [10, 111, 79.4, 38]])('with %i players ten open pipes are %i cells, cost %f of scrap in all, and a cell welds in %i ticks', (n, cap, spent, ticks) => {
  const s = newGame({ debug: true, players: players(n) }); liftStorm(s); s.players[0]!.materials = 1000; const row = rowCells(s, 0);
  for (let i = 0; i < cap; i++) expect(build(s, 'pipeline', row[i]!)).toBeUndefined();
  expect(1000 - s.players[0]!.materials).toBeCloseTo(spent, 1); expect(pipelineBuildTicks(s.map.lineGap)).toBe(ticks);
  expect(build(s, 'pipeline', row[cap]!)).toEqual(denied('cap'));
});
test('pipewelders share out the open sites, on a planned row and on a right-click', () => {
  const s = game(); const row = rowCells(s, 0);
  const layers = [0, 1, 2].map(i => spawnEntity(s, 'pipewelder', 0, row[0]!.x + 0.5, row[0]!.y + 2.5 + i)); const ids = layers.map(l => l.id);
  const targets = () => layers.map(l => (l.order?.type === 'build' ? l.order.targetId : null));
  for (let i = 0; i < 5; i++) applyCommand(s, 0, { type: 'build', ids, kind: 'pipeline', x: row[i]!.x, y: row[i]!.y });
  expect(new Set(targets()).size).toBe(3); expect(targets()).not.toContain(null);
  for (const l of layers) l.order = null;
  const site = segmentAt(s, row[4]!)!;
  applyCommand(s, 0, { type: 'target', ids, targetId: site.id, x: site.x, y: site.y });
  expect(new Set(targets()).size).toBe(3); expect(targets()).toContain(site.id);
  run(s, 2000);
  expect(row.slice(0, 5).every(c => segmentAt(s, c)!.buildProgress >= 1)).toBe(true);
});
test('a pipewelder stands by the middle of the pipe it welds', () => {
  const s = newGame({ debug: true, players: players(10) }); liftStorm(s); s.players[0]!.materials = 1000;
  const span = pipeSpan(s.map.lineGap); const row = rowCells(s, 0).slice(0, 2 * span);
  const relay = s.entities.get(s.players[0]!.socketId)!; const w = spawnEntity(s, 'pipewelder', 0, relay.x - 1.5, relay.y - 1.5);
  for (const c of row) expect(build(s, 'pipeline', c, [w.id])).toBeUndefined();
  let farthest = 0;
  for (let t = 0; t < 4000 && !row.every(c => segmentAt(s, c)!.buildProgress >= 1); t++) {
    const before = new Map(all(s, 'pipeline', 0).map(e => [e.id, e.buildProgress]));
    step(s);
    for (const e of all(s, 'pipeline', 0)) if (e.buildProgress !== before.get(e.id)) farthest = Math.max(farthest, Math.hypot(e.x + 0.5 - w.x, e.y + 0.5 - w.y));
  }
  expect(row.every(c => segmentAt(s, c)!.buildProgress >= 1)).toBe(true);
  expect(span).toBeGreaterThan(8); expect(farthest).toBeLessThanOrEqual(span / 2 + BALANCE.workReach + 1);
});
test('no segment inside a rival base zone', () => {
  const s = game(); const rival = s.players[1]!;
  expect(build(s, 'pipeline', { x: rival.baseX + 5, y: rival.baseY + 5 })).toEqual(denied('zone'));
});
test('barricades and segments are never neighbours', () => {
  const s = game(); const row = rowCells(s, 0); const [a, b] = [row[0]!, row[1]!];
  const side = { x: a.x - b.x, y: a.y - b.y }, across = { x: side.y, y: side.x };
  spawnEntity(s, 'pipeline', 0, a.x, a.y);
  expect(build(s, 'barricade', { x: a.x + across.x - side.x, y: a.y + across.y - side.y })).toEqual(denied('blocked'));
  expect(build(s, 'barricade', { x: a.x + 2 * across.x, y: a.y + 2 * across.y })).toBeUndefined();
  spawnEntity(s, 'barricade', 0, b.x + across.x, b.y + across.y);
  expect(build(s, 'pipeline', b)).toEqual(denied('blocked'));
});
test('only pipewelders build pipeline, and they build nothing else', () => {
  const s = game(); const row = rowCells(s, 0); const p = s.players[0]!;
  const worker = all(s, 'worker', 0)[0]!; worker.x = row[0]!.x + 0.5; worker.y = row[0]!.y + 1.5;
  const layer = spawnEntity(s, 'pipewelder', 0, p.baseX + 10.5, p.baseY + 10.5);
  build(s, 'pipeline', row[0]!, [worker.id]); const seg = segmentAt(s, row[0]!)!;
  build(s, 'generator', { x: p.baseX + 10, y: p.baseY + 12 }, [layer.id]); const gen = only(s, 'generator', 0);
  applyCommand(s, 0, { type: 'target', ids: [worker.id], targetId: seg.id, x: seg.x, y: seg.y });
  applyCommand(s, 0, { type: 'target', ids: [layer.id], targetId: gen.id, x: gen.x, y: gen.y });
  for (const w of all(s, 'worker', 0)) if (w !== worker) removeEntity(s, w.id);
  run(s, 100); expect(seg.buildProgress).toBe(0); expect(gen.buildProgress).toBe(0);
  applyCommand(s, 0, { type: 'target', ids: [layer.id], targetId: seg.id, x: seg.x, y: seg.y });
  run(s, 260 + pipelineBuildTicks(s.map.lineGap)); expect(seg.buildProgress).toBe(1);
});
test('the first finished line touching the hull wins', () => {
  const s = game(); layRow(s, 1); step(s);
  expect(s.outcome).toEqual({ winner: 1, uploaded: true }); expect(s.events).toContainEqual({ type: 'uploaded', playerId: 1 });
  expect(s.players[1]!.pipeGap).toBe(0);
});
test('an unfinished segment does not conduct', () => {
  const s = game(); const row = layRow(s, 1); row[Math.floor(row.length / 2)]!.buildProgress = 0.5; step(s);
  expect(s.outcome).toBeNull();
});
// Review Focus 5
test('a cut line stops counting until the gap is refilled', () => {
  const s = game(); const cells = rowCells(s, 0); const row = layRow(s, 0); removeEntity(s, row.pop()!.id);
  removeEntity(s, row[3]!.id); step(s);
  const p = s.players[0]!; expect(p.pipeCut).toBe(true); expect(p.pipeLinked).toBe(3); expect(p.pipeTotal).toBe(row.length - 1);
  expect(build(s, 'pipeline', cells[cells.length - 1]!)).toEqual(denied('link'));
  expect(build(s, 'pipeline', cells[3]!)).toBeUndefined();
  segmentAt(s, cells[3]!)!.buildProgress = 1; step(s);
  expect(p.pipeCut).toBe(false); expect(p.pipeLinked).toBe(row.length);
});
test('destroying a segment raises pipelineCut for its owner', () => {
  const s = game(); const seg = layRow(s, 1)[2]!; s.events = [];
  damage(s, seg, 1e6); expect(s.events).toContainEqual({ type: 'pipelineCut', playerId: 1 });
});
test('a warbot cuts a rival line on its own, but shoots a unit in reach first', () => {
  // Without its last segment the line has not won yet, so the game keeps running.
  const s = game(); const row = layRow(s, 1); removeEntity(s, row.pop()!.id); const seg = row[10]!;
  const bot = spawnEntity(s, 'soldier', 0, seg.x + 4.5, seg.y + 0.5);
  const guard = spawnEntity(s, 'worker', 1, seg.x + 6.5, seg.y + 0.5);
  run(s, 5); expect(bot.order).toEqual({ type: 'attack', targetId: guard.id });
  removeEntity(s, guard.id); run(s, 400);
  expect(row.filter(e => s.entities.has(e.id)).length).toBeLessThan(row.length); expect(s.players[1]!.pipeCut).toBe(true);
});
