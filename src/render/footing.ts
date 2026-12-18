import * as THREE from 'three';

// Sand banked against a building's walls, and the trodden ground around it, so a building reads as set into the ground.
// Both sit around an n×n footprint centred on the origin.

// Albedo near the mean of the ground's sand tile, so under the same light the bank blends into it.
const SAND_GROUND = 0xbca088;
const SAND_CREST = 0xc4a88f;
// Damp and shaded where it meets the wall.
const SAND_WALL = 0x86705a;
const SCAR = 0x5a4430;
const INSET = 0.05;
const SCAR_LIFT = 0.012;

// jitter: how ragged the ring's distance is; heave: how uneven its height, so the sand drifts higher against some walls.
interface Ring { d: number; y: number; jitter: number; heave?: number; color: number; alpha: number }

export function bankSize(n: number): { height: number; width: number } {
  return { height: 0.2 + 0.03 * n, width: 0.45 + 0.08 * n };
}

// Points around the square of half-size `half` pushed out by `d`: straight along the sides, round at the corners.
function outline(n: number): { x: number; z: number; nx: number; nz: number; s: number }[] {
  const half = n / 2 - INSET, steps = Math.max(2, n * 2), arc = 4, out = [];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
  for (let c = 0; c < 4; c++) {
    const [cx, cz] = corners[c]!;
    const start = (c * Math.PI) / 2;
    for (let i = 0; i <= arc; i++) {
      const a = start + (i / arc) * (Math.PI / 2);
      out.push({ x: cx * half, z: cz * half, nx: Math.cos(a), nz: Math.sin(a), s: 0 });
    }
    const [nx, nz] = corners[(c + 1) % 4]!;
    const nAngle = start + Math.PI / 2;
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      out.push({ x: (cx + (nx - cx) * t) * half, z: (cz + (nz - cz) * t) * half, nx: Math.cos(nAngle), nz: Math.sin(nAngle), s: 0 });
    }
  }
  out.forEach((p, i) => (p.s = i));
  return out;
}

// Deterministic wobble so the outer edge is ragged, not a drawn rectangle.
const wobble = (i: number, n: number): number => 0.5 + 0.3 * Math.sin(i * 2.17 + n) + 0.2 * Math.sin(i * 5.3 + n * 1.7);

function ringMesh(n: number, rings: readonly Ring[]): THREE.BufferGeometry {
  const pts = outline(n), count = pts.length;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  for (const r of rings) {
    c.set(r.color);
    pts.forEach((p, i) => {
      const d = r.d * (1 - r.jitter + 2 * r.jitter * wobble(i, n));
      const heave = r.heave ?? 0;
      pos.push(p.x + p.nx * d, r.y * (1 - heave + 2 * heave * wobble(i + 7, n * 3)), p.z + p.nz * d);
      col.push(c.r, c.g, c.b, r.alpha);
    });
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < count; i++) {
      const a = r * count + i, b = r * count + ((i + 1) % count), a2 = a + count, b2 = b + count;
      idx.push(a, b, a2, b, b2, a2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function bankGeometry(n: number): THREE.BufferGeometry {
  const { height: h, width: w } = bankSize(n);
  return ringMesh(n, [
    { d: 0, y: h, jitter: 0, heave: 0.35, color: SAND_WALL, alpha: 1 },
    { d: 0.15 * w, y: 0.95 * h, jitter: 0.15, heave: 0.35, color: SAND_CREST, alpha: 1 },
    { d: 0.5 * w, y: 0.45 * h, jitter: 0.25, heave: 0.25, color: SAND_GROUND, alpha: 0.9 },
    // Faded out on the ground, so the bank leaves no seam where it meets the sand.
    { d: w, y: 0, jitter: 0.35, color: SAND_GROUND, alpha: 0 },
  ]);
}

export function scarGeometry(n: number): THREE.BufferGeometry {
  const { width: w } = bankSize(n);
  return ringMesh(n, [
    { d: 0, y: SCAR_LIFT, jitter: 0, color: SCAR, alpha: 0.6 },
    { d: 1.1 * w, y: SCAR_LIFT, jitter: 0.3, color: SCAR, alpha: 0.4 },
    { d: 2.8 * w, y: SCAR_LIFT, jitter: 0.45, color: SCAR, alpha: 0 },
  ]);
}

export const bankMaterial = (): THREE.Material => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true, depthWrite: false });
export const scarMaterial = (): THREE.Material => new THREE.MeshBasicMaterial({
  vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
});

const DRIFT_STEPS = 3;
// Under a cell at its widest, so a drift never reaches past the cells next to its wall.
const DRIFT_WIDTH = 0.75;
const DRIFT_REACH = 1;
// The same slope as a building's bank, by distance from the wall as a share of the drift's width.
const DRIFT_PROFILE: readonly { t: number; y: number; color: number; alpha: number }[] = [
  { t: 0, y: 1, color: SAND_WALL, alpha: 1 },
  { t: 0.18, y: 0.92, color: SAND_CREST, alpha: 1 },
  { t: 0.55, y: 0.42, color: SAND_GROUND, alpha: 0.9 },
  { t: 1, y: 0, color: SAND_GROUND, alpha: 0 },
];

// Sand drifted against walls of any outline: the bank of a building, for the ruins.
// bankAt: how high the sand stands against that cell's walls, 0 where there is no wall.
export function driftGeometry(size: number, bankAt: (cx: number, cy: number) => number): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const stride = size * DRIFT_STEPS + 1, vertices = new Map<number, number>();
  const low = new THREE.Color(), high = new THREE.Color();
  const solid = (cx: number, cy: number): number => (cx < 0 || cy < 0 || cx >= size || cy >= size ? 0 : bankAt(cx, cy));
  const noise = (x: number, z: number): number => 0.5 + 0.3 * Math.sin(x * 2.17 + z * 1.31) + 0.2 * Math.sin(x * 5.3 - z * 3.7);
  const vertex = (gx: number, gy: number): number => {
    const key = gy * stride + gx;
    let v = vertices.get(key);
    if (v !== undefined) return v;
    const x = gx / DRIFT_STEPS, z = gy / DRIFT_STEPS;
    let d = Infinity, bank = 0;
    for (let cy = Math.floor(z) - DRIFT_REACH; cy <= Math.floor(z) + DRIFT_REACH; cy++) {
      for (let cx = Math.floor(x) - DRIFT_REACH; cx <= Math.floor(x) + DRIFT_REACH; cx++) {
        const h = solid(cx, cy);
        if (!h) continue;
        const dc = Math.hypot(Math.max(cx - x, 0, x - cx - 1), Math.max(cy - z, 0, z - cy - 1));
        if (dc < d - 1e-6 || (dc < d + 1e-6 && h > bank)) { d = dc; bank = h; }
      }
    }
    // Ragged reach and uneven height, so the drift is no drawn outline of the walls.
    const t = Math.min(1, d / (DRIFT_WIDTH * (0.7 + 0.6 * noise(x, z))));
    const k = Math.max(1, DRIFT_PROFILE.findIndex((p) => p.t >= t)), a = DRIFT_PROFILE[k - 1]!, b = DRIFT_PROFILE[k]!;
    const f = (t - a.t) / (b.t - a.t);
    low.set(a.color).lerp(high.set(b.color), f);
    v = pos.length / 3;
    pos.push(x, bank * (a.y + (b.y - a.y) * f) * (0.7 + 0.6 * noise(z + 7, x * 3)), z);
    col.push(low.r, low.g, low.b, a.alpha + (b.alpha - a.alpha) * f);
    vertices.set(key, v);
    return v;
  };
  const near = (cx: number, cy: number): boolean => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (solid(cx + dx, cy + dy)) return true;
    return false;
  };
  for (let cy = 0; cy < size; cy++) {
    for (let cx = 0; cx < size; cx++) {
      if (solid(cx, cy) || !near(cx, cy)) continue;
      for (let j = 0; j < DRIFT_STEPS; j++) {
        for (let i = 0; i < DRIFT_STEPS; i++) {
          const gx = cx * DRIFT_STEPS + i, gy = cy * DRIFT_STEPS + j;
          const a = vertex(gx, gy), b = vertex(gx + 1, gy), c = vertex(gx + 1, gy + 1), d = vertex(gx, gy + 1);
          // Past the drift's foot: nothing to draw.
          if (col[a * 4 + 3]! + col[b * 4 + 3]! + col[c * 4 + 3]! + col[d * 4 + 3]! > 0) idx.push(a, d, b, b, d, c);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
