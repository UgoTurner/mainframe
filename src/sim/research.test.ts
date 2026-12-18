import { expect, test } from 'vitest';
import { applyCommand } from './commands';
import { hasResearch, removeEntity, spawnEntity } from './state';
import { step } from './step';
import { damage } from './systems/combat';
import { newGame, only } from './testkit';
import { HUMANS } from './types';
import type { Entity, GameState, ResearchKind } from './types';

const buy = (s: GameState, w: Entity, tech: ResearchKind) => applyCommand(s, 0, { type: 'research', buildingId: w.id, tech });
const withWorkshop = () => { const s = newGame(); const p = s.players[0]!; removeEntity(s, only(s, 'soldier', 0).id); return { s, p, w: spawnEntity(s, 'workshop', 0, p.baseX - 12, p.baseY + 10) }; };

test('an upgrade is bought once, at a finished workshop, for electricity', () => {
  const { s, p, w } = withWorkshop(); p.electricity = 100;
  w.buildProgress = 0.9; buy(s, w, 'turretRange'); expect(p.research).toBe(0); w.buildProgress = 1;
  buy(s, w, 'turretRange'); expect(hasResearch(p, 'turretRange')).toBe(true); expect(p.electricity).toBe(70);
  buy(s, w, 'turretRange'); expect(p.electricity).toBe(70);
  buy(s, w, 'armor'); expect(p.electricity).toBe(20);
  buy(s, w, 'turretRate'); expect(hasResearch(p, 'turretRate')).toBe(false); expect(s.events).toContainEqual({ type: 'denied', playerId: 0, reason: 'cost' });
  applyCommand(s, 0, { type: 'research', buildingId: p.mainframeId, tech: 'turretRate' }); expect(hasResearch(p, 'turretRate')).toBe(false);
  removeEntity(s, w.id); expect(hasResearch(p, 'armor')).toBe(true);
});
test('range and rate upgrades change what a turret does', () => {
  const shots = (techs: ResearchKind[], distance: number) => {
    const { s, p, w } = withWorkshop(); p.electricity = 999; for (const t of techs) buy(s, w, t);
    const t = spawnEntity(s, 'turret', 0, 70, 70); const h = spawnEntity(s, 'pillard', HUMANS, 71 + distance, 71); h.hp = h.maxHp = 1e6; h.order = null;
    let n = 0; for (let i = 0; i < 100; i++) { step(s); n += s.events.filter(e => e.type === 'shot' && e.fromId === t.id).length; } return n;
  };
  expect(shots([], 14)).toBe(0); expect(shots(['turretRange'], 14)).toBeGreaterThan(0);
  const slow = shots([], 5); expect(slow).toBeGreaterThan(0); expect(shots(['turretRate'], 5)).toBe(2 * slow);
});
test('armour reduces the damage robots take, not buildings', () => {
  const { s, p, w } = withWorkshop(); p.electricity = 999; const r = spawnEntity(s, 'heavy', 0, 70.5, 70.5), t = spawnEntity(s, 'turret', 0, 74, 74);
  damage(s, r, 20); expect(r.hp).toBe(r.maxHp - 20); buy(s, w, 'armor'); damage(s, r, 20); expect(r.hp).toBe(r.maxHp - 35); damage(s, t, 20); expect(t.hp).toBe(180);
});
