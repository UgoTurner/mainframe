import { expect, test } from 'vitest';
import type { EntityView } from '../net/protocol';
import { BALANCE } from '../sim/balance';
import type { Kind } from '../sim/types';
import { colonyPower, previewTarget, UNIT_COPY } from './unitCopy';

test('every mobile kind, and only those, has a name and a tagline', () => {
  const mobile = (Object.keys(BALANCE.kinds) as Kind[]).filter((k) => BALANCE.kinds[k].speed > 0);
  expect(Object.keys(UNIT_COPY).sort()).toEqual(mobile.sort());
  for (const { name, tagline } of Object.values(UNIT_COPY)) {
    expect(name).not.toBe('');
    expect(tagline).not.toBe('');
  }
});

const unit = (id: number, kind: Kind, owner = 0) => ({ id, kind, owner }) as EntityView;
const worker = unit(1, 'worker');
const raider = unit(3, 'pillard', 255);
const deposit = unit(5, 'deposit', 254);
const mainframe = unit(6, 'mainframe');

test.each([
  // The selection is built from the live entities, so a selected unit that died or went out of sight arrives as an empty list.
  ['nothing', [], null],
  ['one worker', [worker], worker],
  ['two workers', [worker, unit(2, 'worker')], null],
  ['a building', [unit(4, 'factory')], null],
  ['an enemy raider', [raider], raider],
  ['a deposit', [deposit], deposit],
  ['the mainframe', [mainframe], mainframe],
] as [string, EntityView[], EntityView | null][])('the preview of %s', (_, selection, expected) => {
  expect(previewTarget(selection)).toBe(expected);
});

const generator = (owner: number, buildProgress: number) => ({ ...unit(9, 'generator', owner), buildProgress }) as EntityView;
test.each([
  ['the mainframe alone', [], 'Énergie +2 / s'],
  ['two finished generators', [generator(0, 1), generator(0, 1)], 'Énergie +4 / s'],
  ['one generator under construction and one of another player', [generator(0, 0.5), generator(1, 1)], 'Énergie +2 / s'],
] as [string, EntityView[], string][])('the colony power with %s', (_, entities, expected) => {
  expect(colonyPower(entities, 0)).toBe(expected);
});
