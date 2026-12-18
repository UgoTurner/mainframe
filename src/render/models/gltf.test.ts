import * as THREE from 'three';
import { expect, test } from 'vitest';
import { modelFromObject } from './gltf';

test('a loaded object becomes a body with baked colours and an accent', () => {
  const root = new THREE.Group();
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x804020 }));
  hull.position.y = 0.5;
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshStandardMaterial({ name: 'accent' }));
  eye.position.set(0.5, 0.8, 0);
  root.add(hull, eye);
  const m = modelFromObject(root);
  expect(m.height).toBeCloseTo(1, 5);
  // Kit's rule: the hull corner (√½ from the origin) plus the ring margin.
  expect(m.radius).toBeCloseTo(Math.SQRT1_2 + 0.2, 5);
  expect(m.accent).not.toBeNull();
  const c = m.body.getAttribute('color');
  expect(c.count).toBe(m.body.getAttribute('position').count);
  expect(c.getX(0)).toBeCloseTo(new THREE.Color(0x804020).r, 5);
  m.accent!.computeBoundingBox();
  expect(m.accent!.boundingBox!.max.x).toBeCloseTo(0.6, 5);
  expect(m.parts.map((p) => p.name)).toEqual(['hull']);
  expect(m.pose).toBeUndefined();
});

test('an object without any mesh is refused', () => {
  expect(() => modelFromObject(new THREE.Group())).toThrow();
});
