import * as THREE from 'three';
import type { Model } from '../models/kit';

export interface PartPose { rx: number; ry: number; rz: number; dx: number; dy: number; dz: number; hidden: boolean }

export function restPose(model: Model): Record<string, PartPose> {
  return Object.fromEntries(model.parts.map((p) => [p.name, { rx: 0, ry: 0, rz: 0, dx: 0, dy: 0, dz: 0, hidden: false }]));
}

export function resetPose(pose: Record<string, PartPose>): void {
  for (const p of Object.values(pose)) {
    p.rx = p.ry = p.rz = p.dx = p.dy = p.dz = 0;
    p.hidden = false;
  }
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const local = new THREE.Matrix4();
const step = new THREE.Matrix4();

// Each part turns about its pivot, then rides on its parent; out[i] is in the model's frame.
export function partMatrices(model: Model, pose: Record<string, PartPose>, out: THREE.Matrix4[]): void {
  model.parts.forEach((part, i) => {
    const p = pose[part.name];
    const [px, py, pz] = part.pivot;
    if (p) {
      local.makeTranslation(px + p.dx, py + p.dy, pz + p.dz);
      local.multiply(step.makeRotationFromEuler(euler.set(p.rx, p.ry, p.rz, 'YXZ')));
      local.multiply(step.makeTranslation(-px, -py, -pz));
    } else {
      local.identity();
    }
    const target = out[i]!;
    if (part.parent >= 0) target.multiplyMatrices(out[part.parent]!, local);
    else target.copy(local);
  });
}
