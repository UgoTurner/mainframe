import { expect, test } from 'vitest';
import { makeSnapshot, type EntityView, type Snapshot } from '../net/protocol';
import { canPlace, canPlaceView } from '../sim/placement';
import { spawnEntity } from '../sim/state';
import { step } from '../sim/step';
import { liftStorm } from '../sim/systems/storm';
import { layRow, newGame, players, rowCells } from '../sim/testkit';
import { pipeRow } from './input';
import { type BuildingKind, type Kind, type PlayerState } from '../sim/types';
import { actionHelp } from './actionHelp';
import { actionsFor, DENIED_TEXT, endTitle, formatClock, mainframeInDanger, ownSelection, phaseLabel, raceStandings, relayInfo } from './hud';

const rich = { materials: 999, electricity: 999 } as PlayerState; const poor = { materials: 0, electricity: 0 } as PlayerState;
const v = (kind: Kind, extra: Partial<EntityView> = {}) => ({ id: 1, kind, owner: 0, buildProgress: 1, loop: null, ...extra }) as EntityView;
test('workers offer the five buildings', () => {
  expect(actionsFor([v('worker'), v('soldier')], rich, false).map(a => a.label)).toEqual(['Generator', 'Barricade', 'Turret', 'Factory', 'Workshop']);
});
test('an inspected enemy worker offers nothing', () => {
  expect(actionsFor(ownSelection([v('worker', { owner: 1 })], 0), rich, false)).toEqual([]);
});
test('the mainframe offers a worker and a pipewelder locked by the fog', () => {
  expect(actionsFor([v('mainframe')], rich, false, false).map(a => [a.key, a.label, a.enabled])).toEqual([['1', 'Worker', true], ['2', 'Pipewelder', true]]);
  expect(actionsFor([v('mainframe')], rich, false, true)[1]).toMatchObject({ enabled: false, reason: DENIED_TEXT.storm });
  expect(actionsFor([v('mainframe', { queueLength: 2 })], rich, false)[0]!.label).toBe('Worker (2)');
  expect(actionsFor([v('mainframe', { queueLength: 2, queueKind: 'pipewelder', queueProgress: 0.4 })], rich, false).map(a => a.progress)).toEqual([undefined, 0.4]);
});
test('a pipewelder offers the pipeline, a worker in the selection wins', () => {
  expect(actionsFor([v('pipewelder')], rich, false).map(a => [a.key, a.label, a.command, a.kind])).toEqual([['1', 'Pipeline', 'place', 'pipeline']]);
  expect(actionsFor([v('pipewelder'), v('worker')], rich, false)[0]!.label).toBe('Generator');
});
test('the factory offers two robots and the loop; the heavy needs a workshop', () => {
  const bar = actionsFor([v('factory')], rich, false);
  expect(bar.map(a => [a.key, a.label, a.enabled])).toEqual([['1', 'Warbot', true], ['2', 'Warbot Lord', false], ['3', 'Production en boucle', true]]);
  expect(actionsFor([v('factory')], rich, true)[1]!.enabled).toBe(true);
  expect(actionsFor([v('factory', { loop: 'heavy', queueLength: 2 })], rich, true)[2]).toMatchObject({ label: 'En boucle : Warbot Lord · file 2', active: true });
  expect(actionsFor([v('factory', { loop: 'heavy', queueLength: 3 })], rich, false)[2]!.label).toBe('En boucle : Warbot Lord (Workshop requis) · file 3');
  expect(actionsFor([v('factory', { buildProgress: 0.4 })], rich, true)).toEqual([]);
});
test('the workshop sells each upgrade once', () => {
  const bar = actionsFor([v('workshop')], { ...rich, research: 0 }, true);
  expect(bar.map(a => [a.label, a.cost?.electricity, a.enabled])).toEqual([['Portée des Turrets', 30, true], ['Cadence des Turrets', 40, true], ['Blindage des robots', 50, true]]);
  const owned = actionsFor([v('workshop')], { ...rich, research: 0b100 }, true)[2]!; expect([owned.enabled, owned.active]).toEqual([false, true]);
  expect(actionsFor([v('workshop')], { ...poor, research: 0 }, true).every(a => !a.enabled)).toBe(true);
  expect(actionsFor([v('workshop', { buildProgress: 0.5 })], rich, true)).toEqual([]);
});
test('selected barricades offer one demolish button, free even when broke', () => {
  expect(actionsFor([v('barricade'), v('barricade')], poor, false).map(a => [a.key, a.label, a.command, a.enabled])).toEqual([['1', 'Démanteler (2)', 'demolish', true]]);
});
test('unaffordable actions are disabled, soldiers alone have none', () => {
  expect(actionsFor([v('worker')], poor, false).every(a => !a.enabled)).toBe(true); expect(actionsFor([v('soldier')], rich, false)).toEqual([]);
});
test('the ghost check from a snapshot agrees with the server check', () => {
  const s = newGame(); const b = { x: s.players[0]!.baseX, y: s.players[0]!.baseY };
  for (let i = 0; i < 5; i++) spawnEntity(s, 'generator', 0, b.x - 20 + i * 3, b.y + 20);
  const check = (k: BuildingKind, x: number, y: number) => canPlaceView(s.map, makeSnapshot(s, []).entities, s.players[0]!, k, x, y, s.players);
  for (let dy = -45; dy <= 45; dy += 3) for (let dx = -45; dx <= 45; dx += 3) for (const k of ['generator', 'barricade', 'turret', 'factory', 'workshop'] as const) {
    expect(check(k, b.x + dx, b.y + dy)).toBe(canPlace(s, 0, k, b.x + dx, b.y + dy));
  }
  spawnEntity(s, 'generator', 0, b.x - 5, b.y + 20);
  expect(check('generator', b.x + 10, b.y + 10)).toBe('cap');
});
test('clock and phase labels', () => {
  expect(formatClock(640)).toBe('0:32'); expect(formatClock(1500)).toBe('1:15');
  expect(phaseLabel({ stormActive: true, tick: 3600 - 1500 } as Snapshot)).toBe('INITIALISATION · 1:15');
  expect(phaseLabel({ stormActive: false, tick: 9000 } as Snapshot)).toBe('UPLOAD LA CONSCIENCE DU MAINFRAME VERS LE MOTHERSHIP');
});
test('the end title names the winner and how they won', () => {
  const two = [{ id: 0, name: 'Ugo' }, { id: 1, name: 'Léa' }] as PlayerState[], one = two.slice(0, 1);
  const elim = (winner: number | null) => ({ winner, uploaded: false }), up = (winner: number) => ({ winner, uploaded: true });
  expect(endTitle(elim(0), 0, two)).toBe('Victoire'); expect(endTitle(elim(1), 0, two)).toBe('Léa l’emporte');
  expect(endTitle(elim(null), 0, two)).toBe('Destruction mutuelle'); expect(endTitle(elim(null), 0, one)).toBe('Mainframe hors ligne');
  expect(endTitle(up(0), 0, two)).toBe('Vous avez quitté la Terre'); expect(endTitle(up(1), 0, two)).toBe('Léa a quitté la Terre');
});
test('a rival warbot near the mainframe raises the alert, an own one does not', () => {
  const s = newGame({ players: players(2) }); const p = s.players[0]!; const mf = s.entities.get(p.mainframeId)!;
  const bot = spawnEntity(s, 'soldier', 0, mf.x + 1.5 + 13, mf.y + 1.5);
  expect(mainframeInDanger(makeSnapshot(s, []), p)).toBe(false);
  bot.owner = 1; expect(mainframeInDanger(makeSnapshot(s, []), p)).toBe(true);
  bot.x += 2; expect(mainframeInDanger(makeSnapshot(s, []), p)).toBe(false);
});
test.each([
  [true, 0, false, 'Verrouillé par le Smog'], [false, 0, false, 'Aucun segment posé'], [false, 5, true, 'Ligne rompue'], [false, 5, false, 'Ligne opérationnelle'],
] as const)('the relay reads its status (storm %s, %i segments, cut %s)', (storm, total, cut, status) => {
  const p = { pipeTotal: total, pipeLinked: 3, pipeGap: 40, pipeCut: cut } as PlayerState;
  expect(relayInfo(p, storm)).toEqual([status, 'Segments connectés : 3', 'Distance au Mothership : 40']);
});
test('the race board runs from 0 with no pipe to 100 at the hull', () => {
  const s = newGame({ players: players(2) }); liftStorm(s); step(s);
  expect(raceStandings(makeSnapshot(s, []), s.map).map(r => r.percent)).toEqual([0, 0]);
  layRow(s, 1); step(s);
  expect(raceStandings(makeSnapshot(s, []), s.map)[0]).toMatchObject({ id: 1, percent: 100 });
});

test.each([
  ['a worker', [v('worker')], true],
  ['the mainframe', [v('mainframe')], false],
  ['the factory', [v('factory')], true],
  ['a pipewelder', [v('pipewelder')], false],
  ['the workshop', [v('workshop')], true],
  ['two barricades', [v('barricade'), v('barricade')], false],
] as [string, EntityView[], boolean][])('every button of %s explains what it does', (_, selection, workshop) => {
  for (const action of actionsFor(selection, { ...rich, research: 0 }, workshop)) expect(actionHelp(action)).toMatch(/\w{4,}.*\./);
});
test('the help quotes the balance numbers', () => {
  expect(actionHelp({ command: 'place', kind: 'turret' })).toContain('12 m');
  expect(actionHelp({ command: 'research', kind: 'turretRate' })).toContain('2 fois plus vite');
  expect(actionHelp({ command: 'research', kind: 'armor' })).toContain('25 % de dégâts en moins');
  expect(actionHelp({ command: 'toggleLoop', kind: 'soldier' })).toContain('La Factory relance');
});

test('a pipeline drag plans the cells it can lay: in link order, none twice, ten open at most, no more than paid for', () => {
  const s = newGame({ players: players(2) }); liftStorm(s); const me = s.players[0]!; me.materials = 1000;
  const row = rowCells(s, 0).filter((c, i, all) => c.y === all[0]!.y).slice(0, 14); const last = row.at(-1)!;
  const plan = (from: { x: number; y: number }, to: { x: number; y: number }) => pipeRow(s.map, makeSnapshot(s, []).entities, me, s.players, from, to);
  expect(row.length).toBeGreaterThanOrEqual(12);
  expect(plan(row[0]!, last).filter(c => c.ok)).toEqual(row.slice(0, 10).map(c => ({ ...c, ok: true })));
  // Dragged back toward the relay: same cells, still sent relay first.
  expect(plan(row[5]!, row[0]!).map(c => c.ok)).toEqual([true, true, true, true, true, true]); expect(plan(row[5]!, row[0]!)[0]).toMatchObject(row[0]!);
  spawnEntity(s, 'pipeline', 0, row[0]!.x, row[0]!.y);
  expect(plan(row[0]!, row[3]!)).toEqual(row.slice(1, 4).map(c => ({ ...c, ok: true })));
  me.materials = 20;
  expect(plan(row[0]!, row[5]!).filter(c => c.ok)).toHaveLength(2);
  expect(plan(row[3]!, row[5]!).every(c => !c.ok)).toBe(true);
});
