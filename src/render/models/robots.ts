import { clamp, footOffset, gaitBlend, idleBob, legAngles, recoil } from '../anim/gait';
import { ALONG_X, ALONG_Z, ball, box, cyl, Kit, piston, plate, rivetRow, strut, type Model,type Poser, type Vec3 } from './kit';
import { BONE, BRASS, CHARCOAL, CHEVRON, DARK_IRON, GUNMETAL, HAZARD, IRON, OLIVE, PLATE, RUBBER, RUST, SCRAP, SHELL, SOOT, STEEL, WELD_ORANGE } from './palette';

// War paint and marks lie this far proud of the surface they decorate, so they never z-fight with it.
const PROUD = 0.005;
const COPPER_PIPE = 0xb4683a;

const TREAD_SEGMENTS = 6;

const CLEAT_SPACING = 0.07;
const CLEAT_SIZE = 0.024;
const ROAD_WHEELS = 4;

// Belts and road wheels stay in the hull; the cleats on top of each belt are a part that slides with the odometer, so the track reads as rolling.
function tracks(kit: Kit, length: number, width: number, height: number, gauge: number, guard: number): void {
  const r = height / 2, run = length - height;
  for (const z of [-gauge, gauge]) {
    const out = Math.sign(z) * (width / 2 + 0.006);
    kit.add(box(run, height, width), RUBBER, [0, r, z]);
    for (const x of [-run / 2, run / 2]) kit.add(cyl(r, r, width, TREAD_SEGMENTS), RUBBER, [x, r, z], ALONG_Z);
    for (let i = 0; i < ROAD_WHEELS; i++) {
      const x = -run / 2 + (run * i) / (ROAD_WHEELS - 1);
      kit.add(cyl(r * 0.62, r * 0.62, 0.012, 8), STEEL, [x, r, z + out], ALONG_Z).add(cyl(r * 0.22, r * 0.22, 0.02, 6), IRON, [x, r, z + out * 1.02], ALONG_Z);
    }
    // Short guards over the ends only, so the cleats show from above.
    for (const x of [-(length / 2 - height * 0.4), length / 2 - height * 0.4]) plate(kit, height * 0.9, 0.03, width + 0.04, guard, [x, height + 0.02, z]);
  }
  tracksCleats(kit, run - height * 0.4, width, height, gauge);
  kit.use('hull');
}

function tracksCleats(kit: Kit, run: number, width: number, height: number, gauge: number): void {
  const n = Math.floor(run / CLEAT_SPACING);
  for (const [name, z] of [['treadL', -gauge], ['treadR', gauge]] as const) {
    kit.part(name, [0, height, z]);
    for (let i = 0; i < n; i++) kit.add(box(CLEAT_SIZE, 0.02, width + 0.01), IRON, [-run / 2 + i * CLEAT_SPACING, height + 0.006, z]);
  }
}

const cleatScroll = (odometer: number): number => ((odometer % CLEAT_SPACING) + CLEAT_SPACING) % CLEAT_SPACING;

const WORKER_ARM_SWING = 0.35;
const WORKER_ARM_RATE = 9;

const workerPose: Poser = (s, p) => {
  const still = 1 - gaitBlend(s.speed, 1);
  p.treadL!.dx = p.treadR!.dx = cleatScroll(s.odometer);
  p.hull!.dy = 0.008 * idleBob(s.time, s.phase) * still;
  // Nose up when speeding up, down when braking.
  p.hull!.rz = clamp(s.accel * 0.004, -0.06, 0.06);
  if (s.working) {
    const dig = Math.sin(s.time * WORKER_ARM_RATE + s.phase);
    p.armL!.rz = WORKER_ARM_SWING * dig;
    p.armR!.rz = -WORKER_ARM_SWING * dig;
  }
};

function workerArm(kit: Kit, name: string, z: number): void {
  const shoulder: Vec3 = [0.16, 0.44, z], elbow: Vec3 = [0.3, 0.36, z], tip: Vec3 = [0.4, 0.22, z];
  kit.part(name, shoulder).add(ball(0.045), GUNMETAL, shoulder);
  strut(kit, shoulder, elbow, 0.026, STEEL);
  kit.add(ball(0.032), GUNMETAL, elbow);
  strut(kit, elbow, tip, 0.022, STEEL);
  piston(kit, [0.12, 0.5, z], [0.27, 0.41, z], 0.016, IRON, PLATE);
  kit.add(cyl(0.032, 0.032, 0.03, 6), 'team', [(shoulder[0] + elbow[0]) / 2, (shoulder[1] + elbow[1]) / 2, z], [0, 0, 1.0]);
  for (const dy of [-0.025, 0.025]) kit.add(box(0.08, 0.018, 0.022), IRON, [tip[0] + 0.03, tip[1] + dy, z], [0, 0, dy > 0 ? 0.35 : -0.35]);
}

export function worker(): Model {
  return workerKit(HAZARD, true).build(workerPose);
}

// The worker's chassis in an orange livery, to tell it from the yellow worker at a glance: no scrap hopper, but a rack of glass pipe overhanging both ends and a tall flow gauge.
export function pipewelder(): Model {
  const kit = workerKit(WELD_ORANGE, false).use('hull');
  for (const z of [-0.14, 0.14]) {
    for (const x of [-0.26, 0.2]) kit.add(box(0.03, 0.42, 0.03), IRON, [x, 0.69, z]);
    kit.add(box(0.5, 0.03, 0.03), IRON, [-0.03, 0.9, z]);
  }
  for (const x of [-0.26, 0.2]) kit.add(box(0.03, 0.03, 0.31), IRON, [x, 0.74, 0]);
  // Three lengths of pipe: copper sleeves with a core of the owner's light.
  for (const [y, z] of [[0.8, -0.08], [0.8, 0.08], [0.93, 0]] as const) {
    kit
      .add(cyl(0.055, 0.055, 0.86, 8), COPPER_PIPE, [-0.03, y, z], ALONG_X)
      .add(cyl(0.035, 0.035, 0.9, 6), 'accent', [-0.03, y, z], ALONG_X);
    for (const x of [-0.42, 0.36]) kit.add(cyl(0.068, 0.068, 0.04, 8), STEEL, [x, y, z], ALONG_X);
  }
  kit
    .add(box(0.47, 0.035, 0.31), 'team', [0, 0.25 + PROUD, 0])
    .add(box(0.2, 0.1, 0.24), COPPER_PIPE, [-0.2, 0.38, 0])
    .add(cyl(0.05, 0.06, 0.14, 8), GUNMETAL, [-0.2, 0.5, 0])
    .add(cyl(0.04, 0.04, 0.2, 8), 'accent', [-0.2, 0.62, 0]);
  return kit.build(workerPose);
}

// cab: the paint of the cab and the skirt. hopper: the scrap bin behind the cab.
function workerKit(cab: number, hopper: boolean): Kit {
  const kit = new Kit();
  tracks(kit, 0.6, 0.14, 0.24, 0.22, IRON);
  plate(kit, 0.46, 0.08, 0.3, IRON, [0, 0.28, 0]);
  kit.add(box(0.47, 0.035, 0.31), cab, [0, 0.25, 0]);
  // Cab forward, hopper behind it.
  plate(kit, 0.28, 0.26, 0.3, cab, [0.05, 0.45, 0]);
  plate(kit, 0.3, 0.04, 0.32, SHELL, [0.05, 0.6, 0]);
  for (const z of [-0.151, 0.151]) {
    for (const x of [-0.04, 0.06]) kit.add(box(0.035, 0.2, 0.004), CHEVRON, [x, 0.45, z + Math.sign(z) * PROUD], [0, 0, -0.6]);
    kit.add(box(0.28, 0.04, 0.004), 'team', [0.05, 0.38, z + Math.sign(z) * (PROUD + 0.002)]);
  }
  for (const z of [-0.115, 0.115]) kit.add(box(0.3, 0.006, 0.04), 'team', [0.05, 0.62 + PROUD, z]);
  // A serial stripe on the hopper's back wall.
  for (let i = 0; i < 3; i++) kit.add(box(0.004, 0.06, 0.02), BONE, [-0.28 - PROUD, 0.41, -0.05 + i * 0.05]);
  kit.add(box(0.26, 0.016, 0.08), 'accent', [0.05, 0.625, 0]);
  for (let i = 0; i < 4; i++) kit.add(box(0.02, 0.026, 0.2), STEEL, [0.195, 0.36 + i * 0.04, 0]);
  for (const z of [-0.095, 0.095]) kit.add(box(0.02, 0.045, 0.055), 'accent', [0.195, 0.53, z]);
  for (const z of [-0.155, 0.155]) rivetRow(kit, [-0.07, 0.575, z], [0.17, 0.575, z], 5, GUNMETAL);
  kit.add(box(0.16, 0.03, 0.28), IRON, [-0.2, 0.33, 0]);
  if (hopper) {
    kit
      .add(box(0.16, 0.13, 0.02), RUST, [-0.2, 0.41, -0.13])
      .add(box(0.16, 0.13, 0.02), RUST, [-0.2, 0.41, 0.13])
      .add(box(0.02, 0.13, 0.28), RUST, [-0.27, 0.41, 0])
      .add(box(0.08, 0.05, 0.07), SCRAP, [-0.21, 0.44, -0.05], [0.4, 0.3, 0.2])
      .add(box(0.06, 0.04, 0.09), PLATE, [-0.18, 0.45, 0.06], [-0.3, 0.5, 0.1])
      .add(cyl(0.025, 0.03, 0.26, 6), SOOT, [-0.08, 0.74, -0.11])
      .add(cyl(0.035, 0.035, 0.03, 6), IRON, [-0.08, 0.87, -0.11])
      .add(cyl(0.008, 0.008, 0.3, 4), STEEL, [-0.06, 0.77, 0.12])
      .add(ball(0.03, 0), 'accent', [-0.06, 0.93, 0.12]);
  }
  workerArm(kit, 'armL', -0.19);
  workerArm(kit, 'armR', 0.19);
  return kit;
}


const SOLDIER_LEG = { thigh: 0.28, shin: 0.3, ankle: 0.04, gauge: 0.16, step: 0.45, crouch: 0.06, lift: 0.12, bob: 0.03 };
const SOLDIER_HIP = SOLDIER_LEG.ankle + SOLDIER_LEG.thigh + SOLDIER_LEG.shin;
const SOLDIER_RECOIL = { distance: 0.04, recoverS: 0.3 };

// Legs are modelled straight; walking crouches the pelvis and solves each leg so the planted foot stays put on the ground.
const soldierPose: Poser = (s, p) => {
  const L = SOLDIER_LEG, w = gaitBlend(s.speed, 1);
  const bob = L.bob * 0.5 * (1 - Math.cos(4 * Math.PI * (s.odometer / (2 * L.step))));
  const hip = L.thigh + L.shin - L.crouch + bob;
  for (const [thigh, shin, phase] of [['thighL', 'shinL', 0], ['thighR', 'shinR', 0.5]] as const) {
    const foot = footOffset(s.odometer, L.step, phase);
    const a = legAngles(foot.along, hip - L.lift * foot.lift, L.thigh, L.shin);
    p[thigh]!.rz = a.hip * w;
    p[shin]!.rz = a.knee * w;
  }
  p.hull!.dy = w * (bob - L.crouch) + 0.006 * idleBob(s.time, s.phase) * (1 - w);
  p.turret!.ry = s.aim;
  p.turret!.dx = -SOLDIER_RECOIL.distance * recoil(s.sinceShot, SOLDIER_RECOIL.recoverS);
};

function soldierLeg(kit: Kit, thigh: string, shin: string, z: number): void {
  const L = SOLDIER_LEG, knee = L.ankle + L.shin;
  kit.part(thigh, [0, SOLDIER_HIP, z]);
  plate(kit, 0.12, 0.22, 0.08, STEEL, [0.01, (SOLDIER_HIP + knee) / 2, z]);
  piston(kit, [-0.05, SOLDIER_HIP - 0.03, z], [-0.04, knee + 0.04, z], 0.014, IRON, PLATE);
  kit.part(shin, [0, knee, z], thigh);
  kit
    .add(ball(0.05), GUNMETAL, [0, knee, z])
    .add(box(0.02, 0.05, 0.05), 'accent', [0.055, knee + 0.01, z]);
  plate(kit, 0.1, 0.22, 0.07, OLIVE, [0.005, L.ankle + L.shin / 2, z]);
  kit.add(box(0.004, 0.2, 0.03), 'team', [0.055 + PROUD, L.ankle + L.shin / 2, z]);
  kit
    .add(cyl(0.03, 0.03, 0.08, 6), IRON, [0, L.ankle, z], ALONG_Z)
    .add(box(0.2, 0.035, 0.1), IRON, [0.02, 0.018, z])
    .add(box(0.06, 0.03, 0.12), GUNMETAL, [0.13, 0.015, z])
    .add(box(0.05, 0.03, 0.1), GUNMETAL, [-0.1, 0.015, z]);
}

const MINIGUN_BARRELS = 3;

function minigunArm(kit: Kit, z: number): void {
  const side = Math.sign(z), y = 0.76;
  kit
    .add(ball(0.065), GUNMETAL, [0, 0.92, z])
    .add(box(0.12, 0.16, 0.1), STEEL, [0.02, 0.84, z])
    .add(box(0.1, 0.015, 0.06), 'accent', [0.02, 0.925, z])
    .add(cyl(0.06, 0.06, 0.2, 8), IRON, [0.15, y, z], ALONG_X)
    .add(cyl(0.065, 0.065, 0.06, 8), RUST, [-0.02, y, z + side * 0.09], ALONG_Z);
  for (let i = 0; i < MINIGUN_BARRELS; i++) {
    const a = (2 * Math.PI * i) / MINIGUN_BARRELS;
    kit.add(cyl(0.014, 0.014, 0.26, 5), STEEL, [0.37, y + 0.03 * Math.sin(a), z + 0.03 * Math.cos(a)], ALONG_X);
  }
  kit.add(cyl(0.05, 0.05, 0.02, 8), GUNMETAL, [0.47, y, z], ALONG_X);
}

export function soldier(): Model {
  const kit = new Kit();
  const hip = SOLDIER_HIP;
  plate(kit, 0.22, 0.12, 0.26, GUNMETAL, [0, hip, 0]);
  kit.add(box(0.23, 0.025, 0.27), HAZARD, [0, hip - 0.05, 0]);
  for (const z of [-SOLDIER_LEG.gauge, SOLDIER_LEG.gauge]) kit.add(cyl(0.06, 0.06, 0.06, 8), IRON, [0, hip, z], ALONG_Z);
  // Torso, cockpit, arms and pods turn together on the waist.
  kit.part('turret', [0, hip + 0.04, 0]);
  kit.add(cyl(0.08, 0.1, 0.08, 8), IRON, [0, hip + 0.08, 0]);
  plate(kit, 0.4, 0.24, 0.4, OLIVE, [0, 0.86, 0]);
  plate(kit, 0.06, 0.2, 0.34, PLATE, [0.2, 0.84, 0], [0, 0, -0.3]);
  kit.add(box(0.44, 0.006, 0.06), 'team', [-0.02, 0.98 + PROUD, 0], [0, 0.75, 0]);
  kit
    .add(box(0.41, 0.03, 0.41), HAZARD, [0, 0.75, 0])
    .add(box(0.16, 0.1, 0.18), IRON, [0.12, 1.02, 0])
    .add(box(0.02, 0.035, 0.14), 'accent', [0.2, 1.03, 0])
    .add(box(0.08, 0.18, 0.3), GUNMETAL, [-0.23, 0.86, 0]);
  for (const z of [-0.08, 0.08]) kit.add(cyl(0.02, 0.025, 0.14, 6), SOOT, [-0.25, 1.0, z]);
  for (const z of [-0.205, 0.205]) rivetRow(kit, [-0.15, 0.95, z], [0.15, 0.95, z], 5, GUNMETAL);
  // Missile pods on the shoulders, their tube mouths lit.
  for (const z of [-0.12, 0.12]) {
    plate(kit, 0.22, 0.12, 0.14, IRON, [-0.03, 1.04, z]);
    kit.add(box(0.2, 0.006, 0.12), 'team', [-0.03, 1.1 + PROUD, z]);
    for (const dy of [-0.03, 0.03]) for (const dz of [-0.035, 0.035]) kit.add(box(0.01, 0.035, 0.035), 'accent', [0.085, 1.04 + dy, z + dz]);
  }
  // Kill tally on the right pod, a painted grin under the visor.
  for (let i = 0; i < 5; i++) kit.add(box(0.012, 0.004, 0.05), BONE, [-0.1 + i * 0.03, 1.1 + 2 * PROUD + 0.003, 0.12]);
  for (let i = 0; i < 5; i++) kit.add(box(0.008, 0.025, 0.018), BONE, [0.2 + PROUD, 0.985, -0.06 + i * 0.03]);
  minigunArm(kit, -0.29);
  minigunArm(kit, 0.29);
  soldierLeg(kit, 'thighL', 'shinL', -SOLDIER_LEG.gauge);
  soldierLeg(kit, 'thighR', 'shinR', SOLDIER_LEG.gauge);
  return kit.build(soldierPose);
}

const SPIDER = { hipX: 0.13, hipY: 0.24, hipZ: 0.11, kneeZ: 0.24, kneeY: 0.4, footZ: 0.44, step: 0.3, lift: 0.35, charge: 0.01, chargeHz: 3 };
// Diagonal pairs step together: front-left with back-right, then front-right with back-left.
const SPIDER_LEGS = [['legFL', 1, -1, 0], ['legFR', 1, 1, 0.5], ['legBL', -1, -1, 0.5], ['legBR', -1, 1, 0]] as const;

const saboteurPose: Poser = (s, p) => {
  const w = gaitBlend(s.speed, 1);
  for (const [name, , side, phase] of SPIDER_LEGS) {
    const foot = footOffset(s.odometer, SPIDER.step, phase);
    // Yaw swings the foot along the body; roll lifts it, both away from the leg's own side.
    p[name]!.ry = side * Math.atan2(foot.along, SPIDER.footZ - SPIDER.hipZ) * w;
    p[name]!.rx = -side * SPIDER.lift * foot.lift * w;
  }
  p.hull!.dy = 0.005 * idleBob(s.time, s.phase) * (1 - w);
  p.charge!.dy = SPIDER.charge * Math.sin(2 * Math.PI * SPIDER.chargeHz * s.time);
};

function spiderLeg(kit: Kit, name: string, front: number, side: number): void {
  const x = front * SPIDER.hipX, splay = front * 0.09;
  const hip: Vec3 = [x, SPIDER.hipY, side * SPIDER.hipZ];
  const knee: Vec3 = [x + splay, SPIDER.kneeY, side * SPIDER.kneeZ];
  const foot: Vec3 = [x + splay * 2, 0.015, side * SPIDER.footZ];
  kit.part(name, hip).add(ball(0.035), GUNMETAL, hip);
  strut(kit, hip, knee, 0.022, CHARCOAL);
  kit.add(ball(0.026), IRON, knee).add(box(0.05, 0.02, 0.03), 'accent', [knee[0], knee[1] + 0.025, knee[2]]);
  kit.add(ball(0.03, 0), 'team', [knee[0], knee[1], knee[2] + side * 0.012]);
  strut(kit, knee, foot, 0.016, STEEL);
  kit.add(cyl(0.012, 0.022, 0.03, 5), IRON, foot);
}

export function saboteur(): Model {
  const kit = new Kit();
  plate(kit, 0.4, 0.1, 0.24, CHARCOAL, [0, 0.24, 0]);
  for (const x of [-0.14, -0.2]) kit.add(box(0.035, 0.006, 0.25), 'team', [x, 0.29 + PROUD, 0]);
  // A skull daubed on the abdomen: two eyes and a jaw.
  for (const z of [-0.025, 0.025]) kit.add(box(0.03, 0.006, 0.03), BONE, [0.1, 0.29 + PROUD, z]);
  kit.add(box(0.02, 0.006, 0.06), BONE, [0.06, 0.29 + PROUD, 0]);
  kit
    .add(box(0.41, 0.025, 0.25), HAZARD, [0, 0.2, 0])
    .add(box(0.14, 0.08, 0.16), RUST, [0.24, 0.25, 0])
    .add(box(0.02, 0.025, 0.04), 'accent', [0.315, 0.27, -0.045])
    .add(box(0.02, 0.025, 0.04), 'accent', [0.315, 0.27, 0.045]);
  // Wire cutters under the sensor head.
  for (const z of [-0.035, 0.035]) kit.add(box(0.1, 0.015, 0.02), STEEL, [0.34, 0.2, z], [0, z > 0 ? 0.3 : -0.3, 0]);
  rivetRow(kit, [-0.16, 0.3, -0.125], [0.16, 0.3, -0.125], 5, GUNMETAL);
  rivetRow(kit, [-0.16, 0.3, 0.125], [0.16, 0.3, 0.125], 5, GUNMETAL);
  for (const [name, front, side] of SPIDER_LEGS) spiderLeg(kit, name, front, side);
  // The charge rides loose on the back and bobs.
  kit.part('charge', [-0.04, 0.3, 0]);
  kit
    .add(cyl(0.065, 0.065, 0.2, 8), 'accent', [-0.04, 0.36, 0], ALONG_X)
    .add(box(0.08, 0.06, 0.1), IRON, [0.1, 0.35, 0])
    .add(cyl(0.004, 0.004, 0.18, 4), STEEL, [0.1, 0.47, 0.03])
    .add(ball(0.016, 0), 'accent', [0.1, 0.56, 0.03]);
  for (const x of [-0.1, 0.02]) kit.add(cyl(0.07, 0.07, 0.025, 8), IRON, [x, 0.36, 0], ALONG_X);
  return kit.build(saboteurPose);
}

const HEAVY_RECOIL = { distance: 0.12, recoverS: 0.4 };
const COG_TEETH = 10;

const heavyPose: Poser = (s, p) => {
  p.treadL!.dx = p.treadR!.dx = cleatScroll(s.odometer);
  p.hull!.rz = clamp(s.accel * 0.003, -0.04, 0.04);
  p.turret!.ry = s.aim;
  p.barrel!.dx = -HEAVY_RECOIL.distance * recoil(s.sinceShot, HEAVY_RECOIL.recoverS);
};

// A brass cog on the outer face of each track skirt.
function cog(kit: Kit, at: Vec3, radius: number): void {
  const out = Math.sign(at[2]);
  kit.add(cyl(radius, radius, 0.03, 12), BRASS, at, ALONG_Z).add(cyl(radius * 0.35, radius * 0.35, 0.05, 8), 'accent', [at[0], at[1], at[2] + out * 0.01], ALONG_Z);
  for (let i = 0; i < COG_TEETH; i++) {
    const a = (2 * Math.PI * i) / COG_TEETH;
    kit.add(box(0.05, 0.05, 0.03), BRASS, [at[0] + radius * Math.cos(a), at[1] + radius * Math.sin(a), at[2]], [0, 0, a]);
  }
}

export function heavy(): Model {
  const kit = new Kit();
  tracks(kit, 1.5, 0.3, 0.42, 0.48, IRON);
  for (const z of [-0.645, 0.645]) {
    plate(kit, 1.1, 0.2, 0.03, DARK_IRON, [0, 0.36, z]);
    cog(kit, [0.05, 0.36, z + Math.sign(z) * 0.02], 0.15);
  }
  plate(kit, 1.0, 0.36, 0.66, DARK_IRON, [0, 0.6, 0]);
  kit.add(box(1.01, 0.05, 0.67), HAZARD, [0, 0.46, 0]);
  // Ram prow: a sloped plate with spikes.
  plate(kit, 0.34, 0.1, 0.62, IRON, [0.6, 0.5, 0], [0, 0, -0.6]);
  for (const z of [-0.2, 0, 0.2]) kit.add(cyl(0, 0.04, 0.14, 5), STEEL, [0.8, 0.4, z], [0, 0, -Math.PI / 2]);
  // Hazard stripes on the glacis, set off its slope along the plate's normal.
  for (let i = 0; i < 4; i++) kit.add(box(0.3, 0.012, 0.15), i % 2 ? CHEVRON : HAZARD, [0.632, 0.546, -0.225 + i * 0.15], [0, 0, -0.6]);
  for (let i = 0; i < 7; i++) kit.add(box(0.03, 0.05, 0.03), BONE, [0.74, 0.39, -0.24 + i * 0.08], [0, 0, -0.6]);
  // A team chevron on each front track guard.
  for (const z of [-0.48, 0.48]) for (const side of [-1, 1]) kit.add(box(0.14, 0.008, 0.03), 'team', [0.6, 0.46 + PROUD, z + side * 0.05], [0, side * 0.6, 0]);
  plate(kit, 0.8, 0.28, 0.6, DARK_IRON, [-0.05, 0.92, 0]);
  for (const z of [-0.305, 0.305]) rivetRow(kit, [-0.4, 1.0, z], [0.3, 1.0, z], 7, BRASS);
  // The furnace glows through a grate on the rear deck, seen from the high camera whatever the heading.
  kit.add(box(0.3, 0.02, 0.34), 'accent', [-0.3, 1.065, 0]);
  for (const x of [-0.4, -0.3, -0.2]) kit.add(box(0.025, 0.03, 0.36), IRON, [x, 1.08, 0]);
  for (const z of [-0.2, 0.2]) {
    kit
      .add(cyl(0.06, 0.08, 0.55, 6), SOOT, [-0.42, 1.3, z])
      .add(cyl(0.09, 0.07, 0.05, 6), IRON, [-0.42, 1.6, z]);
  }
  kit.part('turret', [0.1, 1.06, 0]);
  kit.add(cyl(0.28, 0.3, 0.08, 8), IRON, [0.1, 1.1, 0]);
  plate(kit, 0.5, 0.24, 0.46, DARK_IRON, [0.1, 1.26, 0]);
  kit.add(box(0.46, 0.008, 0.1), 'team', [0.1, 1.38 + PROUD, 0.15]);
  for (let i = 0; i < 3; i++) kit.add(box(0.012, 0.08, 0.004), BONE, [0.2 + i * 0.03, 1.26, 0.235 + PROUD]);
  plate(kit, 0.1, 0.2, 0.3, BRASS, [0.38, 1.25, 0]);
  kit
    .add(cyl(0.09, 0.09, 0.04, 8), BRASS, [-0.02, 1.4, 0.08])
    .add(box(0.46, 0.02, 0.06), 'accent', [0.1, 1.385, -0.12])
    .add(box(0.12, 0.08, 0.06), GUNMETAL, [0.18, 1.42, -0.12]);
  rivetRow(kit, [-0.1, 1.34, 0.235], [0.3, 1.34, 0.235], 5, BRASS);
  rivetRow(kit, [-0.1, 1.34, -0.235], [0.3, 1.34, -0.235], 5, BRASS);
  kit.part('barrel', [0.43, 1.25, 0], 'turret');
  kit
    .add(cyl(0.065, 0.075, 0.5, 8), GUNMETAL, [0.66, 1.25, 0], ALONG_X)
    .add(cyl(0.085, 0.085, 0.08, 8), IRON, [0.48, 1.25, 0], ALONG_X)
    .add(cyl(0.08, 0.08, 0.06, 8), 'team', [0.66, 1.25, 0], ALONG_X)
    .add(box(0.1, 0.13, 0.15), IRON, [0.92, 1.25, 0]);
  return kit.build(heavyPose);
}
