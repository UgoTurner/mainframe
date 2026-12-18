import * as THREE from 'three';
import { expect, test } from 'vitest';
import { box, Kit } from '../models/kit';
import { partMatrices, resetPose, restPose } from './pose';

const model = () => new Kit()
  .add(box(1, 1, 1), 0x808080)
  .part('turret', [1, 0, 0]).add(box(0.2, 0.2, 0.2), 0x808080, [2, 0, 0])
  .part('barrel', [2, 0, 0], 'turret').add(box(0.1, 0.1, 0.1), 0x808080, [3, 0, 0])
  .build();
const at = (m: THREE.Matrix4, p: [number, number, number]) => new THREE.Vector3(...p).applyMatrix4(m);
const matrices = (n: number) => Array.from({ length: n }, () => new THREE.Matrix4());

test('the rest pose leaves every part where it was built', () => {
  const m = model(), out = matrices(3);
  partMatrices(m, restPose(m), out);
  for (const matrix of out) expect(matrix.equals(new THREE.Matrix4())).toBe(true);
});

test('a part turns around its own pivot', () => {
  const m = model(), out = matrices(3), pose = restPose(m);
  pose.turret!.ry = Math.PI / 2;
  partMatrices(m, pose, out);
  const pivot = at(out[1]!, [1, 0, 0]), tip = at(out[1]!, [2, 0, 0]);
  expect(pivot.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-9);
  expect(tip.distanceTo(new THREE.Vector3(1, 0, -1))).toBeLessThan(1e-9);
});

test('a child part follows its parent', () => {
  const m = model(), out = matrices(3), pose = restPose(m);
  pose.turret!.ry = Math.PI / 2;
  pose.barrel!.dx = -0.5;
  partMatrices(m, pose, out);
  expect(at(out[2]!, [3, 0, 0]).distanceTo(new THREE.Vector3(1, 0, -1.5))).toBeLessThan(1e-9);
});

test('a pose for a part the model does not have is ignored', () => {
  const m = new Kit().add(box(1, 1, 1), 0x808080).build(), out = matrices(1), pose = restPose(m);
  pose.turret = { rx: 0, ry: 1, rz: 0, dx: 0, dy: 0, dz: 0, hidden: false };
  partMatrices(m, pose, out);
  expect(out[0]!.equals(new THREE.Matrix4())).toBe(true);
});

test('resetting a pose brings every part back to rest', () => {
  const m = model(), pose = restPose(m);
  pose.turret!.ry = 2;
  pose.barrel!.hidden = true;
  resetPose(pose);
  expect(pose).toEqual(restPose(m));
});
