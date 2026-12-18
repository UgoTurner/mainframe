// Optional model overrides. Convention for whoever makes a model:
// - a file `public/models/<kind>.glb`, listed in `public/models/manifest.json` (an array of kind names, `[]` in the repository);
// - metres, origin on the ground, front toward +X;
// - every mesh whose material is named `accent` is drawn in the owner's colour, every other mesh keeps its material's base colour.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BALANCE } from '../../sim/balance';
import type { Kind } from '../../sim/types';
import { ringRadius, type Model } from './kit';

export function modelFromObject(root: THREE.Object3D): Model {
  root.updateMatrixWorld(true);
  const body: THREE.BufferGeometry[] = [];
  const accent: THREE.BufferGeometry[] = [];
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
    const flat = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    flat.applyMatrix4(mesh.matrixWorld);
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    if (material?.name === 'accent') {
      accent.push(flat);
      return;
    }
    const color = material?.color ?? new THREE.Color(0xffffff);
    const n = flat.getAttribute('position').count;
    const colors = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    body.push(flat);
  });
  if (!body.length) throw new Error('a model needs at least one body mesh');
  const merged = mergeGeometries(body);
  merged.computeBoundingBox();
  const mergedAccent = accent.length ? mergeGeometries(accent) : null;
  return {
    body: merged, accent: mergedAccent, team: null, height: merged.boundingBox!.max.y, radius: ringRadius(merged, mergedAccent),
    parts: [{ name: 'hull', parent: -1, pivot: [0, 0, 0], body: merged, accent: mergedAccent, team: null }],
  };
}

export async function loadOverrides(baseUrl: string): Promise<Partial<Record<Kind, Model>>> {
  const result: Partial<Record<Kind, Model>> = {};
  let names: unknown;
  try {
    const response = await fetch(`${baseUrl}models/manifest.json`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    names = await response.json();
    if (!Array.isArray(names)) throw new Error('the manifest is not an array');
  } catch (e) {
    console.warn('model manifest unavailable, keeping code-built models', e);
    return result;
  }
  const loader = new GLTFLoader();
  for (const name of names as unknown[]) {
    try {
      if (typeof name !== 'string' || !(name in BALANCE.kinds)) throw new Error('unknown kind');
      const gltf = await loader.loadAsync(`${baseUrl}models/${name}.glb`);
      result[name as Kind] = modelFromObject(gltf.scene);
    } catch (e) {
      console.warn(`model override "${String(name)}" ignored`, e);
    }
  }
  return result;
}
