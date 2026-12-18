import { expect, test } from 'vitest';
import { BALANCE } from '../sim/balance';
import { createGame } from '../sim/state';
import { parseOverride } from './overrides';

const read = (root: any, path: string) => path.split('.').reduce((o, k) => o[k], root);

test.each([['kinds.pillard.hp', 80], ['waves.spawnSpreadTicks', 500]])('%s applies', (path, value) => {
  const clone = structuredClone(BALANCE);
  parseOverride(clone, `${path}=${value}`).apply();
  expect(read(clone, path)).toBe(value);
  expect(read(BALANCE, path)).not.toBe(value);
});

test.each(['kinds.pillard.hpp=80', 'kinds.pillard=3', 'kinds.pillard.hp=abc', 'kinds.pillard.hp', '=3'])('%s throws', assignment => {
  const clone = structuredClone(BALANCE);
  expect(() => parseOverride(clone, assignment)).toThrow();
  expect(clone).toEqual(BALANCE);
});

test('restore puts the original value back', () => {
  const clone = structuredClone(BALANCE);
  const o = parseOverride(clone, 'kinds.pillard.hp=80');
  o.apply();
  o.restore();
  expect(clone.kinds.pillard.hp).toBe(BALANCE.kinds.pillard.hp);
});

test('an overridden hp is the hp of the next spawn', () => {
  const hp = BALANCE.kinds.worker.hp;
  const o = parseOverride(BALANCE, 'kinds.worker.hp=7');
  o.apply();
  try {
    const s = createGame({ seed: 1, players: [{ name: 'P0', color: 0 }], debug: false });
    const w = [...s.entities.values()].find(e => e.kind === 'worker')!;
    expect(w.hp).toBe(7);
  } finally {
    o.restore();
  }
  expect(BALANCE.kinds.worker.hp).toBe(hp);
});
