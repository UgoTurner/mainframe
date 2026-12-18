import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { PartPose } from '../anim/pose';
import type { AnimState } from '../anim/state';

// Clearance between a model's widest point and its selection ring.
const RING_MARGIN = 0.2;

export const ALONG_X = [0, 0, Math.PI / 2] as const;
export const ALONG_Z = [Math.PI / 2, 0, 0] as const;

export const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
export const cyl = (top: number, bottom: number, h: number, segments: number): THREE.BufferGeometry => new THREE.CylinderGeometry(top, bottom, h, segments);
export const ball = (r: number, detail = 1): THREE.BufferGeometry => new THREE.SphereGeometry(r, 6 + 2 * detail, 4 + 2 * detail);

export type Vec3 = readonly [number, number, number];
// A rigid piece of a model, drawn with its own pose; geometry and pivot are in the model's rest frame.
// accent is unlit light in the owner's colour; team is lit, matte paint in the owner's colour.
export interface Part { name: string; parent: number; pivot: Vec3; body: THREE.BufferGeometry | null; accent: THREE.BufferGeometry | null; team: THREE.BufferGeometry | null }
export type Poser = (s: AnimState, pose: Record<string, PartPose>) => void;
// body, accent and team are every part merged at rest: ghost, construction and ring use them.
export interface Model { body: THREE.BufferGeometry; accent: THREE.BufferGeometry | null; team: THREE.BufferGeometry | null; height: number; radius: number; parts: Part[]; pose?: Poser }
export type Paint = number | 'accent' | 'team';

interface Piece { geometry: THREE.BufferGeometry; paint: Paint }
interface Group { name: string; parent: number; pivot: Vec3; pieces: Piece[] }

export class Kit {
  private readonly groups: Group[] = [{ name: 'hull', parent: -1, pivot: [0, 0, 0], pieces: [] }];
  private current = 0;

  // The following add() calls go into this part.
  part(name: string, pivot: Vec3, parent = 'hull'): this {
    const parentIndex = this.groups.findIndex((g) => g.name === parent);
    if (parentIndex < 0) throw new Error(`unknown parent part "${parent}"`);
    if (this.groups.some((g) => g.name === name)) throw new Error(`duplicate part "${name}"`);
    this.groups.push({ name, parent: parentIndex, pivot, pieces: [] });
    this.current = this.groups.length - 1;
    return this;
  }

  use(name: string): this {
    const index = this.groups.findIndex((g) => g.name === name);
    if (index < 0) throw new Error(`unknown part "${name}"`);
    this.current = index;
    return this;
  }

  add(geometry: THREE.BufferGeometry, paint: Paint, at?: Vec3, rotation?: Vec3): this {
    if (rotation) geometry.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    if (at) geometry.translate(...at);
    this.groups[this.current]!.pieces.push({ geometry, paint });
    return this;
  }

  build(pose?: Poser): Model {
    const parts: Part[] = this.groups.map((g) => {
      const { body, accent, team } = bake(g.pieces);
      return { name: g.name, parent: g.parent, pivot: g.pivot, body: body.length ? merge(body) : null, accent: accent.length ? merge(accent) : null, team: team.length ? merge(team) : null };
    });
    const bodies = parts.flatMap((p) => (p.body ? [p.body] : []));
    const accents = parts.flatMap((p) => (p.accent ? [p.accent] : []));
    const teams = parts.flatMap((p) => (p.team ? [p.team] : []));
    if (!bodies.length) throw new Error('a model needs at least one body part');
    const single = parts.length === 1;
    const model: Model = {
      body: single ? bodies[0]! : merge(bodies.map((g) => g.clone())),
      accent: single ? accents[0] ?? null : accents.length ? merge(accents.map((g) => g.clone())) : null,
      team: single ? teams[0] ?? null : teams.length ? merge(teams.map((g) => g.clone())) : null,
      height: 0, radius: 0, parts, pose,
    };
    model.body.computeBoundingBox();
    model.height = model.body.boundingBox!.max.y;
    model.radius = ringRadius(model.body, model.accent);
    return model;
  }
}

function bake(pieces: Piece[]): { body: THREE.BufferGeometry[]; accent: THREE.BufferGeometry[]; team: THREE.BufferGeometry[] } {
  const body: THREE.BufferGeometry[] = [];
  const accent: THREE.BufferGeometry[] = [];
  const team: THREE.BufferGeometry[] = [];
  const color = new THREE.Color();
  for (const { geometry, paint } of pieces) {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    for (const name of Object.keys(flat.attributes)) if (name !== 'position' && name !== 'normal') flat.deleteAttribute(name);
    if (!flat.getAttribute('normal')) flat.computeVertexNormals();
    if (paint === 'accent') {
      accent.push(flat);
    } else if (paint === 'team') {
      team.push(flat);
    } else {
      color.set(paint);
      const n = flat.getAttribute('position').count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) colors.set([color.r, color.g, color.b], i * 3);
      flat.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      body.push(flat);
    }
    geometry.dispose();
  }
  return { body, accent, team };
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return merged;
}

// Widest reach from the origin over body and accent, so the selection ring clears every part.
export function ringRadius(body: THREE.BufferGeometry, accent: THREE.BufferGeometry | null): number {
  return Math.max(reach(body), accent ? reach(accent) : 0) + RING_MARGIN;
}

function reach(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute('position');
  let max = 0;
  for (let i = 0; i < position.count; i++) max = Math.max(max, Math.hypot(position.getX(i), position.getZ(i)));
  return max;
}

const DETAIL = 0.6;
const RIVET = 0.022;
const BEVEL = 0.03;
const TUBE_SIDES = 6;

export const darker = (paint: number, k = DETAIL): number => new THREE.Color(paint).multiplyScalar(k).getHex();

// A plate with a darker rim: an inset slab sits proud of a dark base, so the edges read from above.
export function plate(kit: Kit, w: number, h: number, d: number, paint: number, at: Vec3, rotation?: Vec3): Kit {
  const inset = box(Math.max(0.01, w - BEVEL), h, Math.max(0.01, d - BEVEL)).translate(0, BEVEL / 3, 0);
  return kit.add(box(w, h, d), darker(paint), at, rotation).add(inset, paint, at, rotation);
}

export function rivetRow(kit: Kit, from: Vec3, to: Vec3, count: number, paint: number): Kit {
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    kit.add(box(RIVET, RIVET, RIVET), paint, [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, from[2] + (to[2] - from[2]) * t]);
  }
  return kit;
}

// A round bar from a to b.
export function strut(kit: Kit, a: Vec3, b: Vec3, radius: number, paint: Paint, sides = TUBE_SIDES): Kit {
  const from = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(from);
  const g = cyl(radius, radius, dir.length(), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return kit.add(g, paint, [from.x + dir.x / 2, from.y + dir.y / 2, from.z + dir.z / 2]);
}

// A hydraulic ram: a thick sleeve from a, a polished rod on to b.
export function piston(kit: Kit, a: Vec3, b: Vec3, radius: number, sleeve: number, rod: number): Kit {
  const mid: Vec3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  return strut(strut(kit, a, mid, radius, sleeve), mid, b, radius * 0.55, rod);
}
