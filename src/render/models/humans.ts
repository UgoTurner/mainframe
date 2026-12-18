import * as THREE from 'three';
import { clamp, footOffset, gaitBlend, idleBob, wheelAngle } from '../anim/gait';
import { ALONG_X, ALONG_Z, ball, box, cyl, Kit, rivetRow, strut, type Model, type Paint, type Poser } from './kit';
import { BONE, BRASS, CHARCOAL, GUNMETAL, IRON, LEATHER, RUBBER, RUST, SCRAP, SHELL, SOOT, STEEL, TARP } from './palette';

// War paint and marks lie this far proud of the surface they decorate, so they never z-fight with it.
const PROUD = 0.006;

// Turns a cone's tip from +Y to +X.
const POINT_X = [0, 0, -Math.PI / 2] as const;

type Vec = readonly [number, number, number];

const TIRE_SIDES = 10;
const TIRE_LUGS = 8;
const WHEELED = { steer: 0.25, maxSteer: 0.5, roll: 0.03, maxRoll: 0.06, pitch: 0.004, maxPitch: 0.05, bounce: 0.015, bounceRate: 9 };

// Lugs on the tyre and spokes on the rim, so the eye catches the wheel turning.
function wheel(kit: Kit, x: number, z: number, radius: number, width: number): void {
  const out = Math.sign(z) * (width / 2 + 0.01);
  kit
    .add(cyl(radius, radius, width, TIRE_SIDES), RUBBER, [x, radius, z], ALONG_Z)
    .add(cyl(radius * 0.5, radius * 0.5, width + 0.02, 6), STEEL, [x, radius, z], ALONG_Z)
    .add(cyl(radius * 0.16, radius * 0.16, width + 0.05, 6), IRON, [x, radius, z], ALONG_Z);
  for (let i = 0; i < TIRE_LUGS; i++) {
    const a = (2 * Math.PI * i) / TIRE_LUGS;
    const r = radius - 0.012;
    kit.add(box(radius * 0.22, 0.04, width * 0.9), RUBBER, [x + r * Math.cos(a), radius + r * Math.sin(a), z], [0, 0, a + Math.PI / 2]);
  }
  for (const a of [0, Math.PI / 2]) kit.add(box(radius * 0.9, radius * 0.12, 0.02), IRON, [x, radius, z + out], [0, 0, a]);
}

// Front wheels hang from a steering axle; every other axle turns its pair of wheels as one part.
function wheelSet(kit: Kit, front: number, rears: readonly [string, number][], gauge: number, radius: number, width: number): void {
  kit.part('axleF', [front, radius, 0]);
  kit.add(box(0.08, 0.08, gauge * 2 - width), IRON, [front, radius, 0]);
  for (const [name, z] of [['wheelFL', -gauge], ['wheelFR', gauge]] as const) {
    kit.part(name, [front, radius, z], 'axleF');
    wheel(kit, front, z, radius, width);
  }
  for (const [name, x] of rears) {
    kit.part(name, [x, radius, 0]);
    kit.add(cyl(0.04, 0.04, gauge * 2 - width, 6), IRON, [x, radius, 0], ALONG_Z);
    for (const z of [-gauge, gauge]) wheel(kit, x, z, radius, width);
  }
  kit.use('hull');
}

function wheeledPose(radius: number, rears: readonly string[]): Poser {
  return (s, p) => {
    const spin = -wheelAngle(s.odometer, radius);
    p.wheelFL!.rz = p.wheelFR!.rz = spin;
    for (const name of rears) p[name]!.rz = spin;
    p.axleF!.ry = clamp(s.steer * WHEELED.steer, -WHEELED.maxSteer, WHEELED.maxSteer);
    // The body leans out of the turn and lifts its nose when speeding up.
    p.hull!.rx = clamp(s.steer * WHEELED.roll, -WHEELED.maxRoll, WHEELED.maxRoll);
    p.hull!.rz = clamp(s.accel * WHEELED.pitch, -WHEELED.maxPitch, WHEELED.maxPitch);
    p.hull!.dy = WHEELED.bounce * Math.sin(s.odometer * WHEELED.bounceRate);
  };
}

// A leg is one rigid piece from hip to boot; it swings so the planted boot stays under its footprint.
interface Rig { hipX: number; hip: number; gauge: number; leg: number; step: number; shoulder: Vec; fireLift: number }
// The weapon arm swings little, or the lowered weapon would dip into the ground.
const WALK = { bob: 0.02, lean: 0.1, armSwing: 0.8, weaponSwing: 0.25, fireS: 0.5, fireFadeS: 0.1 };

function humanPose(rig: Rig): Poser {
  return (s, p) => {
    const w = gaitBlend(s.speed, 1);
    const swing = (phase: number): number => Math.asin(clamp(footOffset(s.odometer, rig.step, phase).along / rig.leg, -1, 1));
    const left = swing(0), right = swing(0.5);
    p.legL!.rz = left * w;
    p.legR!.rz = right * w;
    p.hull!.dy = WALK.bob * w * 0.5 * (1 - Math.cos(4 * Math.PI * (s.odometer / (2 * rig.step)))) + 0.006 * idleBob(s.time, s.phase) * (1 - w);
    p.turret!.rz = -WALK.lean * w;
    p.turret!.ry = s.aim;
    p.armL!.rz = -WALK.armSwing * left * w;
    // Raising the arm by fireLift brings the weapon level: arm and weapon are one rigid piece.
    const fire = clamp((WALK.fireS - s.sinceShot) / WALK.fireFadeS, 0, 1);
    p.armR!.rz = fire * rig.fireLift + (1 - fire) * -WALK.weaponSwing * right * w;
  };
}

// Parts in order: turret (bust), legL, legR, armL, armR; bust, arms and weapon are filled by the caller between the calls.
function humanLegs(kit: Kit, rig: Rig, trousers: number): void {
  for (const [name, z] of [['legL', -rig.gauge], ['legR', rig.gauge]] as const) {
    kit.part(name, [rig.hipX, rig.hip, z]);
    kit
      .add(box(0.12, rig.leg - 0.1, 0.12), trousers, [rig.hipX, rig.hip - (rig.leg - 0.1) / 2, z])
      .add(box(0.08, 0.08, 0.1), IRON, [rig.hipX + 0.06, rig.hip - rig.leg * 0.5, z])
      .add(box(0.22, 0.09, 0.14), RUBBER, [rig.hipX + 0.04, 0.045, z])
      .add(box(0.14, 0.05, 0.15), LEATHER, [rig.hipX, 0.12, z]);
  }
}

function humanArm(kit: Kit, rig: Rig, name: 'armL' | 'armR', sleeve: number): void {
  const z = (name === 'armL' ? -1 : 1) * rig.shoulder[2], [x, y] = rig.shoulder;
  kit.part(name, [x, y, z], 'turret');
  strut(kit, [x, y, z], [x + 0.03, y - 0.38, z], 0.045, sleeve);
  kit.add(ball(0.045), LEATHER, [x + 0.03, y - 0.41, z]);
}

// Places a weapon modelled level, in the firing pose, at its lowered rest pose: turned down by lift around the shoulder.
function lowered(rig: Rig, side: number): (g: THREE.BufferGeometry, at: Vec, rotation?: Vec) => THREE.BufferGeometry {
  const [x, y, z] = rig.shoulder;
  return (g, at, rotation) => {
    if (rotation) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    g.translate(at[0], at[1], at[2]);
    g.rotateZ(-rig.fireLift);
    return g.translate(x, y, side * z);
  };
}

const PILLARD: Rig = { hipX: -0.05, hip: 0.66, gauge: 0.1, leg: 0.66, step: 0.7, shoulder: [0.08, 1.2, 0.22], fireLift: 0.6 };
const TIREUR: Rig = { hipX: 0, hip: 0.78, gauge: 0.1, leg: 0.78, step: 0.8, shoulder: [0, 1.26, 0.23], fireLift: 0.6 };

export function pillard(): Model {
  const kit = new Kit();
  const r = PILLARD;
  kit.add(box(0.26, 0.1, 0.3), LEATHER, [r.hipX, r.hip + 0.02, 0]);
  kit.part('turret', [r.hipX, r.hip, 0]);
  kit
    // The cloak leans forward: a hunched figure, not a soldier standing straight.
    .add(cyl(0.16, 0.34, 0.8, 6), TARP, [0.02, 1.02, 0], [0, 0, -0.35])
    .add(ball(0.15), TARP, [0.2, 1.4, 0])
    .add(ball(0.1), LEATHER, [0.26, 1.36, 0])
    // A bone skull mask with glowing eye slits.
    .add(box(0.03, 0.17, 0.17), BONE, [0.35, 1.36, 0])
    .add(box(0.012, 0.03, 0.045), 'accent', [0.366, 1.39, -0.04])
    .add(box(0.012, 0.03, 0.045), 'accent', [0.366, 1.39, 0.04])
    .add(box(0.24, 0.12, 0.24), STEEL, [0.08, 1.38, -0.22])
    .add(box(0.2, 0.04, 0.26), 'team', [0.04, 1.12, 0.2], [0.3, 0, -0.3])
    .add(box(0.3, 0.07, 0.46), LEATHER, [0.08, 0.78, 0], [0, 0, -0.2])
    .add(box(0.05, 0.08, 0.1), BRASS, [0.2, 0.78, 0.12])
    .add(cyl(0, 0.05, 0.36, 4), STEEL, [0.02, 1.58, -0.22])
    .add(cyl(0, 0.045, 0.28, 4), STEEL, [0.14, 1.54, -0.26], [0, 0, -0.3])
    .add(cyl(0, 0.04, 0.24, 4), STEEL, [0.04, 1.5, -0.33], [-0.4, 0, 0])
    .add(box(0.2, 0.22, 0.16), LEATHER, [-0.2, 1.05, 0.05], [0, 0, -0.35]);
  // A crest from brow to nape, following the hood.
  for (const x of [0.3, 0.24, 0.18, 0.12, 0.06]) {
    const top = 1.4 + Math.sqrt(Math.max(0, 0.15 ** 2 - (x - 0.2) ** 2));
    kit.add(cyl(0, 0.03, 0.12, 4), 'team', [x, top + 0.04, 0], [0, 0, 0.3]);
  }
  for (const z of [-0.07, 0.07]) kit.add(box(0.02, 0.32, 0.04), 'team', [-0.16 - PROUD, 1.06, z], [z * 4, 0, -0.35]);
  humanLegs(kit, r, LEATHER);
  humanArm(kit, r, 'armL', TARP);
  humanArm(kit, r, 'armR', TARP);
  // A tyre-tread pad on the spear shoulder.
  kit.add(box(0.16, 0.05, 0.14), RUBBER, [r.shoulder[0], r.shoulder[1] + 0.05, r.shoulder[2]]);
  for (const dx of [-0.05, 0, 0.05]) kit.add(cyl(0, 0.02, 0.08, 4), STEEL, [r.shoulder[0] + dx, r.shoulder[1] + 0.11, r.shoulder[2]]);
  const held = lowered(r, 1);
  kit
    .add(held(box(0.12, 0.1, 0.01), [0.68, -0.4, 0]), 'team')
    .add(held(cyl(0.022, 0.022, 1.0, 4), [0.3, -0.33, 0], ALONG_X), IRON)
    .add(held(cyl(0, 0.04, 0.2, 4), [0.88, -0.33, 0], POINT_X), STEEL)
    .add(held(box(0.06, 0.05, 0.06), [0.74, -0.33, 0]), 'accent');
  return kit.build(humanPose(r));
}

export function tireur(): Model {
  const kit = new Kit();
  const r = TIREUR;
  kit.add(box(0.28, 0.1, 0.4), LEATHER, [0, r.hip + 0.02, 0]);
  kit.part('turret', [0, r.hip, 0]);
  kit
    .add(box(0.26, 0.45, 0.38), TARP, [0, 1.04, 0])
    // Across the chest, from the right shoulder down to the left hip, so it shows on the front and the top.
    .add(box(0.3, 0.08, 0.6), LEATHER, [0.01, 1.06, 0], [-0.78, 0, 0]);
  for (let i = 0; i < 4; i++) kit.add(box(0.06, 0.04, 0.04), BRASS, [0.16, 0.93 + i * 0.08, -0.12 + i * 0.08]);
  kit
    .add(cyl(0.06, 0.07, 0.08, 6), LEATHER, [0, 1.3, 0])
    .add(ball(0.12), LEATHER, [0, 1.44, 0])
    .add(cyl(0.12, 0.15, 0.14, 8), TARP, [-0.01, 1.54, 0])
    .add(cyl(0.18, 0.18, 0.02, 8), TARP, [-0.01, 1.47, 0])
    .add(box(0.2, 0.08, 0.26), 'team', [0.03, 1.34, 0])
    .add(box(0.03, 0.07, 0.2), 'team', [0.12, 1.4, 0])
    .add(cyl(0.143, 0.146, 0.03, 8), 'team', [-0.01, 1.5, 0])
    .add(box(0.2, 0.05, 0.16), SCRAP, [0, 1.26, -0.2], [0.4, 0, 0])
    // Pushed up on the hat, where the high camera sees them over the brim.
    .add(box(0.04, 0.05, 0.3), LEATHER, [0.12, 1.54, 0])
    .add(box(0.08, 0.07, 0.08), 'accent', [0.15, 1.54, -0.06])
    .add(box(0.08, 0.07, 0.08), 'accent', [0.15, 1.54, 0.06])
    .add(box(0.12, 0.3, 0.26), RUST, [-0.18, 1.05, 0]);
  // A tattered cape: three uneven strips down the back.
  for (const [z, len] of [[-0.11, 0.5], [0, 0.42], [0.11, 0.56]] as const) kit.add(box(0.02, len, 0.1), LEATHER, [-0.25, 1.28 - len / 2, z], [z, 0, 0.08]);
  for (let i = 0; i < 4; i++) kit.add(ball(0.022, 0), BONE, [0.09, 1.29, -0.06 + i * 0.04]);
  humanLegs(kit, r, LEATHER);
  humanArm(kit, r, 'armL', TARP);
  humanArm(kit, r, 'armR', TARP);
  const held = lowered(r, 1);
  kit
    .add(held(box(0.26, 0.08, 0.06), [0.2, -0.33, -0.02]), RUST)
    .add(held(cyl(0.02, 0.02, 0.8, 5), [0.72, -0.31, -0.02], ALONG_X), IRON)
    .add(held(cyl(0.032, 0.032, 0.18, 6), [0.38, -0.27, -0.02], ALONG_X), GUNMETAL)
    .add(held(cyl(0.028, 0.028, 0.01, 6), [0.475, -0.27, -0.02], ALONG_X), 'accent')
    .add(held(box(0.04, 0.03, 0.03), [1.1, -0.31, -0.02]), 'accent');
  return kit.build(humanPose(r));
}

export function buggy(): Model {
  const kit = new Kit();
  kit
    .add(box(2.0, 0.1, 0.8), IRON, [0, 0.42, 0])
    .add(box(0.55, 0.38, 0.62), GUNMETAL, [-0.8, 0.66, 0])
    .add(cyl(0.05, 0.05, 0.5, 6), SOOT, [-1.12, 0.86, 0.22], [0, 0, 0.6])
    .add(cyl(0.05, 0.05, 0.5, 6), SOOT, [-1.12, 0.86, -0.22], [0, 0, 0.6])
    .add(box(0.36, 0.1, 0.4), RUST, [-0.25, 0.52, 0])
    .add(box(0.08, 0.4, 0.4), RUST, [-0.42, 0.75, 0])
    .add(box(0.14, 0.2, 1.0), IRON, [1.08, 0.52, 0]);
  for (const z of [-0.6, 0.6]) {
    kit
      .add(box(0.8, 0.04, 0.32), RUST, [0.82, 0.78, z], [0, 0, -0.15])
      .add(box(0.6, 0.045, 0.08), 'team', [0.82, 0.79, z], [0, 0, -0.15]);
    // Flames licking back along the engine flank.
    for (const [len, y] of [[0.3, 0.6], [0.22, 0.67], [0.15, 0.74]] as const) kit.add(box(len, 0.05, 0.004), 'team', [-0.8 + 0.27 - len / 2, y, Math.sign(z) * (0.31 + PROUD)], [0, 0, 0.15]);
  }
  kit
    .add(cyl(0.015, 0.015, 0.9, 4), IRON, [-1.0, 1.1, -0.3])
    .add(box(0.3, 0.2, 0.01), 'team', [-0.85, 1.45, -0.3])
    .add(box(0.12, 0.1, 0.12), BONE, [1.12, 0.68, 0])
    .add(box(0.04, 0.01, 0.03), 'accent', [1.14, 0.73 + PROUD, -0.03])
    .add(box(0.04, 0.01, 0.03), 'accent', [1.14, 0.73 + PROUD, 0.03]);
  for (const z of [-0.38, 0.38]) {
    strut(kit, [-0.55, 0.47, z], [-0.5, 1.25, z], 0.035, STEEL);
    strut(kit, [0.25, 0.47, z], [0.1, 1.25, z], 0.035, STEEL);
    strut(kit, [-0.5, 1.25, z], [0.1, 1.25, z], 0.035, STEEL);
    strut(kit, [0.1, 1.25, z], [1.05, 0.62, z * 0.8], 0.03, STEEL);
    strut(kit, [-1.05, 0.47, z], [-0.5, 1.25, z], 0.03, STEEL);
  }
  strut(kit, [-0.5, 1.25, -0.38], [-0.5, 1.25, 0.38], 0.035, STEEL);
  strut(kit, [0.1, 1.25, -0.38], [0.1, 1.25, 0.38], 0.035, STEEL);
  for (const x of [-0.5, 0.1]) for (const z of [-0.38, 0.38]) kit.add(cyl(0, 0.03, 0.12, 4), STEEL, [x, 1.31, z]);
  for (const z of [-0.3, 0, 0.3]) kit.add(cyl(0, 0.06, 0.34, 4), STEEL, [1.3, 0.52, z], POINT_X);
  for (const z of [-0.3, 0.3]) kit.add(box(0.1, 0.12, 0.14), 'accent', [1.0, 0.72, z]);
  // Driver in goggles, and a gun on the cage.
  kit
    .add(box(0.22, 0.3, 0.3), LEATHER, [-0.2, 0.72, 0])
    .add(ball(0.1), LEATHER, [-0.16, 0.98, 0])
    .add(box(0.04, 0.04, 0.16), 'accent', [-0.07, 1.0, 0])
    .add(box(0.2, 0.1, 0.1), GUNMETAL, [0.12, 1.33, 0])
    .add(cyl(0.025, 0.025, 0.5, 5), IRON, [0.45, 1.33, 0], ALONG_X);
  for (const z of [-0.38, 0.38]) kit.add(box(0.12, 0.04, 0.03), BRASS, [-0.2, 1.25, z]);
  wheelSet(kit, 0.82, [['wheelsB', -0.82]], 0.6, 0.36, 0.28);
  return kit.build(wheeledPose(0.36, ['wheelsB']));
}

export function belier(): Model {
  const kit = new Kit();
  kit
    .add(box(3.0, 0.3, 1.4), IRON, [-0.2, 0.62, 0])
    .add(box(1.6, 0.75, 1.7), RUST, [-0.95, 1.14, 0])
    .add(box(1.0, 1.05, 1.6), GUNMETAL, [0.45, 1.29, 0])
    .add(box(1.1, 0.1, 1.7), STEEL, [0.45, 1.86, 0])
    .add(box(0.04, 0.08, 1.2), SOOT, [0.96, 1.55, 0]);
  for (const x of [-1.5, -0.95, -0.4]) kit.add(box(0.1, 0.08, 1.76), STEEL, [x, 1.53, 0]);
  for (const z of [-0.86, 0.86]) {
    const side = Math.sign(z);
    kit.add(box(1.4, 0.2, 0.01), 'team', [-0.95, 1.2, z]);
    // Hand prints slapped on the flank.
    for (const x of [-1.4, -0.55]) {
      kit.add(box(0.1, 0.1, 0.006), 'team', [x, 1.38, z + side * PROUD]);
      for (let f = 0; f < 4; f++) kit.add(box(0.02, 0.06, 0.006), 'team', [x - 0.036 + f * 0.024, 1.46, z + side * PROUD]);
    }
  }
  kit.add(box(0.5, 0.02, 1.2), 'team', [0.45, 1.92, 0]).add(box(0.2, 0.2, 0.06), BONE, [0.98, 1.3, 0], [0, Math.PI / 2, 0]);
  for (const z of [-0.81, 0.81]) kit.add(box(0.6, 0.08, 0.02), SOOT, [0.5, 1.55, z]);
  for (const z of [-0.65, 0.65]) {
    kit
      .add(cyl(0.07, 0.08, 1.2, 6), SOOT, [-0.2, 1.6, z])
      .add(cyl(0.1, 0.1, 0.06, 6), IRON, [-0.2, 2.18, z]);
  }
  for (const z of [-0.45, 0.45]) kit.add(box(0.12, 0.12, 0.2), 'accent', [0.92, 1.96, z]);
  // The ram: a chevron plate seen from above, its point on +X.
  const chevron = new THREE.Shape()
    .moveTo(-0.15, 1).lineTo(0, 1).lineTo(0.6, 0).lineTo(0, -1)
    .lineTo(-0.15, -1).lineTo(0.45, 0).closePath();
  kit.add(new THREE.ExtrudeGeometry(chevron, { depth: 1.5, bevelEnabled: false }), STEEL, [1.25, 0.3, 0], [-Math.PI / 2, 0, 0]);
  // Teeth painted along the ram's lower edge, so it reads as a jaw.
  for (const s of [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9]) kit.add(box(0.04, 0.12, 0.06), BONE, [1.25 + 0.6 * (1 - Math.abs(s)) + 0.02, 0.4, s]);
  for (const z of [-0.5, 0.5]) {
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      kit.add(box(0.07, 0.03, 0.03), IRON, [1.3 - 0.35 * t, 1.5 + 0.2 * t, z], [i % 2 ? Math.PI / 2 : 0, 0, 0.5]);
    }
  }
  // A robot's head on a pike, and two banners behind the cab.
  kit
    .add(cyl(0.015, 0.015, 0.36, 4), IRON, [0.75, 2.08, 0.55])
    .add(box(0.16, 0.13, 0.16), SHELL, [0.75, 2.31, 0.55])
    .add(box(0.01, 0.03, 0.12), CHARCOAL, [0.835, 2.32, 0.55]);
  for (const z of [-0.7, 0.7]) {
    kit
      .add(cyl(0.015, 0.015, 0.85, 4), IRON, [-1.6, 1.93, z])
      .add(box(0.3, 0.35, 0.01), 'team', [-1.76, 2.15, z]);
  }
  for (const y of [0.7, 1.4]) {
    kit.add(cyl(0, 0.08, 0.4, 4), IRON, [1.95, y, 0], POINT_X);
    for (const z of [-0.55, 0.55]) kit.add(cyl(0, 0.07, 0.36, 4), IRON, [1.73, y, z], POINT_X);
  }
  // Cab front: grille slats, headlights, vision slits; riveted side skirts over the wheels.
  for (let i = 0; i < 5; i++) kit.add(box(0.03, 0.4, 0.05), SOOT, [0.97, 1.1, -0.4 + i * 0.2]);
  for (const z of [-0.65, 0.65]) kit.add(cyl(0.08, 0.08, 0.04, 8), 'accent', [0.97, 1.38, z], ALONG_X);
  for (const z of [-0.81, 0.81]) {
    kit.add(box(2.6, 0.18, 0.04), RUST, [-0.35, 0.95, z]);
    rivetRow(kit, [-1.55, 0.95, z * 1.03], [0.85, 0.95, z * 1.03], 9, BRASS);
  }
  wheelSet(kit, 0.6, [['wheelsM', -0.35], ['wheelsB', -1.3]], 0.8, 0.42, 0.32);
  return kit.build(wheeledPose(0.42, ['wheelsM', 'wheelsB']));
}
