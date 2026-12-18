import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ALONG_Z, ball, box, cyl, Kit, rivetRow, type Model, type Vec3 } from './kit';
import { COPPER, GUNMETAL, HAZARD, IRON, PACKED_SAND, PLATE, RUBBER, RUST, SCRAP, SCRAP_DARK, SOOT, STEEL } from './palette';

// Height of the cable's ends above the ground, and how far its middle hangs below them.
const CABLE_HEIGHT = 0.5;
const CABLE_SAG = 0.2;
const CABLE_RADIUS = 0.085;
const CABLE_SEGMENTS = 32;
const CABLE_SIDES = 8;
const ARCH_SEGMENTS = 3;
const SQUARE = [0, Math.PI / 4, 0] as const;
const DOOR_TILT = [0.3, 0.6, -0.25] as const;

// A square frustum whose sides are axis-aligned once turned by SQUARE.
const frustum = (topHalf: number, bottomHalf: number, h: number): THREE.BufferGeometry => cyl(topHalf * Math.SQRT2, bottomHalf * Math.SQRT2, h, 4);

// Gothic pointed arch standing on the x axis, facing +Z.
function arch(width: number, height: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const shape = new THREE.Shape()
    .moveTo(-w, 0).lineTo(w, 0).lineTo(w, height)
    .quadraticCurveTo(w, height + rise * 0.6, 0, height + rise)
    .quadraticCurveTo(-w, height + rise * 0.6, -w, height)
    .closePath();
  return new THREE.ShapeGeometry(shape, ARCH_SEGMENTS);
}

// The camera looks from +Z, so the portal and the lit windows face +Z; +X and the back only get fins and buttresses.
// A cathedral of a machine: nave, then a lantern tower lit from within, then a spire.
export function mainframe(): Model {
  const NAVE_TOP = 3.2, LANTERN_TOP = 4.75, SPIRE_TOP = 6.15;
  const kit = new Kit()
    .add(box(3, 0.2, 3), IRON, [0, 0.1, 0])
    .add(box(2.7, 0.2, 2.7), GUNMETAL, [0, 0.3, 0])
    .add(box(2.1, NAVE_TOP - 0.4, 2.1), GUNMETAL, [0, 0.4 + (NAVE_TOP - 0.4) / 2, 0])
    .add(box(2.3, 0.14, 2.3), IRON, [0, NAVE_TOP + 0.07, 0])
    // Lantern tower: a dark core behind tall slits of light on every face.
    .add(frustum(0.72, 1.0, 0.3), STEEL, [0, NAVE_TOP + 0.29, 0], SQUARE)
    .add(box(1.3, LANTERN_TOP - NAVE_TOP - 0.44, 1.3), GUNMETAL, [0, (NAVE_TOP + 0.44 + LANTERN_TOP) / 2, 0])
    .add(box(1.5, 0.12, 1.5), IRON, [0, LANTERN_TOP + 0.06, 0])
    .add(frustum(0.1, 0.72, SPIRE_TOP - LANTERN_TOP - 0.12), STEEL, [0, (LANTERN_TOP + 0.12 + SPIRE_TOP) / 2, 0], SQUARE)
    .add(arch(0.8, 0.85, 0.45), SOOT, [0, 0.4, 1.055])
    .add(box(0.96, 0.06, 0.06), IRON, [0, 0.43, 1.08]);
  for (const side of [-1, 1]) {
    for (const t of [-0.36, 0, 0.36]) {
      kit
        .add(box(0.12, 0.95, 0.02), 'accent', [t, (NAVE_TOP + LANTERN_TOP) / 2 + 0.2, side * 0.66])
        .add(box(0.02, 0.95, 0.12), 'accent', [side * 0.66, (NAVE_TOP + LANTERN_TOP) / 2 + 0.2, t]);
    }
    // Pinnacles on the lantern's corners.
    for (const z of [-1, 1]) kit.add(cyl(0, 0.09, 0.55, 4), IRON, [side * 0.7, LANTERN_TOP + 0.39, z * 0.7], SQUARE);
  }
  for (const x of [-1.2, 1.2]) {
    for (const z of [-1.2, 1.2]) {
      kit
        .add(frustum(0.15, 0.27, 3.5), IRON, [x, 2.15, z], SQUARE)
        .add(box(0.4, 0.08, 0.4), STEEL, [x, 3.9, z])
        .add(cyl(0, 0.18, 0.75, 4), IRON, [x, 4.3, z], SQUARE)
        .add(box(0.06, 0.16, 0.06), 'accent', [x, 4.72, z])
        // Flying buttress from the pylon up to the lantern.
        .add(box(0.09, 0.09, 0.95), STEEL, [x * 0.74, 3.75, z * 0.74], [Math.sign(z) * 0.45, Math.sign(x * z) * (Math.PI / 4), 0]);
    }
  }
  for (const [x, z, w, d] of [[0, 1.5, 3, 0.06], [0, -1.5, 3, 0.06], [1.5, 0, 0.06, 3], [-1.5, 0, 0.06, 3]] as const) kit.add(box(w + 0.01, 0.07, d + 0.01), HAZARD, [x, 0.17, z]);
  // Buttresses on every face, leaning against the nave.
  for (const s of [-0.45, 0.45]) {
    for (const side of [-1, 1]) {
      kit
        .add(box(0.16, 2.7, 0.32), STEEL, [s, 1.7, side * 1.15], [side * -0.07, 0, 0])
        .add(box(0.32, 2.7, 0.16), STEEL, [side * 1.15, 1.7, s], [0, 0, side * 0.07]);
    }
  }
  // Two lancet windows full of indicator lights, the server racks behind the facade.
  for (const x of [-0.75, 0.75]) {
    kit.add(arch(0.42, 1.9, 0.32), SOOT, [x, 0.8, 1.055]);
    for (let row = 0; row < 9; row++) {
      for (const dx of [-0.09, 0.09]) kit.add(box(0.11, 0.06, 0.03), 'accent', [x + dx, 0.93 + row * 0.2, 1.065]);
    }
  }
  // Rose window over the portal.
  kit.add(cyl(0.36, 0.36, 0.02, 12), SOOT, [0, 2.3, 1.06], ALONG_Z);
  kit.add(cyl(0.12, 0.12, 0.03, 8), 'accent', [0, 2.3, 1.07], ALONG_Z);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI;
    kit.add(box(0.07, 0.12, 0.03), 'accent', [Math.cos(a) * 0.25, 2.3 + Math.sin(a) * 0.25, 1.07], [0, 0, a - Math.PI / 2]);
  }
  // Cooling fins on the flanks and the back.
  for (let i = 0; i < 6; i++) {
    const t = -0.65 + i * 0.26;
    kit
      .add(box(0.12, 2.1, 0.04), COPPER, [-1.11, 1.8, t])
      .add(box(0.12, 2.1, 0.04), COPPER, [1.11, 1.8, t])
      .add(box(0.04, 2.1, 0.12), COPPER, [t, 1.8, -1.11]);
  }
  // Where the socket's cables plug in, on the flank facing it.
  kit.add(box(0.3, 0.5, 0.9), IRON, [1.2, 0.6, 0]);
  for (const z of [-0.26, 0, 0.26]) kit.add(cyl(0.1, 0.1, 0.12, 8), COPPER, [1.38, 0.55, z], [0, 0, Math.PI / 2]);
  // Riveted plinth and eaves, and conduits running down the front corners into the ground.
  rivetRow(kit, [-1.35, 0.42, 1.36], [1.35, 0.42, 1.36], 14, STEEL);
  rivetRow(kit, [-1.05, NAVE_TOP + 0.07, 1.16], [1.05, NAVE_TOP + 0.07, 1.16], 11, STEEL);
  for (const x of [-1.0, 1.0]) {
    kit.add(cyl(0.05, 0.05, 2.8, 6), COPPER, [x, 1.8, 1.11]);
    for (const y of [0.7, 1.6, 2.5, 3.1]) kit.add(box(0.14, 0.05, 0.08), IRON, [x, y, 1.11]);
  }
  return kit.build();
}

// The Sacred Relay: the old ground socket raised on a 2×2 pad, a glowing core where the pipeline starts.
export function socket(): Model {
  const kit = new Kit()
    .add(box(1.9, 0.14, 1.9), IRON, [0, 0.07, 0])
    .add(box(1.6, 0.1, 1.6), GUNMETAL, [0, 0.19, 0])
    .add(cyl(0.5, 0.62, 0.3, 8), STEEL, [0, 0.39, 0])
    .add(cyl(0.22, 0.3, 0.9, 8), GUNMETAL, [0, 0.99, 0])
    .add(cyl(0.18, 0.18, 0.5, 8), 'accent', [0, 1.6, 0])
    .add(cyl(0.3, 0.3, 0.06, 8), IRON, [0, 1.88, 0])
    .add(cyl(0.04, 0.04, 0.5, 6), COPPER, [0, 2.15, 0]);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    kit.add(box(0.12, 0.7, 0.12), STEEL, [x * 0.78, 0.5, z * 0.78]).add(box(0.1, 0.08, 0.1), 'accent', [x * 0.78, 0.9, z * 0.78]);
  }
  for (const [x, z, w, d] of [[0, 0.92, 1.9, 0.06], [0, -0.92, 1.9, 0.06], [0.92, 0, 0.06, 1.9], [-0.92, 0, 0.06, 1.9]] as const) kit.add(box(w, 0.04, d), HAZARD, [x, 0.16, z]);
  kit.add(box(0.5, 0.36, 0.3), RUST, [0, 0.5, 0.62]).add(cyl(0.1, 0.12, 0.2, 8), RUBBER, [0, 0.5, 0.82], ALONG_Z);
  rivetRow(kit, [-0.7, 0.25, 0.81], [0.7, 0.25, 0.81], 6, IRON);
  return kit.build();
}

type Placed = readonly [THREE.BufferGeometry, Vec3, Vec3?];

// Several pieces of one paint, merged so they can be turned and placed as one object.
function merged(...pieces: Placed[]): THREE.BufferGeometry {
  return mergeGeometries(pieces.map(([g, at, rotation]) => {
    if (rotation) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rotation)));
    return g.translate(...at);
  }))!;
}

// An I-beam along X.
const iBeam = (length: number): THREE.BufferGeometry =>
  merged([box(length, 0.1, 0.02), [0, 0, 0]], [box(length, 0.02, 0.08), [0, 0.05, 0]], [box(length, 0.02, 0.08), [0, -0.05, 0]]);

const GEAR_TEETH = 8;
// A cog lying flat, its axle on Y.
export function gear(radius: number): THREE.BufferGeometry {
  const teeth: Placed[] = Array.from({ length: GEAR_TEETH }, (_, i) => {
    const a = (2 * Math.PI * i) / GEAR_TEETH;
    return [box(0.05, 0.04, 0.05), [radius * Math.cos(a), 0, radius * Math.sin(a)], [0, -a, 0]];
  });
  return merged([cyl(radius, radius, 0.04, 10), [0, 0, 0]], [cyl(radius * 0.3, radius * 0.3, 0.06, 6), [0, 0, 0]], ...teeth);
}

// Packed sand and a low layer of scrap, the part that stays until the deposit is empty.
function heapBase(kit: Kit): void {
  kit
    .add(cyl(0.4, 0.53, 0.1, 10), PACKED_SAND, [0, 0.05, 0])
    .add(cyl(0.3, 0.46, 0.1, 9), SCRAP_DARK, [0.02, 0.14, 0])
    .add(gear(0.13), RUST, [-0.3, 0.17, 0.22], [0.3, 0, 0.25])
    .add(cyl(0.035, 0.035, 0.6, 6), STEEL, [0.08, 0.16, -0.34], [0, 0.4, Math.PI / 2])
    .add(box(0.34, 0.03, 0.24), PLATE, [0.28, 0.18, 0.12], [0.1, 0.5, 0.15])
    .add(box(0.26, 0.03, 0.2), SCRAP, [-0.2, 0.17, -0.24], [-0.15, 0.9, 0.1]);
}

// A car wreck on top of the heap.
function carcassHeap(kit: Kit): void {
  kit.part('mid', [0, 0, 0]);
  kit
    .add(box(0.62, 0.18, 0.34), SCRAP, [0.04, 0.3, 0], [0.12, 0.35, 0.1])
    .add(cyl(0.11, 0.11, 0.08, 10), RUBBER, [0.28, 0.24, 0.22], [Math.PI / 2, 0, 0.1])
    .add(cyl(0.05, 0.05, 0.1, 6), STEEL, [0.28, 0.24, 0.22], [Math.PI / 2, 0, 0.1])
    .add(box(0.5, 0.3, 0.05), SCRAP, [-0.12, 0.38, -0.2], DOOR_TILT)
    .add(box(0.3, 0.12, 0.06).translate(0.04, 0.06, 0), SOOT, [-0.12, 0.38, -0.2], DOOR_TILT);
  kit.part('top', [0, 0, 0]);
  kit
    .add(box(0.34, 0.14, 0.3), SCRAP_DARK, [0.0, 0.48, 0.02], [0.1, 0.35, 0.18])
    .add(box(0.3, 0.1, 0.31), SOOT, [0.02, 0.47, 0.02], [0.1, 0.35, 0.18])
    .add(box(0.36, 0.03, 0.26), PLATE, [-0.08, 0.6, -0.06], [-0.4, -0.6, 0.15])
    .add(cyl(0.025, 0.025, 0.46, 4), RUST, [0.15, 0.62, -0.05], [0.5, 0, 0.9]);
}

// Crossed girders and a standing cog.
function girderHeap(kit: Kit): void {
  kit.part('mid', [0, 0, 0]);
  kit
    .add(iBeam(0.9), RUST, [0, 0.27, 0.04], [0, 0.5, 0.12])
    .add(iBeam(0.7), RUST, [0.02, 0.33, -0.06], [0.1, -0.7, -0.1])
    .add(box(0.4, 0.03, 0.3), PLATE, [-0.16, 0.3, 0.16], [0.2, 0.3, 0.3])
    .add(box(0.3, 0.06, 0.2), SCRAP, [0.2, 0.28, -0.18], [0.1, 0.9, 0.1]);
  kit.part('top', [0, 0, 0]);
  kit
    .add(iBeam(0.7), SCRAP, [0.05, 0.5, 0.02], [0.2, 0.1, 0.7])
    .add(gear(0.16), STEEL, [-0.14, 0.52, -0.1], [Math.PI / 2 - 0.3, 0.4, 0])
    .add(box(0.24, 0.03, 0.2), PLATE, [0.18, 0.46, 0.18], [-0.3, 0.4, -0.4]);
}

// A burst tank lying on its side, with a valve wheel.
function tankHeap(kit: Kit): void {
  kit.part('mid', [0, 0, 0]);
  kit.add(cyl(0.19, 0.19, 0.72, 12), SCRAP, [0, 0.36, 0], [0.15, 0.3, Math.PI / 2]);
  for (const x of [-0.22, 0.22]) kit.add(cyl(0.2, 0.2, 0.04, 12), IRON, [x * Math.cos(0.3), 0.36 + x * 0.15, -x * Math.sin(0.3)], [0.15, 0.3, Math.PI / 2]);
  kit.add(box(0.28, 0.03, 0.2), PLATE, [0.26, 0.22, 0.24], [0.2, -0.3, 0.2]);
  kit.part('top', [0, 0, 0]);
  kit
    .add(cyl(0.05, 0.05, 0.14, 6), STEEL, [0.04, 0.6, 0.02])
    .add(cyl(0.09, 0.09, 0.02, 8), RUST, [0.04, 0.68, 0.02])
    .add(box(0.36, 0.03, 0.26), STEEL, [-0.14, 0.56, -0.04], [-0.5, -0.6, 0.6])
    .add(ball(0.06, 0), SOOT, [0.18, 0.58, 0.08]);
}

const HEAPS = [carcassHeap, girderHeap, tankHeap];

// Bright rust and pale plates on packed sand, so a deposit stands out from the sand and from the brown decor debris; mid and top are shown while it is full enough.
export function depositVariants(): Model[] {
  return HEAPS.map((heap) => {
    const kit = new Kit();
    heapBase(kit);
    heap(kit);
    return kit.build();
  });
}

export function deposit(): Model {
  return depositVariants()[0]!;
}

const GLINTS = 26;
const GLINT_SIZE = 0.05;
// Above this height a flake sits on the top tier, below it on the mid tier.
const GLINT_TOP = 0.45;

// Metal flakes strewn over the heap, each with its own twinkle phase in the `phase` attribute; a flake shows only while its tier does.
export function depositGlints(variant: number, tier: number): THREE.BufferGeometry {
  const flakes: THREE.BufferGeometry[] = [];
  for (let i = 0; i < GLINTS; i++) {
    // Golden-angle spiral: even flakes on the sand mound (radius 0.53 at the ground, 0.4 at 0.1 m high), odd ones on the heap.
    const t = (i * 0.618) % 1;
    const a = i * 2.39996 + variant * 1.1;
    const onMound = i % 2 === 0;
    const r = onMound ? 0.41 + 0.11 * t : 0.06 + 0.2 * t;
    const y = onMound ? 0.1 * (0.53 - r) / 0.13 + 0.015 : 0.62 - r;
    const flakeTier = onMound ? 1 : y > GLINT_TOP ? 3 : 2;
    if (flakeTier > tier) continue;
    const flake = new THREE.OctahedronGeometry(GLINT_SIZE, 0).toNonIndexed();
    flake.deleteAttribute('uv');
    flake.translate(Math.cos(a) * r, y, Math.sin(a) * r);
    const n = flake.getAttribute('position').count;
    flake.setAttribute('phase', new THREE.BufferAttribute(new Float32Array(n).fill((i * 2.7) % (2 * Math.PI)), 1));
    flakes.push(flake);
  }
  const result = mergeGeometries(flakes)!;
  for (const f of flakes) f.dispose();
  return result;
}

// A sagging tube one metre long along +X; EntityLayer stretches it between the mainframe and the socket.
export function buildCable(): THREE.BufferGeometry {
  const curve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, CABLE_HEIGHT, 0),
    new THREE.Vector3(0.5, CABLE_HEIGHT - 2 * CABLE_SAG, 0),
    new THREE.Vector3(1, CABLE_HEIGHT, 0),
  );
  return new THREE.TubeGeometry(curve, CABLE_SEGMENTS, CABLE_RADIUS, CABLE_SIDES, false);
}
