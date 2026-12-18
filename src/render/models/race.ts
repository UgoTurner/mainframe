import * as THREE from 'three';
import { ALONG_X, ALONG_Z, ball, box, cyl, Kit, type Model, type Paint } from './kit';
import { GLASS, GUNMETAL, IRON, RUST, SOOT, STEEL, STONE, STONE_DARK, STONE_LIGHT } from './palette';

const SQUARE = [0, Math.PI / 4, 0] as const;
// A square frustum, axis-aligned once turned by SQUARE.
const frustum = (topHalf: number, bottomHalf: number, h: number): THREE.BufferGeometry => cyl(topHalf * Math.SQRT2, bottomHalf * Math.SQRT2, h, 4);
const SIDES = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2] as const;

interface Slope { y0: number; y1: number; h0: number; h1: number }
const halfAt = (s: Slope, y: number): number => s.h0 + ((s.h1 - s.h0) * (y - s.y0)) / (s.y1 - s.y0);

// A piece modelled facing +Z, laid flat on each of the four sloped faces at height y, u metres along the face.
function onFaces(kit: Kit, s: Slope, make: () => THREE.BufferGeometry, paint: Paint, y: number, u = 0, proud = 0): void {
  const tilt = Math.atan((s.h0 - s.h1) / (s.y1 - s.y0)), d = halfAt(s, y) + proud;
  for (const a of SIDES) {
    const g = make().rotateX(-tilt);
    kit.add(g, paint, [Math.sin(a) * d + Math.cos(a) * u, y, Math.cos(a) * d - Math.sin(a) * u], [0, a, 0]);
  }
}

export const CRYSTAL_SPIN = 0.25;
// Modelled in flight; asleep, the ship sits SHIP_LIFT lower, on its thrusters.
export const SHIP_LIFT = 2;
const KEEL_Y = 2.2;
export const RISE_S = 4;
// Once awake it rides its hover field: a slow rise and fall of a few decimetres.
const BOB = { height: 0.25, rate: 0.9 };

// It hovers a moment, then its engines light and it climbs out of sight.
export const HOVER_S = 1.2;
export const IGNITE_S = RISE_S + HOVER_S;
const LAUNCH = { accel: 7, ceiling: 400 };
// Seconds after waking by which it has left any shot framing its pad.
export const GONE_S = IGNITE_S + 4.2;
// Where the engines blow from, on the ship part: the four thruster bells, then the keel ring.
export const NOZZLES: readonly { x: number; y: number; z: number; radius: number }[] = [
  ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => ({ x: sx * 4.5, y: 2.3, z: sz * 4.5, radius: 0.85 }))),
  { x: 0, y: KEEL_Y - 0.1, z: 0, radius: 1.05 },
];

// How far above its resting place the ship floats, `awake` seconds after it woke, or null while it sleeps.
export function shipLift(awake: number | null, time: number): number {
  if (awake === null || awake <= 0) return 0;
  const t = Math.min(1, awake / RISE_S), rise = t * t * (3 - 2 * t);
  const burn = Math.max(0, awake - IGNITE_S);
  return rise * (SHIP_LIFT + BOB.height * Math.sin(BOB.rate * time)) + Math.min(LAUNCH.ceiling, 0.5 * LAUNCH.accel * burn * burn);
}

// Engine power from 0 to 1: the burners spool up just before the ship leaves its hover.
export function shipThrust(awake: number | null): number {
  if (awake === null) return 0;
  const t = Math.min(1, Math.max(0, (awake - (IGNITE_S - 0.9)) / 1.2));
  return t * t * (3 - 2 * t);
}

// An ancient stone ark, a relic grounded on its landing pad: a keel below, four thrusters, two fins, its crystal on top.
// It sleeps, dark, until a line reaches it: then it lights in the uploader's colour, lifts off its pad and flies away (see shipLift).
export function mothership(): Model {
  const upper: Slope = { y0: 5.5, y1: 12.5, h0: 4.4, h1: 2.4 };
  const kit = new Kit()
    // The landing pad: the 12×12 the pipelines dock on, a docking port lit on each side.
    .add(box(11.8, 0.3, 11.8), STONE_DARK, [0, 0.15, 0])
    .add(cyl(5.2, 5.5, 0.25, 8), GUNMETAL, [0, 0.42, 0], [0, Math.PI / 8, 0])
    .add(cyl(2.6, 2.6, 0.06, 16), 'accent', [0, 0.56, 0]);
  for (const a of SIDES) {
    const dx = Math.sin(a), dz = Math.cos(a);
    kit
      .add(box(1.8, 0.9, 0.9), STONE, [dx * 5.4, 0.75, dz * 5.4], [0, a, 0])
      .add(box(1.2, 0.4, 0.08), 'accent', [dx * 5.86, 0.8, dz * 5.86], [0, a, 0]);
  }

  kit.part('ship', [0, 0, 0])
    // Keel: an inverted frustum under the hull, its engine ring at the tip.
    .add(frustum(4.6, 1.2, 5 - KEEL_Y), STONE_DARK, [0, (5 + KEEL_Y) / 2, 0], SQUARE)
    .add(cyl(1.1, 1.1, 0.1, 12), 'accent', [0, KEEL_Y - 0.05, 0])
    .add(frustum(4.75, 4.75, 0.5), STONE_LIGHT, [0, 5.25, 0], SQUARE)
    .add(frustum(upper.h1, upper.h0, upper.y1 - upper.y0), STONE, [0, (upper.y0 + upper.y1) / 2, 0], SQUARE)
    // A band of windows round the hull, and a ledge above it.
    .add(frustum(halfAt(upper, 6.45) + 0.04, halfAt(upper, 6.15) + 0.04, 0.3), 'accent', [0, 6.3, 0], SQUARE)
    .add(frustum(halfAt(upper, 9.65) + 0.12, halfAt(upper, 9.35) + 0.12, 0.3), STONE_DARK, [0, 9.5, 0], SQUARE);
  onFaces(kit, upper, () => box(1.4, 2.2, 0.14), STONE_LIGHT, 8, 0, 0.05);
  onFaces(kit, upper, () => box(0.4, 0.4, 0.08), 'accent', 8, 0, 0.14);
  for (const u of [-1.6, -1, 1, 1.6]) {
    onFaces(kit, upper, () => box(0.36, 5.2, 0.1), SOOT, 9, u, 0.02);
    onFaces(kit, upper, () => box(0.1, 4.6, 0.08), 'accent', 9, u, 0.08);
  }
  for (const [u, y] of [[-2.6, 7.4], [2.2, 7.6], [0.9, 10.8]] as const) onFaces(kit, upper, () => box(0.08, 1.3, 0.04), RUST, y, u, 0.03);

  // Four thrusters on the corners, their bells pointing at the ground.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 4.5, z = sz * 4.5;
    kit
      .add(cyl(0.85, 0.85, 3.6, 8), STONE_LIGHT, [x, 5, z])
      .add(cyl(0.88, 0.88, 0.3, 8), STONE_DARK, [x, 6.2, z])
      .add(cyl(0.15, 0.85, 1.4, 8), STONE, [x, 7.5, z])
      .add(cyl(0.6, 1, 0.9, 8), SOOT, [x, 2.75, z])
      .add(cyl(0.9, 0.9, 0.06, 8), 'accent', [x, 2.3, z])
      .add(box(0.1, 1.8, 0.3), 'accent', [x + sx * 0.84, 5, z])
      .add(box(1.6, 0.6, 0.6), STONE_DARK, [sx * 3.7, 5.2, sz * 3.7], [0, sx * sz > 0 ? -Math.PI / 4 : Math.PI / 4, 0]);
  }
  // Two fins swept up from the flanks.
  for (const sx of [-1, 1]) {
    kit
      .add(box(2.2, 0.3, 2.2), STONE, [sx * 4.75, 7.6, 0], [0, 0, sx * 0.45])
      .add(box(2, 0.08, 0.12), 'accent', [sx * 4.8, 7.8, 1.08], [0, 0, sx * 0.45])
      .add(box(2, 0.08, 0.12), 'accent', [sx * 4.8, 7.8, -1.08], [0, 0, sx * 0.45]);
  }

  // The cleft on top: two walls holding the crystal, a lintel behind it.
  for (const sx of [-1, 1]) {
    kit
      .add(box(0.7, 4, 3.4), STONE_LIGHT, [sx * 1.75, 14.4, 0])
      .add(box(0.08, 2.4, 0.2), 'accent', [sx * 2.12, 14.5, 0]);
  }
  kit.add(box(4.2, 0.5, 0.7), STONE_DARK, [0, 16.6, -1.4]);

  // The crystal: a lit core inside a glass shell, turning slowly.
  kit.part('crystal', [0, 15.5, 0], 'ship')
    .add(cyl(1, 0, 1, 6), 'accent', [0, 13, 0])
    .add(cyl(1, 1, 4.4, 6), 'accent', [0, 15.7, 0])
    .add(cyl(0, 1, 2.2, 6), 'accent', [0, 19, 0]);
  kit.part('glass', [0, 15.5, 0], 'crystal')
    .add(cyl(1.3, 0.05, 1.1, 6), GLASS, [0, 12.95, 0])
    .add(cyl(1.3, 1.3, 4.4, 6), GLASS, [0, 15.7, 0])
    .add(cyl(0.05, 1.3, 2.4, 6), GLASS, [0, 19.1, 0]);
  return kit.build();
}

const PIPE_Y = 0.3;
// Arms toward +X, -X, +Z and -Z, in the order of PIPE_ARMS; the renderer hides those with nothing to join.
export const PIPE_ARMS = ['armE', 'armW', 'armS', 'armN'] as const;

// A glass duct: a junction globe over a small cradle, and one arm per side reaching the cell's edge.
// Glass parts ('glass' and the arms) are drawn translucent, their accent cores carry the owner's flow.
export function pipeline(): Model {
  const kit = new Kit()
    .add(box(0.5, 0.06, 0.5), IRON, [0, 0.03, 0])
    .add(cyl(0.1, 0.16, 0.12, 6), GUNMETAL, [0, 0.1, 0])
    .add(ball(0.13, 1), 'accent', [0, PIPE_Y, 0]);
  kit.part('glass', [0, PIPE_Y, 0]).add(ball(0.26, 1), GLASS, [0, PIPE_Y, 0]);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
  PIPE_ARMS.forEach((name, i) => {
    const [dx, dz] = dirs[i]!, along = dx !== 0 ? ALONG_X : ALONG_Z;
    kit.part(name, [0, PIPE_Y, 0])
      .add(cyl(0.19, 0.19, 0.5, 10), GLASS, [dx * 0.25, PIPE_Y, dz * 0.25], along)
      .add(cyl(0.22, 0.22, 0.05, 10), STEEL, [dx * 0.475, PIPE_Y, dz * 0.475], along)
      .add(cyl(0.08, 0.08, 0.5, 6), 'accent', [dx * 0.25, PIPE_Y, dz * 0.25], along);
  });
  return kit.build();
}
