import { expect, test } from 'vitest';
import { edgePoint } from './shipPointer';

test('the mothership arrow hides on screen, sits on the edge toward the ship, and flips when the ship is behind', () => {
  expect(edgePoint(0.5, -0.2, false, 1000, 600)).toBeNull();
  expect(edgePoint(3, 0, false, 1000, 600)).toMatchObject({ x: 936, y: 300 });
  expect(edgePoint(0, -4, false, 1000, 600)).toMatchObject({ x: 500, y: 536 });
  expect(edgePoint(3, -3, false, 1000, 600)).toMatchObject({ x: 770, y: 536 });
  // Behind the camera the projection mirrors: a ship below and behind projects above the centre.
  expect(edgePoint(0, 0.5, true, 1000, 600)).toMatchObject({ x: 500, y: 536 });
});
