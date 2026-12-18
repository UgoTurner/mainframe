import { expect, test } from 'vitest';
import type { EntityView } from '../net/protocol';
import type { Kind } from '../sim/types';
import { inspectable, lineCells, rightRelease } from './input';

const view = (kind: Kind, owner: number) => ({ id: 1, kind, owner }) as EntityView;

test.each([
  ['an enemy robot', view('soldier', 1), true],
  ['a raider', view('pillard', -1), true],
  ['my own robot', view('worker', 0), false],
  ['an enemy building', view('turret', 1), false],
  ['a deposit', view('deposit', -1), false],
])('inspecting %s by a single click', (_, e, expected) => {
  expect(inspectable(e, 0)).toBe(expected);
});

test.each([
  ['no move', { x: 100, y: 100 }, { x: 100, y: 100 }, 'click'],
  ['a 4 px wobble', { x: 100, y: 100 }, { x: 104, y: 97 }, 'click'],
  ['a 5 px move', { x: 100, y: 100 }, { x: 105, y: 100 }, 'drag'],
  ['a long vertical move', { x: 100, y: 100 }, { x: 100, y: 300 }, 'drag'],
] as const)('releasing the right button after %s is a %s', (_, start, end, expected) => {
  expect(rightRelease(start, end)).toBe(expected);
});

test('a pipeline drag lays a straight run, an L-shaped run, and stops at 64 cells', () => {
  expect(lineCells({ x: 2, y: 5 }, { x: 5, y: 5 })).toEqual([{ x: 2, y: 5 }, { x: 3, y: 5 }, { x: 4, y: 5 }, { x: 5, y: 5 }]);
  expect(lineCells({ x: 2, y: 5 }, { x: 4, y: 3 })).toEqual([{ x: 2, y: 5 }, { x: 3, y: 5 }, { x: 4, y: 5 }, { x: 4, y: 4 }, { x: 4, y: 3 }]);
  const long = lineCells({ x: 0, y: 0 }, { x: 99, y: 0 }); expect(long).toHaveLength(64); expect(long[63]).toEqual({ x: 63, y: 0 });
  expect(lineCells({ x: 7, y: 7 }, { x: 7, y: 7 })).toEqual([{ x: 7, y: 7 }]);
});
