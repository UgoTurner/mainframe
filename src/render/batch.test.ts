import * as THREE from 'three';
import { expect, test } from 'vitest';
import { Batch } from './batch';

test('a batch grows instead of dropping instances', () => {
  const parent = new THREE.Group(); const b = new Batch(parent, new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 4, false);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  const fill = (n: number): void => { for (let i = 0; i < n; i++) b.push(m, c); b.flush(); };
  fill(1500); fill(1500);
  expect(b.mesh.count).toBe(1500); expect(b.mesh.visible).toBe(true); expect(parent.children).toEqual([b.mesh]);
  fill(0); expect(b.mesh.visible).toBe(false);
});
