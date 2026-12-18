import * as THREE from 'three';
import { recoil } from '../anim/gait';
import { gear } from './base';
import { ALONG_X, ALONG_Z, box, cyl, Kit, piston, plate, rivetRow, strut, type Model, type Paint, type Poser } from './kit';
import { BRASS, COPPER, GUNMETAL, HAZARD, IRON, RUST, SHELL, SOOT, STEEL } from './palette';

const FACING_X = [0, Math.PI / 2, 0] as const;
const SQUARE = [0, Math.PI / 4, 0] as const;
const ARCH_SEGMENTS = 3;
const ROUND = 12;

// A square frustum whose sides are axis-aligned once turned by SQUARE.
const frustum = (topHalf: number, bottomHalf: number, h: number): THREE.BufferGeometry => cyl(topHalf * Math.SQRT2, bottomHalf * Math.SQRT2, h, 4);

// Gothic pointed arch standing on the x axis, facing +Z.
function arch(width: number, height: number, rise: number): THREE.Shape {
  const w = width / 2;
  return new THREE.Shape()
    .moveTo(-w, 0).lineTo(w, 0).lineTo(w, height)
    .quadraticCurveTo(w, height + rise * 0.6, 0, height + rise)
    .quadraticCurveTo(-w, height + rise * 0.6, -w, height)
    .closePath();
}
const flat = (shape: THREE.Shape): THREE.BufferGeometry => new THREE.ShapeGeometry(shape, ARCH_SEGMENTS);
const slab = (shape: THREE.Shape, depth: number): THREE.BufferGeometry =>
  new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: ARCH_SEGMENTS });

// Yellow-and-black warning bands along the four edges of a square plinth.
function hazardEdges(kit: Kit, half: number, y: number, h: number): void {
  for (const [x, z, w, d] of [[0, half, 2 * half, 0.06], [0, -half, 2 * half, 0.06], [half, 0, 0.06, 2 * half], [-half, 0, 0.06, 2 * half]] as const) {
    kit.add(box(w + 0.01, h, d + 0.01), HAZARD, [x, y, z]);
  }
}

function rivets(kit: Kit, count: number, radius: number, y: number, paint: Paint): void {
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    kit.add(box(0.06, 0.06, 0.06), paint, [Math.cos(a) * radius, y, Math.sin(a) * radius], [0, -a, 0]);
  }
}

const COIL_RATE = 1.5;
const generatorPose: Poser = (s, p) => {
  p.coil!.ry = COIL_RATE * s.time;
};

export function generator(): Model {
  const kit = new Kit()
    .add(box(1.9, 0.25, 1.9), IRON, [0, 0.125, 0])
    .add(box(1.6, 0.1, 1.6), GUNMETAL, [0, 0.3, 0])
    .add(cyl(0.62, 0.62, 0.8, ROUND), STEEL, [0, 0.75, 0])
    .add(cyl(0.66, 0.66, 0.06, ROUND), IRON, [0, 0.42, 0])
    .add(cyl(0.66, 0.66, 0.06, ROUND), IRON, [0, 1.02, 0]);
  rivets(kit, 12, 0.63, 0.72, IRON);
  for (const z of [-0.95, 0.95]) rivetRow(kit, [-0.85, 0.26, z], [0.85, 0.26, z], 9, GUNMETAL);
  piston(kit, [0.3, 0.32, 0.62], [0.55, 0.98, 0.3], 0.03, IRON, STEEL);
  for (const [x, z] of [[0.68, 0.68], [-0.68, 0.68], [0.68, -0.68]] as const) {
    kit
      .add(cyl(0.1, 0.1, 0.75, 6), IRON, [x, 0.72, z])
      .add(cyl(0.12, 0.12, 0.04, 6), IRON, [x, 1.1, z]);
    for (const y of [0.5, 0.62, 0.74, 0.86]) kit.add(cyl(0.17, 0.17, 0.07, 8), COPPER, [x, y, z]);
  }
  hazardEdges(kit, 0.93, 0.2, 0.06);
  return kit
    .add(cyl(0.12, 0.13, 1.3, 8), SOOT, [-0.68, 0.9, -0.68])
    .add(cyl(0.16, 0.16, 0.06, 8), IRON, [-0.68, 1.57, -0.68])
    .add(box(0.3, 0.3, 0.2), SHELL, [0.5, 0.45, 0.8])
    .add(box(0.08, 0.06, 0.02), 'accent', [0.44, 0.52, 0.91])
    .add(box(0.08, 0.06, 0.02), 'accent', [0.56, 0.52, 0.91])
    .add(box(0.5, 0.12, 0.12), IRON, [0.0, 0.42, 0.75])
    // The rotor on top spins; its vanes show the turn.
    .part('coil', [0, 0, 0])
    .add(new THREE.TorusGeometry(0.66, 0.045, 4, 16), 'accent', [0, 1.13, 0], [Math.PI / 2, 0, 0])
    .add(cyl(0.3, 0.6, 0.2, ROUND), STEEL, [0, 1.25, 0])
    .add(cyl(0.12, 0.12, 0.12, 8), BRASS, [0, 1.41, 0])
    .add(box(1.1, 0.06, 0.08), GUNMETAL, [0, 1.33, 0])
    .add(box(0.08, 0.06, 1.1), GUNMETAL, [0, 1.33, 0])
    .build(generatorPose);
}

export function barricade(): Model {
  const kit = new Kit()
    .add(box(1, 0.3, 1), IRON, [0, 0.15, 0])
    .add(box(1, 0.56, 0.3), RUST, [0, 0.58, -0.2], [-0.05, 0, 0])
    .add(box(1, 0.5, 0.3), STEEL, [0, 0.55, 0.2], [0.05, 0, 0])
    .add(box(0.3, 0.56, 1), GUNMETAL, [0, 0.58, 0])
    .add(box(1, 0.04, 0.04), SOOT, [0, 0.31, 0.5])
    .add(box(0.04, 0.5, 0.04), SOOT, [-0.16, 0.55, 0.37])
    .add(box(0.04, 0.5, 0.04), SOOT, [0.16, 0.55, 0.37])
    .add(box(0.08, 0.03, 0.4), 'accent', [0, 0.875, 0.25]);
  for (const x of [-0.35, 0, 0.35]) kit.add(cyl(0, 0.09, 0.16, 4), STEEL, [x, 0.92, -0.21]);
  for (const x of [-0.38, 0.38]) kit.add(cyl(0, 0.08, 0.14, 4), STEEL, [x, 0.86, 0.21]);
  rivetRow(kit, [-0.45, 0.75, -0.36], [0.45, 0.75, -0.36], 6, IRON);
  rivetRow(kit, [-0.45, 0.4, 0.36], [0.45, 0.4, 0.36], 6, IRON);
  plate(kit, 0.3, 0.2, 0.03, STEEL, [0.3, 0.45, 0.37]);
  return kit.build();
}

const TURRET_RECOIL = { distance: 0.15, recoverS: 0.35 };
const turretPose: Poser = (s, p) => {
  p.turret!.ry = s.aim;
  p.barrel!.dx = -TURRET_RECOIL.distance * recoil(s.sinceShot, TURRET_RECOIL.recoverS);
};

export function turret(): Model {
  const kit = new Kit()
    .add(cyl(0.82, 0.92, 0.55, ROUND), IRON, [0, 0.275, 0])
    .add(cyl(0.68, 0.74, 0.4, ROUND), GUNMETAL, [0, 0.75, 0]);
  rivets(kit, 14, 0.85, 0.45, STEEL);
  kit.add(cyl(0.935, 0.935, 0.07, ROUND), HAZARD, [0, 0.08, 0]);
  for (const a of [0.8, 2.4, 4.0, 5.6]) piston(kit, [0.86 * Math.cos(a), 0.12, 0.86 * Math.sin(a)], [0.7 * Math.cos(a), 0.62, 0.7 * Math.sin(a)], 0.035, IRON, STEEL);
  // The head turns on the ring; the guns recoil inside it.
  kit
    .part('turret', [0, 0.95, 0])
    .add(box(0.9, 0.5, 0.8), STEEL, [0.05, 1.2, 0])
    .add(box(0.3, 0.42, 0.82), GUNMETAL, [0.42, 1.18, 0], [0, 0, 0.45])
    .add(box(0.7, 0.08, 0.9), IRON, [-0.05, 1.48, 0])
    .add(cyl(0.18, 0.2, 0.18, 8), IRON, [-0.15, 1.61, 0])
    .add(cyl(0.02, 0.02, 0.5, 4), STEEL, [-0.2, 1.95, 0.12])
    .add(cyl(0.16, 0.16, 0.08, 10), IRON, [0.42, 1.5, 0], ALONG_X)
    .add(new THREE.SphereGeometry(0.13, 8, 6), 'accent', [0.47, 1.5, 0]);
  for (const z of [-0.405, 0.405]) rivetRow(kit, [-0.3, 1.38, z], [0.4, 1.38, z], 6, IRON);
  kit
    .add(box(0.5, 0.06, 0.6), SHELL, [-0.15, 1.55, 0])
    .add(box(0.04, 0.04, 0.5), 'accent', [0.12, 1.59, 0])
    .add(box(0.28, 0.22, 0.32), GUNMETAL, [-0.45, 1.1, 0.42])
    .add(box(0.3, 0.04, 0.34), IRON, [-0.45, 1.23, 0.42])
    .add(box(0.04, 0.06, 0.06), 'accent', [-0.2, 1.95 + 0.27, 0.12]);
  kit.part('barrel', [0.45, 1.12, 0], 'turret');
  for (const z of [-0.2, 0.2]) {
    kit
      .add(cyl(0.07, 0.07, 0.55, 8), GUNMETAL, [0.72, 1.12, z], ALONG_X)
      .add(box(0.12, 0.14, 0.14), IRON, [0.97, 1.12, z]);
  }
  return kit.build(turretPose);
}

const GEAR_AT = [0.85, 0.95, 1.31] as const;
const GEAR_RATE = { idle: 0.3, working: 2 };
const factoryPose: Poser = (s, p) => {
  p.gear!.rz = -(GEAR_RATE.idle * s.time + (GEAR_RATE.working - GEAR_RATE.idle) * s.worked);
};

export function factory(): Model {
  const kit = new Kit()
    .add(box(2.9, 0.15, 2.9), IRON, [0, 0.075, 0])
    .add(box(2.4, 1.5, 2.5), GUNMETAL, [0, 0.9, 0])
    .add(box(2.5, 0.1, 2.6), IRON, [0, 1.6, 0])
    .add(slab(arch(1.1, 0.8, 0.5), 0.1), IRON, [1.2, 0.15, 0], FACING_X)
    .add(flat(arch(0.85, 0.7, 0.4)), SOOT, [1.31, 0.15, 0], FACING_X)
    .add(cyl(0.2, 0.22, 2.35, 8), SOOT, [-0.85, 1.325, -0.85])
    .add(cyl(0.26, 0.26, 0.1, 8), IRON, [-0.85, 2.55, -0.85]);
  const tooth = new THREE.Shape().moveTo(0, 0).lineTo(0.83, 0).lineTo(0, 0.5).closePath();
  for (const z of [1.25, 0.42, -0.41]) {
    kit
      .add(slab(tooth, 2.4), STEEL, [-1.2, 1.65, z], FACING_X)
      .add(box(0.1, 0.06, 0.02), 'accent', [0.8, 1.75, z + 0.01])
      .add(box(0.1, 0.06, 0.02), 'accent', [-0.8, 1.75, z + 0.01]);
  }
  for (const x of [-0.9, -0.3, 0.3]) kit.add(box(0.32, 0.18, 0.02), 'accent', [x, 1.15, 1.26]);
  // Panel seams on the face the camera sees, a pipe run and roof vents.
  for (const x of [-0.6, 0, 0.6]) kit.add(box(0.03, 1.3, 0.02), SOOT, [x, 0.85, 1.255]);
  kit
    .add(box(2.4, 0.06, 0.03), SOOT, [0, 0.6, 1.26])
    .add(cyl(0.06, 0.06, 2.2, 6), COPPER, [0, 0.35, 1.32], ALONG_X)
    .add(cyl(0.06, 0.06, 1.0, 6), COPPER, [-1.1, 0.85, 1.32])
    .add(box(0.04, 0.06, 0.03), 'accent', [1.2, 1.32, 0.66]);
  hazardEdges(kit, 1.42, 0.16, 0.04);
  for (const x of [0.4, 0.9]) kit.add(box(0.26, 0.2, 0.26), SHELL, [x, 1.75, -1.0]).add(box(0.2, 0.03, 0.2), SOOT, [x, 1.86, -1.0]);
  for (const x of [-1.2, -0.6, 0.6, 1.2]) {
    for (const z of [-1.35, 1.35]) {
      kit
        .add(box(0.16, 1.1, 0.2), RUST, [x, 0.7, z])
        .add(box(0.16, 0.3, 0.12), RUST, [x, 1.38, z - Math.sign(z) * 0.04], [Math.sign(z) * 0.35, 0, 0]);
    }
  }
  rivetRow(kit, [-1.15, 1.52, 1.265], [1.15, 1.52, 1.265], 12, IRON);
  piston(kit, [0.55, 0.2, 1.32], [0.75, 0.7, 1.32], 0.03, IRON, STEEL);
  // A flywheel on the camera-side wall, faster while the factory produces.
  kit.part('gear', [GEAR_AT[0], GEAR_AT[1], GEAR_AT[2]]).add(gear(0.28), BRASS, GEAR_AT, [Math.PI / 2, 0, 0]);
  return kit.build(factoryPose);
}

const ARM_AT = [0.75, 2.15, 0.75] as const;
// Research completes at once in the sim, so the workshop never has a queue: the crane swings on time alone.
const ARM_SWING = { angle: 0.7, rate: 0.5 };
const workshopPose: Poser = (s, p) => {
  p.arm!.ry = ARM_SWING.angle * Math.sin(ARM_SWING.rate * s.time + s.phase) - ARM_SWING.angle * Math.sin(s.phase);
};

export function workshop(): Model {
  const kit = new Kit()
    .add(box(2.9, 0.15, 2.9), IRON, [0, 0.075, 0])
    .add(box(2.3, 1.3, 2.3), RUST, [0, 0.8, 0])
    .add(box(2.45, 0.12, 2.45), IRON, [0, 1.51, 0])
    .add(frustum(0.25, 1.1, 0.5), GUNMETAL, [0, 1.82, 0], SQUARE)
    .add(cyl(0.2, 0.24, 0.9, 8), SOOT, [-0.55, 1.75, -0.55])
    .add(cyl(0.15, 0.15, 0.02, 8), 'accent', [-0.55, 2.21, -0.55])
    .add(slab(arch(0.72, 0.42, 0.36), 0.06), IRON, [0.5, 0.17, 1.15])
    .add(flat(arch(0.54, 0.35, 0.3)), SOOT, [0.5, 0.2, 1.215])
    .add(box(0.4, 0.04, 0.02), 'accent', [0.5, 0.3, 1.22])
    .add(cyl(0.45, 0.45, 0.08, 16), BRASS, [-0.4, 0.88, 1.2], ALONG_Z)
    .add(cyl(0.13, 0.13, 0.12, 8), IRON, [-0.4, 0.88, 1.22], ALONG_Z);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    kit.add(box(0.16, 0.14, 0.08), BRASS, [-0.4 + Math.cos(a) * 0.5, 0.88 + Math.sin(a) * 0.5, 1.2], [0, 0, a]);
  }
  for (const x of [-1.15, 1.15]) {
    for (const z of [-1.15, 1.15]) kit.add(frustum(0.13, 0.2, 1.3), IRON, [x, 0.8, z], SQUARE);
  }
  hazardEdges(kit, 1.42, 0.16, 0.04);
  for (const x of [-0.5, 0.2, 0.9]) kit.add(box(0.03, 1.1, 0.02), SOOT, [x, 0.8, 1.155]);
  rivetRow(kit, [-1.1, 1.4, 1.155], [1.1, 1.4, 1.155], 11, IRON);
  kit
    .add(box(0.4, 0.3, 0.4), BRASS, [1.1, 0.3, 1.1 - 0.02])
    .add(box(0.3, 0.24, 0.3), RUST, [1.15, 0.57, 1.05], [0, 0.4, 0])
    .add(box(0.36, 0.26, 0.3), SHELL, [-1.05, 0.28, 1.1 - 0.02])
    .add(cyl(0.015, 0.015, 0.7, 4), STEEL, [0.6, 2.1, -0.6])
    .add(box(0.06, 0.06, 0.06), 'accent', [0.6, 2.47, -0.6])
    .add(cyl(0.08, 0.1, 0.6, 6), IRON, [ARM_AT[0], ARM_AT[1] - 0.3, ARM_AT[2]]);
  // A crane on the roof, swinging slowly.
  kit.part('arm', ARM_AT).add(cyl(0.1, 0.1, 0.08, 8), GUNMETAL, ARM_AT);
  strut(kit, ARM_AT, [ARM_AT[0] - 0.9, ARM_AT[1] + 0.25, ARM_AT[2]], 0.04, HAZARD);
  piston(kit, [ARM_AT[0] - 0.05, ARM_AT[1] - 0.05, ARM_AT[2]], [ARM_AT[0] - 0.45, ARM_AT[1] + 0.12, ARM_AT[2]], 0.025, IRON, STEEL);
  kit
    .add(cyl(0.008, 0.008, 0.4, 4), SOOT, [ARM_AT[0] - 0.9, ARM_AT[1] + 0.05, ARM_AT[2]])
    .add(box(0.08, 0.1, 0.08), RUST, [ARM_AT[0] - 0.9, ARM_AT[1] - 0.18, ARM_AT[2]]);
  return kit.build(workshopPose);
}
