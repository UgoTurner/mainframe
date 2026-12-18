import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nextRandom } from '../sim/rng';
import type { GameMap } from '../sim/types';
import { CRATER_RADIUS, GUTTED_MIN_CELLS, type Clutter, type DecorPlan, type Plant, type Prop, type RuinCell, type Track } from './decor';
import { bankMaterial, driftGeometry } from './footing';
import { ball, box, cyl } from './models/kit';
import { buildModel } from './models/index';
import { BONE } from './models/palette';
import { createLavaFields } from './volcanic';
import { createPonds } from './water';

const GROUND_MARGIN = 200;
const GROUND_STEP = 8;
// The tile carries the colour; the vertex colour only shades it.
const SAND = 0xffffff;
const SAND_TILE_M = 16;
const SAND_PX = 1024;
const MACRO_PX = 256;
const MACRO_SPAN_M = 220;
const DETAIL_SECOND_SCALE = 0.57;
const SAND_TEXTURE_SEED = 0x5a4d;
// The ground is seen at a grazing angle; the renderer clamps this to what the GPU supports.
const SAND_ANISOTROPY = 8;

const DUNE_START = 12;
const DUNE_FULL = 70;
const DUNE_STEP = 6;
const DUNE_BASE = 3;
const DUNE_AMP = 9;

const STOREY = 1.1;
const WINDOW_U = [0.22, 0.78] as const;
const WINDOW_V = [0.35, 0.85] as const;
const WINDOW_DEPTH = 0.08;
const FOOT_HEIGHT = 0.9;
const FOOT_SHADE = 0.35;
const CONCRETE = [0x9a8f80, 0x8c8273, 0xa39787, 0x857a6c];
const RUBBLE = [0x7d6a55, 0x6e5f4d, 0x8a7560];
const SOOT = 0x4a423a;
const WINDOW = 0x221d19;
const REVEAL = 0x3a332c;
const SAND_DRIFT = 0xc9ad7c;
const RUBBLE_PIECES = 2;

const ROAD_Y = 0.03;
const ROAD_TILE_M = 32;
const ROAD_PX = [128, 1024] as const;
// Sun-bleached and dusted with sand: dark asphalt reads as shadow patches from above.
const ASPHALT = '#a89a83';
const ASPHALT_OPACITY = 0.75;

const RUST = 0x6b4a32;
const DARK_METAL = 0x3a302a;
const WRECK_BODY = 0x7a5236;
const WRECK_CABIN = 0x5a4232;
const TYRE = 0x2a2522;
const TOWER_SLAB = 0x8f8376;
const TOWER_CORE = 0x4a433c;
const DEBRIS_STONE = 0x8a7f72;
const PROP_FOOTPRINT: Record<Prop['type'], number> = {
  pylon: 0.45, wreck: 1, tower: 4.2, debris: 0.6, tank: 2.2, waterTower: 1.6, billboard: 2.5, plane: 4, deadTree: 0.4, pool: 3, pipe: 4,
  outcrop: 3, rubble: 1, crater: 2,
};
const STRATA = [0xb08a62, 0x9c7652, 0xc29c70, 0x8a6a4c, 0xb89470];
const SCORCH = 0x2a2420;
const CRATER_RIM = 0x9c8262;
const CRATER_WALL = 0x5a4a3a;
const CRATER_FLOOR = 0x1c1815;
const CRATER_LIP = 0.2;
// The scorched sand the crater's outer slope fades into.
const CRATER_EDGE = 0x3e342b;
const SCORCH_RADIUS = 3.4;
const SCORCH_SIDES = 18;
const BLAST_RADIUS = 2.4;
const BREACH_RADIUS = 1.4;
const FADED_PAINT = [0xa89a86, 0x8a4a34, 0x6a7a80, 0xb0a070];
const CONCRETE_POOL = 0xb0a48e;
const POOL_FLOOR = 0x8c7c66;
const DEAD_WOOD = 0x6a5a48;
const BARREL_COLORS = [0x8a3a24, 0x4a5a6a, 0xa08a30, 0x5e4430];
const SANDBAG = 0xb09a74;
const REBAR = 0x4a3428;
const REBAR_CHANCE = 0.6;
const DEBRIS_RUST = 0x5e4430;
const SITE_PAD = 0.18;
// Sand stands higher against a tall wall than against a low pad.
const SITE_DRIFT = 0.12;
const WALL_DRIFT = [0.28, 0.02] as const;
const BASALT = [0x2e2a2c, 0x3a3538, 0x242124, 0x332c2a];
const SOOT_LIFT = 0.004;

class Builder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly color = new THREE.Color();

  quad(points: THREE.Vector3[], normal: THREE.Vector3, colorAt: (p: THREE.Vector3) => number): void {
    const [a, b, c, d] = points as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const cross = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a));
    const order = cross.dot(normal) >= 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
    for (const p of order) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.color.set(colorAt(p));
      this.colors.push(this.color.r, this.color.g, this.color.b);
    }
  }

  part(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, color: number): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.applyMatrix4(matrix);
    const pos = flat.getAttribute('position'), nor = flat.getAttribute('normal');
    this.color.set(color);
    for (let i = 0; i < pos.count; i++) {
      this.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.colors.push(this.color.r, this.color.g, this.color.b);
    }
    flat.dispose();
    geometry.dispose();
  }

  // Keeps the colours the geometry already carries, for a whole model dropped in as one piece.
  partOwnColors(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.applyMatrix4(matrix);
    const pos = flat.getAttribute('position'), nor = flat.getAttribute('normal'), col = flat.getAttribute('color');
    for (let i = 0; i < pos.count; i++) {
      this.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.colors.push(col.getX(i), col.getY(i), col.getZ(i));
    }
    flat.dispose();
    geometry.dispose();
  }

  // Coloured per vertex from its position before the transform, for strata and gradients.
  partColored(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, colorAt: (p: THREE.Vector3) => number): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = flat.getAttribute('position');
    const p = new THREE.Vector3();
    const colors: number[] = [];
    for (let i = 0; i < pos.count; i++) colors.push(colorAt(p.fromBufferAttribute(pos, i)));
    flat.applyMatrix4(matrix);
    const nor = flat.getAttribute('normal');
    for (let i = 0; i < pos.count; i++) {
      this.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      this.normals.push(nor.getX(i), nor.getY(i), nor.getZ(i));
      this.color.set(colors[i]!);
      this.colors.push(this.color.r, this.color.g, this.color.b);
    }
    flat.dispose();
    geometry.dispose();
  }

  get vertices(): number {
    return this.positions.length / 3;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    return g;
  }
}

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Large pale and dark patches, too wide to fit in the repeated texture tile.
function sandShade(x: number, y: number): number {
  return 1 + 0.07 * Math.sin(x * 0.031 + 1.3) * Math.sin(y * 0.027 + 0.4) + 0.05 * Math.sin((x + 0.6 * y) * 0.013 + 2.1);
}

function outsideDistance(map: GameMap, x: number, y: number): number {
  return Math.hypot(Math.max(0, -x, x - map.size), Math.max(0, -y, y - map.size));
}

function shaded(hex: number, k: number): number {
  return new THREE.Color(hex).multiplyScalar(k).getHex();
}

type Rand = (min?: number, max?: number) => number;

// Value noise on a lattice that wraps every `period` cells, so the tile repeats without a seam.
function tileNoise(period: number, rand: Rand): (u: number, v: number) => number {
  const lattice = Float32Array.from({ length: period * period }, () => rand());
  const at = (i: number, j: number): number => lattice[((j % period + period) % period) * period + ((i % period + period) % period)]!;
  return (u, v) => {
    const x = u * period, y = v * period, i = Math.floor(x), j = Math.floor(y);
    const fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx;
    const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx;
    return top + (bottom - top) * sy;
  };
}

function fbm(rand: Rand, firstPeriod: number, octaves: number): (u: number, v: number) => number {
  const layers = Array.from({ length: octaves }, (_, k) => tileNoise(firstPeriod << k, rand));
  const total = layers.reduce((sum, _, k) => sum + 0.5 ** k, 0);
  return (u, v) => layers.reduce((sum, layer, k) => sum + layer(u, v) * 0.5 ** k, 0) / total;
}

const mix3 = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((x, i) => x + (b[i]! - x) * t);

// Colours of the tile; the canvas is flipped onto the ground, so canvas +x is world +x and canvas -y is world +z.
const SAND_LIGHT = [224, 202, 166] as const;
const SAND_DARK = [190, 160, 122] as const;
const GRAVEL = [152, 136, 118] as const;
const HARDPAN = [170, 132, 98] as const;
const PEBBLE_COLORS = ['#8a7a6a', '#6e6258', '#a39282', '#7d5a42', '#b8a58c', '#5a524c', '#9c6e4c', '#c9b89c'];
const SAND_PEBBLES = 2400;
const SAND_STONES = 30;
const SAND_SPECKS = 26000;
const SAND_CRACKS = 26;
const SAND_SCRAPS = 30;
// The sun is low toward -x, +z: pebble shadows fall toward +x and +z (canvas up-right).
const SHADOW_OFFSET = [1.6, -1.6] as const;

function createSandTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SAND_PX;
  const ctx = canvas.getContext('2d')!;
  const rng = { rngState: SAND_TEXTURE_SEED };
  const rand: Rand = (min = 0, max = 1) => min + nextRandom(rng) * (max - min);
  const base = fbm(rand, 4, 5), gravelMask = fbm(rand, 3, 3), hardMask = fbm(rand, 2, 3), warp = fbm(rand, 4, 2);
  const image = ctx.createImageData(SAND_PX, SAND_PX);
  const gravelAt = (u: number, v: number): number => smoothstep(0.44, 0.6, gravelMask(u, v));
  const hardAt = (u: number, v: number): number => smoothstep(0.56, 0.68, hardMask(u, v));
  for (let y = 0; y < SAND_PX; y++) {
    for (let x = 0; x < SAND_PX; x++) {
      const u = x / SAND_PX, v = y / SAND_PX;
      const gravel = gravelAt(u, v), hard = hardAt(u, v);
      let c = mix3(SAND_DARK, SAND_LIGHT, smoothstep(0.25, 0.75, base(u, v)));
      c = mix3(c, GRAVEL, gravel * 0.55);
      c = mix3(c, HARDPAN, hard * 0.6);
      // Wind ripples, only on loose sand: whole periods across the tile keep it seamless.
      const ripple = Math.sin(2 * Math.PI * (v * 48 + warp(u, v) * 6 + u * 2));
      const loose = (1 - gravel) * (1 - hard) * smoothstep(0.5, 0.75, warp(u * 2 % 1, v));
      const grain = (rand() - 0.5) * (18 + 26 * gravel);
      const shade = 1 + loose * (ripple > 0.8 ? 0.035 : ripple < -0.7 ? -0.03 : 0) + grain / 255;
      const i = (y * SAND_PX + x) * 4;
      image.data[i] = c[0]! * shade;
      image.data[i + 1] = c[1]! * shade;
      image.data[i + 2] = c[2]! * shade;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // Every shape is drawn at its 9 wrapped positions so the tile repeats without a seam.
  const wrapped = (draw: (ox: number, oy: number) => void): void => {
    for (const ox of [-SAND_PX, 0, SAND_PX]) for (const oy of [-SAND_PX, 0, SAND_PX]) draw(ox, oy);
  };
  const stone = (x: number, y: number, r: number, color: string, sides: number): void => {
    const corners = Array.from({ length: sides }, (_, k) => {
      const a = (k / sides) * 2 * Math.PI, rr = r * rand(0.7, 1.15);
      return [Math.cos(a) * rr, Math.sin(a) * rr * rand(0.6, 0.9)] as const;
    });
    const path = (dx: number, dy: number, scale = 1): void => {
      ctx.beginPath();
      corners.forEach(([cx, cy], k) => (k ? ctx.lineTo(x + dx + cx * scale, y + dy + cy * scale) : ctx.moveTo(x + dx + cx * scale, y + dy + cy * scale)));
      ctx.closePath();
    };
    wrapped((ox, oy) => {
      ctx.fillStyle = 'rgba(60, 38, 22, 0.45)';
      path(ox + SHADOW_OFFSET[0] * r * 0.5, oy + SHADOW_OFFSET[1] * r * 0.5);
      ctx.fill();
      ctx.fillStyle = color;
      path(ox, oy);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 240, 210, 0.35)';
      path(ox - r * 0.2, oy + r * 0.2, 0.55);
      ctx.fill();
    });
  };
  for (let i = 0; i < SAND_SPECKS; i++) {
    const x = rand(0, SAND_PX), y = rand(0, SAND_PX);
    if (rand() > 0.35 + gravelAt(x / SAND_PX, y / SAND_PX)) continue;
    ctx.fillStyle = rand() < 0.55 ? `rgba(70, 52, 36, ${rand(0.25, 0.55)})` : `rgba(255, 245, 225, ${rand(0.25, 0.5)})`;
    const r = rand(0.6, 1.6);
    ctx.fillRect(x, y, r, r);
  }
  for (let i = 0; i < SAND_PEBBLES; i++) {
    const x = rand(0, SAND_PX), y = rand(0, SAND_PX);
    // Gathered on the gravel patches, bare sand between them.
    if (rand() > 0.03 + 0.9 * gravelAt(x / SAND_PX, y / SAND_PX)) continue;
    stone(x, y, rand(1.1, 3.4), PEBBLE_COLORS[Math.floor(rand(0, PEBBLE_COLORS.length))]!, 6);
  }
  for (let i = 0; i < SAND_STONES; i++) stone(rand(0, SAND_PX), rand(0, SAND_PX), rand(3, 6), PEBBLE_COLORS[Math.floor(rand(0, PEBBLE_COLORS.length))]!, 7);
  // Dry-mud cracks, drawn where the ground is hard-packed.
  for (let made = 0, tries = 0; made < SAND_CRACKS && tries < 2000; tries++) {
    const x = rand(0, SAND_PX), y = rand(0, SAND_PX);
    if (hardAt(x / SAND_PX, y / SAND_PX) < 0.5) continue;
    made++;
    const walk = (sx: number, sy: number, heading: number, length: number, width: number): void => {
      const pts: [number, number][] = [[sx, sy]];
      let px = sx, py = sy, h = heading;
      for (let k = 0; k < length; k++) {
        h += rand(-0.6, 0.6);
        px += Math.cos(h) * 7;
        py += Math.sin(h) * 7;
        pts.push([px, py]);
        if (width > 0.8 && rand() < 0.18) walk(px, py, h + (rand() < 0.5 ? 1 : -1) * rand(0.8, 1.4), length / 2, width * 0.6);
      }
      wrapped((ox, oy) => {
        for (const [style, w, dx, dy] of [['rgba(255, 236, 200, 0.35)', width, -1, 1], ['rgba(70, 44, 26, 0.6)', width, 0, 0]] as const) {
          ctx.beginPath();
          pts.forEach(([qx, qy], k) => (k ? ctx.lineTo(qx + ox + dx, qy + oy + dy) : ctx.moveTo(qx + ox + dx, qy + oy + dy)));
          ctx.strokeStyle = style;
          ctx.lineWidth = w;
          ctx.stroke();
        }
      });
    };
    for (let k = 0; k < 3; k++) walk(x, y, rand(0, 2 * Math.PI), Math.round(rand(6, 14)), rand(1.2, 2));
  }
  // Rust flakes and bits of metal ground into the sand.
  for (let i = 0; i < SAND_SCRAPS; i++) {
    const x = rand(0, SAND_PX), y = rand(0, SAND_PX), w = rand(3, 9), h = rand(1.5, 4), a = rand(0, Math.PI);
    const rusty = rand() < 0.7;
    wrapped((ox, oy) => {
      ctx.save();
      ctx.translate(x + ox, y + oy);
      ctx.rotate(a);
      ctx.fillStyle = 'rgba(50, 30, 18, 0.4)';
      ctx.fillRect(-w / 2 + 1, -h / 2 - 1, w, h);
      ctx.fillStyle = rusty ? '#7a4026' : '#8a8a86';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = rusty ? 'rgba(200, 110, 60, 0.6)' : 'rgba(235, 235, 225, 0.7)';
      ctx.fillRect(-w / 2, -h / 2, w, 1);
      ctx.restore();
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = SAND_ANISOTROPY;
  return texture;
}

// Brightness (r), which of two detail scales shows (g) and a warm-cool shift (b), over a span much wider than the tile.
function createMacroTexture(): THREE.DataTexture {
  const rng = { rngState: SAND_TEXTURE_SEED + 2 };
  const rand: Rand = (min = 0, max = 1) => min + nextRandom(rng) * (max - min);
  const fields = [fbm(rand, 3, 5), fbm(rand, 4, 3), fbm(rand, 2, 3)];
  const data = new Uint8Array(MACRO_PX * MACRO_PX * 4);
  for (let y = 0; y < MACRO_PX; y++) {
    for (let x = 0; x < MACRO_PX; x++) {
      const i = (y * MACRO_PX + x) * 4;
      fields.forEach((f, k) => { data[i + k] = 255 * smoothstep(0.2, 0.8, f(x / MACRO_PX, y / MACRO_PX)); });
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, MACRO_PX, MACRO_PX);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

// Two samples of the detail tile at unrelated scales, blended and shaded by the macro layer, so the tile never reads as a grid.
function groundMaterial(sand: THREE.Texture, macro: THREE.Texture, stains: THREE.Texture, mapSize: number, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ map: sand, vertexColors: true, roughness: 1, ...extra });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uMacro = { value: macro };
    shader.uniforms.uStains = { value: stains };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uMacro;\nuniform sampler2D uStains;')
      .replace('#include <map_fragment>', `
        vec3 macro = texture2D(uMacro, vMapUv * ${(SAND_TILE_M / MACRO_SPAN_M).toFixed(4)}).rgb;
        vec4 detail = mix(texture2D(map, vMapUv), texture2D(map, vMapUv * ${DETAIL_SECOND_SCALE.toFixed(3)} + vec2(0.37, 0.71)), smoothstep(0.35, 0.65, macro.g));
        diffuseColor *= detail;
        diffuseColor.rgb *= (0.74 + 0.48 * macro.r) * mix(vec3(0.95, 0.98, 1.05), vec3(1.06, 0.99, 0.9), macro.b);
        vec4 stain = texture2D(uStains, vMapUv * ${(SAND_TILE_M / mapSize).toFixed(6)});
        diffuseColor.rgb = mix(diffuseColor.rgb, stain.rgb, stain.a);`);
  };
  return material;
}

function createGround(map: GameMap, material: THREE.Material): THREE.Mesh {
  const extent = map.size + 2 * GROUND_MARGIN;
  const segments = Math.ceil(extent / GROUND_STEP);
  const geometry = new THREE.PlaneGeometry(extent, extent, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(map.size / 2, 0, map.size / 2);
  const pos = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
  // The playable disc is the whole world: outer vertices are pulled onto its rim and triangles wholly past it dropped.
  const c0 = map.size / 2, outside = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - c0, dz = pos.getZ(i) - c0, d = Math.hypot(dx, dz);
    if (d <= map.radius) continue;
    outside[i] = 1;
    pos.setXYZ(i, c0 + (dx / d) * map.radius, 0, c0 + (dz / d) * map.radius);
  }
  const index = geometry.getIndex()!;
  const kept: number[] = [];
  for (let t = 0; t < index.count; t += 3) {
    const a = index.getX(t), b = index.getX(t + 1), d = index.getX(t + 2);
    if (!(outside[a] && outside[b] && outside[d])) kept.push(a, b, d);
  }
  geometry.setIndex(kept);
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    c.set(SAND).multiplyScalar(sandShade(x, z));
    colors.set([c.r, c.g, c.b], i * 3);
    uv.setXY(i, x / SAND_TILE_M, z / SAND_TILE_M);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

export function duneHeight(map: GameMap, x: number, z: number): number {
  const ramp = smoothstep(DUNE_START, DUNE_FULL, outsideDistance(map, x, z));
  if (ramp === 0) return 0;
  const ridge = 0.5 + 0.5 * Math.sin(0.045 * x + 1.7 * Math.sin(0.013 * z) + 0.6 * Math.sin(0.021 * z + 0.017 * x));
  const swell = 0.5 + 0.5 * Math.sin(0.011 * z - 0.007 * x + 1.1);
  return ramp * (DUNE_BASE + DUNE_AMP * ridge * (0.4 + 0.6 * swell));
}

function createDunes(map: GameMap, material: THREE.Material): THREE.Mesh {
  const min = -GROUND_MARGIN, max = map.size + GROUND_MARGIN;
  const n = Math.ceil((max - min) / DUNE_STEP);
  const at = (i: number): number => min + i * DUNE_STEP;
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [];
  const c = new THREE.Color();
  const vertex = (x: number, z: number): void => {
    const h = duneHeight(map, x, z);
    positions.push(x, h, z);
    uvs.push(x / SAND_TILE_M, z / SAND_TILE_M);
    c.set(SAND).multiplyScalar(sandShade(x, z) * (0.92 + 0.02 * h));
    colors.push(c.r, c.g, c.b);
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x0 = at(i), x1 = at(i + 1), z0 = at(j), z1 = at(j + 1);
      if (duneHeight(map, x0, z0) + duneHeight(map, x1, z0) + duneHeight(map, x0, z1) + duneHeight(map, x1, z1) === 0) continue;
      vertex(x0, z0); vertex(x0, z1); vertex(x1, z1);
      vertex(x0, z0); vertex(x1, z1); vertex(x1, z0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function createRuinMesh(plan: DecorPlan, map: GameMap): THREE.Mesh {
  const heights = new Float32Array(map.size * map.size);
  const buildingSize = new Map<number, number>();
  for (const r of plan.ruins) {
    heights[r.cy * map.size + r.cx] = r.cover ? 0 : r.height;
    buildingSize.set(r.building, (buildingSize.get(r.building) ?? 0) + 1);
  }
  const heightAt = (cx: number, cy: number): number => (cx < 0 || cy < 0 || cx >= map.size || cy >= map.size ? 0 : heights[cy * map.size + cx]!);
  // One shell hit per gutted building, on one of its outer walls: soot spreads round it and the windows nearby are blown out.
  const blasts = new Map<number, THREE.Vector3>();
  for (const r of plan.ruins) {
    if ((buildingSize.get(r.building) ?? 0) < GUTTED_MIN_CELLS || blasts.has(r.building)) continue;
    const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => heightAt(r.cx + dx!, r.cy + dy!) === 0);
    if (edge && (r.cx * 31 + r.cy * 17 + r.building) % 3 === 0) blasts.set(r.building, new THREE.Vector3(r.cx + 0.5 + edge[0]! * 0.5, Math.min(r.height - 0.3, 1.6), r.cy + 0.5 + edge[1]! * 0.5));
  }
  const up = new THREE.Vector3(0, 1, 0);
  const b = new Builder();
  const sides = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)];

  for (const r of plan.ruins) {
    if (r.cover === 'rock') { rockCell(b, r); continue; }
    if (r.cover === 'site') { sitePad(b, r); continue; }
    const gutted = (buildingSize.get(r.building) ?? 0) >= GUTTED_MIN_CELLS;
    const palette = gutted ? CONCRETE : RUBBLE;
    const wall = palette[(r.building * 7 + (gutted ? 0 : r.cx + r.cy)) % palette.length]!;
    const blast = blasts.get(r.building);
    // Grime darkens the foot of a wall: a bright base would read as a gap under the building.
    const wallAt = (p: THREE.Vector3): number => {
      const c = new THREE.Color(wall);
      if (blast) c.lerp(new THREE.Color(SCORCH), 0.85 * smoothstep(BLAST_RADIUS, 0.3, p.distanceTo(blast)));
      return c.multiplyScalar(1 - FOOT_SHADE * (1 - smoothstep(0, FOOT_HEIGHT, p.y))).getHex();
    };
    const centre = new THREE.Vector3(r.cx + 0.5, 0, r.cy + 0.5);
    const top = gutted && r.height < (Math.max(...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => heightAt(r.cx + dx!, r.cy + dy!)))) - 0.3 ? SOOT : shaded(wall, 0.9);
    b.quad([
      new THREE.Vector3(r.cx, r.height, r.cy), new THREE.Vector3(r.cx + 1, r.height, r.cy),
      new THREE.Vector3(r.cx + 1, r.height, r.cy + 1), new THREE.Vector3(r.cx, r.height, r.cy + 1),
    ], up, () => top);
    // Floors that fell into the shell lie heaped on what is left of them.
    if (!gutted || top === SOOT) rubble(b, r, wall);
    if (gutted) rebar(b, r);

    for (const n of sides) {
      const neighbour = heightAt(r.cx + n.x, r.cy + n.z);
      if (neighbour >= r.height) continue;
      const t = new THREE.Vector3(n.z, 0, -n.x);
      const origin = centre.clone().addScaledVector(n, 0.5).addScaledVector(t, -0.5);
      const at = (u: number, v: number, depth = 0): THREE.Vector3 => origin.clone().addScaledVector(t, u).setY(v).addScaledVector(n, -depth);
      const rect = (u0: number, u1: number, v0: number, v1: number, color: (p: THREE.Vector3) => number): void => {
        if (u1 > u0 && v1 > v0) b.quad([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], n, color);
      };
      if (!gutted || neighbour > 0) {
        rect(0, 1, neighbour, r.height, wallAt);
        continue;
      }
      let floor = 0;
      for (; (floor + 1) * STOREY <= r.height; floor++) {
        const y0 = floor * STOREY, y1 = y0 + STOREY;
        const w0 = y0 + WINDOW_V[0] * STOREY * (blast && centre.distanceTo(blast.clone().setY(0)) < BREACH_RADIUS ? 0.3 : 1), w1 = y0 + WINDOW_V[1] * STOREY;
        const breach = blast !== undefined && at(0.5, (w0 + w1) / 2).distanceTo(blast) < BREACH_RADIUS;
        const [u0, u1] = breach ? [0.06, 0.94] : WINDOW_U;
        rect(0, 1, y0, w0, wallAt);
        rect(0, 1, w1, y1, wallAt);
        rect(0, u0, w0, w1, wallAt);
        rect(u1, 1, w0, w1, wallAt);
        b.quad([at(u0, w0, WINDOW_DEPTH), at(u1, w0, WINDOW_DEPTH), at(u1, w1, WINDOW_DEPTH), at(u0, w1, WINDOW_DEPTH)], n, () => WINDOW);
        // Fire licked out of some windows and left a soot tongue above them, darkest at the lintel.
        if (breach || (r.cx * 13 + r.cy * 7 + floor * 5 + n.x * 3 + n.z) % 3 === 0) {
          const top = Math.min(y1 + STOREY * 0.5, r.height - 0.02), lift = (p: THREE.Vector3): THREE.Vector3 => p.addScaledVector(n, SOOT_LIFT);
          const fade = (p: THREE.Vector3): number => new THREE.Color(SCORCH).lerp(new THREE.Color(wallAt(p)), smoothstep(w1, top, p.y) * 0.9).getHex();
          if (top > w1 + 0.1) b.quad([lift(at(u0 - 0.04, w1)), lift(at(u1 + 0.04, w1)), lift(at(u1 - 0.05, top)), lift(at(u0 + 0.05, top))], n, fade);
        }
        b.quad([at(u0, w0), at(u0, w0, WINDOW_DEPTH), at(u0, w1, WINDOW_DEPTH), at(u0, w1)], t, () => REVEAL);
        b.quad([at(u1, w0), at(u1, w0, WINDOW_DEPTH), at(u1, w1, WINDOW_DEPTH), at(u1, w1)], t.clone().negate(), () => REVEAL);
        b.quad([at(u0, w0), at(u1, w0), at(u1, w0, WINDOW_DEPTH), at(u0, w0, WINDOW_DEPTH)], up, () => REVEAL);
        b.quad([at(u0, w1), at(u1, w1), at(u1, w1, WINDOW_DEPTH), at(u0, w1, WINDOW_DEPTH)], up.clone().negate(), () => REVEAL);
      }
      rect(0, 1, floor * STOREY, r.height, wallAt);
    }
  }
  // Landmarks on their sites go with the ruins, not the props hidden at low quality: a site never shows as a bare pad.
  drawProps(b, plan.props.filter((p) => p.solo), map, ruinHeights(plan, map));
  const mesh = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Sand drifted against the foot of every ruin, as against the buildings the players raise: the ruins sit in the ground, not on it.
// Rock outcrops already have sand heaped at their foot.
function createDrifts(plan: DecorPlan, map: GameMap): THREE.Mesh {
  const banks = new Float32Array(map.size * map.size);
  for (const r of plan.ruins) if (r.cover !== 'rock') banks[r.cy * map.size + r.cx] = r.cover === 'site' ? SITE_DRIFT : WALL_DRIFT[0] + WALL_DRIFT[1] * r.height;
  const mesh = new THREE.Mesh(driftGeometry(map.size, (cx, cy) => banks[cy * map.size + cx]!), bankMaterial());
  mesh.receiveShadow = true;
  return mesh;
}

// A sandstone knob per blocked cell, leaning into its neighbours so the cells read as one outcrop, sand heaped at its foot.
function rockCell(b: Builder, r: RuinCell): void {
  const rng = { rngState: (r.cx * 7919 + r.cy * 104729) | 0 };
  const rand: Rand = (min = 0, max = 1) => min + nextRandom(rng) * (max - min);
  const radius = rand(0.75, 1.0), squash = rand(1.1, 2.1);
  const at = (dx: number, dy: number, rot: THREE.Quaternion): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(r.cx + 0.5 + dx, 0, r.cy + 0.5 + dy), rot, new THREE.Vector3(1, 1, 1));
  b.partColored(boulderGeometry(radius, rand, squash), at(rand(-0.15, 0.15), rand(-0.15, 0.15), euler(rand(-0.12, 0.12), rand(0, 6), rand(-0.12, 0.12))), strata(radius, rand));
  if (rand() < 0.5) {
    const small = radius * rand(0.35, 0.55);
    b.partColored(boulderGeometry(small, rand, 0.8), at(rand(-0.6, 0.6), rand(-0.6, 0.6), euler(0, rand(0, 6), 0)), strata(small, rand));
  }
  b.part(cyl(0.9, 1.25, 0.3, 9), at(0, 0, euler(0, rand(0, 6), 0)).multiply(new THREE.Matrix4().makeTranslation(0, 0.1, 0)), shaded(SAND_DRIFT, rand(0.95, 1.05)));
}

// Cracked concrete under a landmark: low enough that only the landmark stands out.
function sitePad(b: Builder, r: RuinCell): void {
  const k = 0.85 + ((r.cx * 31 + r.cy * 17) % 7) * 0.03;
  b.part(box(1, SITE_PAD, 1), new THREE.Matrix4().makeTranslation(r.cx + 0.5, SITE_PAD / 2, r.cy + 0.5), shaded(CONCRETE[(r.building * 3) % CONCRETE.length]!, k));
  // Sand blown onto some cells only, so the drifts do not tile the pad.
  const h = (r.cx * 73 + r.cy * 151) % 10;
  if (h < 4) b.part(cyl(0.4 + h * 0.08, 0.6 + h * 0.1, 0.16, 7), new THREE.Matrix4().makeTranslation(r.cx + 0.5 + (h - 1.5) * 0.15, 0.08, r.cy + 0.5 - (h % 2) * 0.25), shaded(SAND_DRIFT, 1));
}

// Tilted slabs and scrap on a pile's top, so it reads as heaped carcasses rather than a block.
function rubble(b: Builder, r: RuinCell, wall: number): void {
  const rng = { rngState: (r.cy * 4099 + r.cx) | 0 };
  const rand = (min: number, max: number): number => min + nextRandom(rng) * (max - min);
  for (let k = 0; k < RUBBLE_PIECES; k++) {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(r.cx + rand(0.25, 0.75), r.height + 0.05, r.cy + rand(0.25, 0.75)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(-0.4, 0.4), rand(0, Math.PI), rand(-0.4, 0.4))),
      new THREE.Vector3(1, 1, 1),
    );
    b.part(box(rand(0.4, 0.8), 0.15, rand(0.3, 0.5)), matrix, k === 0 ? DEBRIS_RUST : shaded(wall, rand(0.8, 1.1)));
  }
}

// Bent reinforcing bars sticking out of the broken top of a burnt-out wall.
function rebar(b: Builder, r: RuinCell): void {
  const rng = { rngState: (r.cx * 7451 + r.cy * 2797) | 0 };
  const rand = (min: number, max: number): number => min + nextRandom(rng) * (max - min);
  if (rand(0, 1) > REBAR_CHANCE) return;
  for (let k = 0, n = Math.round(rand(2, 5)); k < n; k++) {
    const len = rand(0.3, 0.9);
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(r.cx + rand(0.1, 0.9), r.height + len / 2 - 0.05, r.cy + rand(0.1, 0.9)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(-0.6, 0.6), 0, rand(-0.6, 0.6))),
      new THREE.Vector3(1, 1, 1),
    );
    b.part(box(0.035, len, 0.035), matrix, REBAR);
  }
}

function createRoadTexture(): THREE.CanvasTexture {
  const [w, h] = ROAD_PX;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const rng = { rngState: SAND_TEXTURE_SEED + 1 };
  const rand = (min = 0, max = 1): number => min + nextRandom(rng) * (max - min);
  ctx.globalAlpha = ASPHALT_OPACITY;
  ctx.fillStyle = ASPHALT;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(225, 210, 170, 0.5)';
  for (let y = 24; y < h; y += 96) ctx.fillRect(w / 2 - 3, y, 6, 48);
  for (let i = 0; i < 400; i++) {
    ctx.fillStyle = rand() < 0.5 ? 'rgba(90, 80, 68, 0.3)' : 'rgba(200, 185, 150, 0.35)';
    ctx.fillRect(rand(0, w), rand(0, h), 2, 2);
  }
  ctx.globalAlpha = 1;
  // Sand drifts erase the asphalt, so the ground texture shows through: the road reads as mostly buried.
  ctx.globalCompositeOperation = 'destination-out';
  // Soft-edged, so the road fades into the sand instead of ending on a hard outline.
  const drift = (x: number, y: number, rx: number, ry: number): void => {
    for (const oy of [-h, 0, h]) {
      const g = ctx.createRadialGradient(x, y + oy, 0, x, y + oy, rx);
      g.addColorStop(0, 'rgba(0, 0, 0, 1)');
      g.addColorStop(0.55, 'rgba(0, 0, 0, 0.9)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.save();
      ctx.translate(x, y + oy);
      ctx.scale(1, ry / rx);
      ctx.translate(-x, -(y + oy));
      ctx.fillRect(x - rx, y + oy - rx, 2 * rx, 2 * rx);
      ctx.restore();
    }
  };
  for (let y = 0; y < h; y += 10) {
    drift(0, y, rand(20, 40), rand(14, 24));
    drift(w, y, rand(20, 40), rand(14, 24));
  }
  for (let i = 0; i < 40; i++) drift(rand(0, w), rand(0, h), rand(50, 130), rand(16, 45));
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createRoadMesh(plan: DecorPlan): THREE.Mesh {
  const positions: number[] = [], uvs: number[] = [];
  for (const r of plan.roads) {
    const len = Math.hypot(r.x2 - r.x1, r.y2 - r.y1);
    const ax = (-(r.y2 - r.y1) / len) * (r.width / 2), az = ((r.x2 - r.x1) / len) * (r.width / 2);
    const v = len / ROAD_TILE_M;
    const corners = [
      [r.x1 - ax, r.y1 - az, 0, 0], [r.x1 + ax, r.y1 + az, 1, 0],
      [r.x2 + ax, r.y2 + az, 1, v], [r.x2 - ax, r.y2 - az, 0, v],
    ] as const;
    // Winding chosen so the quad faces up whatever the road's direction.
    const cross = (corners[1][0] - corners[0][0]) * (corners[3][1] - corners[0][1]) - (corners[1][1] - corners[0][1]) * (corners[3][0] - corners[0][0]);
    const order = cross < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const k of order) {
      const [x, z, u, vv] = corners[k]!;
      positions.push(x, ROAD_Y, z);
      uvs.push(u, vv);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map: createRoadTexture(), transparent: true, depthWrite: false, roughness: 1 }));
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  return mesh;
}

// 'own' keeps the geometry's vertex colours.
type Placer = (geometry: THREE.BufferGeometry, at: [number, number, number], color: number | ((p: THREE.Vector3) => number) | 'own', rotation?: THREE.Quaternion) => void;

const Y = new THREE.Vector3(0, 1, 0);

function beam(place: Placer, a: THREE.Vector3, bEnd: THREE.Vector3, thickness: number, color: number): void {
  const dir = new THREE.Vector3().subVectors(bEnd, a);
  const mid = a.clone().add(bEnd).multiplyScalar(0.5);
  place(box(thickness, dir.length(), thickness), [mid.x, mid.y, mid.z], color, new THREE.Quaternion().setFromUnitVectors(Y, dir.normalize()));
}

function pylon(place: Placer): void {
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;
  const at = (k: number, y: number): THREE.Vector3 => {
    const spread = 0.42 - 0.3 * (y / 3.2);
    const [sx, sz] = corners[k % 4]!;
    return v(sx * spread, y, sz * spread);
  };
  for (let k = 0; k < 4; k++) {
    beam(place, at(k, 0), at(k, 3.2), 0.09, RUST);
    beam(place, at(k, 0.2), at(k + 1, 1.4), 0.05, DARK_METAL);
    beam(place, at(k + 1, 1.4), at(k, 2.5), 0.05, DARK_METAL);
  }
  place(box(2.2, 0.1, 0.12), [0, 2.7, 0], RUST);
  place(box(1.4, 0.1, 0.12), [0, 3.15, 0], RUST);
  for (const x of [-1, 1, -0.6, 0.6]) place(cyl(0.05, 0.05, 0.25, 5), [x, Math.abs(x) > 0.8 ? 2.55 : 3.0, 0], DARK_METAL);
}

function wreck(place: Placer, p: Prop): void {
  const rand = propRand(p);
  // A stripped car on its belly, tilted where a wheel is gone: bonnet up, glass out, a door hanging.
  const paint = FADED_PAINT[Math.floor(rand(0, FADED_PAINT.length))]!;
  const tilt = euler(rand(-0.08, 0.08), 0, rand(-0.06, 0.06));
  const body = (g: THREE.BufferGeometry, at: [number, number, number], color: number, extra?: THREE.Quaternion): void => place(g, at, color, extra ? tilt.clone().multiply(extra) : tilt);
  body(box(2.1, 0.35, 0.95), [0, 0.32, 0], shaded(paint, 0.8));
  body(box(0.6, 0.12, 0.9), [0.78, 0.55, 0], RUST);
  body(box(1.05, 0.38, 0.86), [-0.2, 0.68, 0], shaded(paint, 0.9));
  body(box(0.98, 0.04, 0.8), [-0.2, 0.88, 0], shaded(paint, 0.7));
  for (const z of [0.44, -0.44]) body(box(0.8, 0.26, 0.02), [-0.2, 0.7, z], WINDOW);
  body(box(0.55, 0.05, 0.85), [0.85, 0.75, 0], shaded(paint, 0.85), euler(0, 0, 0.9));
  body(box(0.7, 0.35, 0.04), [-0.1, 0.38, 0.62], shaded(paint, 0.75), euler(0, -0.6, 0));
  const wheel = euler(Math.PI / 2, 0, 0);
  for (const [x, z] of [[0.68, 0.47], [-0.7, 0.47], [0.68, -0.47]] as const) if (rand() < 0.7) body(cyl(0.2, 0.2, 0.14, 8), [x, 0.12, z], TYRE, wheel);
}

function tower(place: Placer, floors: number): void {
  for (let f = 0; f < floors; f++) {
    place(box(8.4, 0.4, 8.4), [0, f * 3 + 0.2, 0], TOWER_SLAB);
    place(box(7.6, 2.6, 7.6), [0, f * 3 + 1.7, 0], TOWER_CORE);
  }
  const top = floors * 3;
  place(box(8.4, 0.4, 4.2), [0, top + 0.2, 2.1], TOWER_SLAB);
  place(box(3.8, 2.6, 3.8), [2.2, top + 1.7, 2.2], TOWER_CORE);
  for (const x of [-3.5, -1.5, 0.5]) place(box(0.15, 2.2, 0.15), [x, top + 1.5, -3.6], DARK_METAL);
}

function debris(place: Placer): void {
  place(box(0.6, 0.1, 0.4), [0, 0.05, 0], DEBRIS_STONE);
  place(box(0.3, 0.08, 0.5), [0.55, 0.04, 0.2], DEBRIS_RUST, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.7, 0)));
  place(box(0.25, 0.1, 0.2), [-0.4, 0.05, -0.3], DEBRIS_STONE, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0.3, 0)));
}

function ruinHeights(plan: DecorPlan, map: GameMap): Map<number, number> {
  const heights = new Map<number, number>();
  for (const r of plan.ruins) heights.set(r.cy * map.size + r.cx, r.cover === 'site' ? SITE_PAD : r.cover === 'rock' ? 0 : r.height);
  return heights;
}

// Outside the map a prop stands on the dune; the lowest point under its footprint keeps it from floating on a slope.
export function propBase(p: Prop, map: GameMap, heights: Map<number, number>): number {
  const inside = p.x >= 0 && p.y >= 0 && p.x < map.size && p.y < map.size;
  if (inside) return heights.get(Math.floor(p.y) * map.size + Math.floor(p.x)) ?? 0;
  const r = PROP_FOOTPRINT[p.type] * p.scale;
  return Math.min(...[[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].map(([dx, dy]) => duneHeight(map, p.x + dx!, p.y + dy!)));
}

function createPropMesh(plan: DecorPlan, map: GameMap): THREE.Mesh {
  const b = new Builder();
  drawProps(b, plan.props.filter((p) => !p.solo), map, ruinHeights(plan, map));
  const mesh = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function drawProps(b: Builder, props: Prop[], map: GameMap, heights: Map<number, number>): void {
  const local = new THREE.Matrix4(), world = new THREE.Matrix4();
  for (const p of props) {
    const ground = propBase(p, map, heights);
    world.compose(new THREE.Vector3(p.x, ground, p.y), new THREE.Quaternion().setFromAxisAngle(Y, p.rotation), new THREE.Vector3(p.scale, p.scale, p.scale));
    const place: Placer = (geometry, at, color, rotation) => {
      local.compose(new THREE.Vector3(...at), rotation ?? new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      const matrix = new THREE.Matrix4().multiplyMatrices(world, local);
      if (color === 'own') b.partOwnColors(geometry, matrix);
      else if (typeof color === 'number') b.part(geometry, matrix, color);
      else b.partColored(geometry, matrix, color);
    };
    drawProp(p, place);
  }
}

function drawProp(p: Prop, place: Placer): void {
  switch (p.type) {
    case 'pylon': return pylon(place);
    case 'wreck': return wreck(place, p);
    case 'tower': return tower(place, 3 + Math.round(p.scale * 3));
    case 'debris': return debris(place);
    case 'tank': return tank(place, p);
    case 'waterTower': return waterTower(place);
    case 'billboard': return billboard(place, p);
    case 'plane': return plane(place, p);
    case 'deadTree': return deadTree(place, p);
    case 'pool': return pool(place);
    case 'pipe': return pipe(place);
    case 'outcrop': return outcrop(place, p);
    case 'rubble': return rubbleHeap(place, p);
    case 'crater': return crater(place, p);
  }
}

function outcrop(place: Placer, p: Prop): void {
  const rand = propRand(p);
  // One tall rock and a few smaller ones leaning on it, sand heaped round their feet.
  const main = rand(1.6, 2.6);
  place(boulderGeometry(main, rand, rand(0.8, 1.2)), [0, main * 0.15, 0], strata(main, rand), euler(0, rand(0, 6), 0));
  for (let k = 0, n = Math.round(rand(2, 5)); k < n; k++) {
    const r = main * rand(0.3, 0.65), a = rand(0, 2 * Math.PI), d = main * rand(0.8, 1.3);
    place(boulderGeometry(r, rand, rand(0.5, 0.9)), [Math.cos(a) * d, r * 0.1, Math.sin(a) * d], strata(r, rand), euler(rand(-0.3, 0.3), rand(0, 6), rand(-0.3, 0.3)));
  }
  place(cyl(main * 0.9, main * 2, main * 0.35, 10), [main * 0.3, main * 0.12, main * 0.2], SAND_DRIFT);
}

function rubbleHeap(place: Placer, p: Prop): void {
  const rand = propRand(p);
  place(cyl(0.25, 0.9, 0.35, 7), [0, 0.17, 0], shaded(RUBBLE[0]!, 0.9));
  for (let k = 0; k < 6; k++) {
    const color = CONCRETE[Math.floor(rand(0, CONCRETE.length))]!;
    place(box(rand(0.3, 0.8), rand(0.08, 0.14), rand(0.25, 0.5)), [rand(-0.6, 0.6), rand(0.15, 0.4), rand(-0.6, 0.6)], shaded(color, rand(0.75, 1.05)), euler(rand(-0.6, 0.6), rand(0, 3), rand(-0.6, 0.6)));
  }
  for (let k = 0; k < 3; k++) place(box(0.03, rand(0.4, 0.8), 0.03), [rand(-0.5, 0.5), 0.4, rand(-0.5, 0.5)], REBAR, euler(rand(-0.9, 0.9), 0, rand(-0.9, 0.9)));
}

function crater(place: Placer, p: Prop): void {
  const rand = propRand(p);
  // A shallow bowl with a low ragged lip: the floor sits at ground level and the lip's own shading and shadow sell the depth.
  place(craterGeometry(rand), [0, 0, 0], (q) => {
    const d = Math.hypot(q.x, q.z) / CRATER_RADIUS;
    const burnt = new THREE.Color(CRATER_FLOOR).lerp(new THREE.Color(CRATER_WALL), smoothstep(0.15, 0.6, d));
    // The lip catches dust; past it the slope fades into the scorched ground.
    return burnt.lerp(new THREE.Color(CRATER_RIM), smoothstep(0.5, 0.72, d) * (1 - smoothstep(0.75, 1, d)) * smoothstep(0.03, 0.12, q.y)).lerp(new THREE.Color(CRATER_EDGE), smoothstep(0.78, 1, d)).getHex();
  });
  // Clods and chunks thrown out by the blast, thicker near the lip.
  for (let k = 0, n = Math.round(rand(8, 13)); k < n; k++) {
    const a = rand(0, 2 * Math.PI), d = CRATER_RADIUS * (0.8 + rand() ** 2 * 1.1), r = rand(0.06, 0.17);
    const color = k % 3 === 0 ? SOOT : k % 3 === 1 ? shaded(CRATER_WALL, rand(0.9, 1.3)) : shaded(RUBBLE[Math.floor(rand(0, RUBBLE.length))]!, rand(0.8, 1));
    place(boulderGeometry(r, rand, 0.7), [Math.cos(a) * d, r * 0.1, Math.sin(a) * d], color, euler(0, rand(0, 6), 0));
  }
  if (rand() < 0.5) place(box(rand(0.2, 0.4), 0.04, rand(0.1, 0.2)), [rand(-0.3, 0.3), 0.03, rand(-0.3, 0.3)], DEBRIS_RUST, euler(rand(-0.3, 0.3), rand(0, 3), rand(-0.3, 0.3)));
}

// Rings of shared vertices round a centre, so the normals are smooth and there is no seam; radius and lip height wander
// round the ring with a few broken notches, so no two craters share an outline.
function craterGeometry(rand: Rand): THREE.BufferGeometry {
  const sectors = 22;
  // [radius, height] from the floor out, as fractions of the radius and of the lip height.
  const rings = [[0.3, 0.02], [0.5, 0.2], [0.62, 0.7], [0.72, 1], [0.86, 0.3], [1, -0.15]] as const;
  const phase = [rand(0, 6), rand(0, 6), rand(0, 6)];
  const lip = Array.from({ length: sectors }, () => (rand() < 0.2 ? rand(0.25, 0.5) : rand(0.75, 1.25)));
  const positions: number[] = [0, 0.01, 0];
  for (let s = 0; s < sectors; s++) {
    const a = (s / sectors) * 2 * Math.PI;
    const wobble = 1 + 0.1 * Math.sin(3 * a + phase[0]!) + 0.07 * Math.sin(5 * a + phase[1]!);
    const height = CRATER_LIP * (0.5 * lip[s]! + 0.25 * lip[(s + 1) % sectors]! + 0.25 * lip[(s + sectors - 1) % sectors]!) * (1 + 0.2 * Math.sin(2 * a + phase[2]!));
    for (const [r, h] of rings) {
      const radius = CRATER_RADIUS * r * (r > 0.4 ? wobble * rand(0.93, 1.07) : rand(0.85, 1.15));
      positions.push(Math.cos(a) * radius, 0.01 + h * height * (h > 0 ? rand(0.8, 1.2) : 1), Math.sin(a) * radius);
    }
  }
  const index: number[] = [];
  const at = (s: number, ring: number): number => 1 + (s % sectors) * rings.length + ring;
  for (let s = 0; s < sectors; s++) {
    index.push(0, at(s + 1, 0), at(s, 0));
    for (let ring = 0; ring + 1 < rings.length; ring++) index.push(at(s, ring), at(s + 1, ring), at(s + 1, ring + 1), at(s, ring), at(s + 1, ring + 1), at(s, ring + 1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// A faceted boulder: an icosphere pushed in and out by a hash of each corner, squashed, so every face catches the light differently.
function boulderGeometry(radius: number, rand: Rand, squash: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, 1);
  const seed = rand(0, 1000);
  const pos = g.getAttribute('position'), p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const h = Math.sin(p.x * 12.9898 / radius + p.y * 78.233 / radius + p.z * 37.719 / radius + seed) * 43758.5453;
    const k = 0.78 + 0.4 * (h - Math.floor(h));
    // Flat-bottomed and sitting in the sand.
    pos.setXYZ(i, p.x * k, Math.max(-radius * 0.25, p.y * k * squash), p.z * k);
  }
  g.computeVertexNormals();
  return g;
}

// Sandstone strata: bands by height, darker toward the foot where the sand wears it.
function strata(radius: number, rand: Rand): (p: THREE.Vector3) => number {
  const offset = rand(0, 10), base = Math.floor(rand(0, STRATA.length));
  return (p) => {
    const band = Math.floor((p.y / radius) * 4 + offset);
    return shaded(STRATA[(base + band) % STRATA.length]!, 0.8 + 0.25 * smoothstep(-0.2, 0.8, p.y / radius));
  };
}

const euler = (x: number, y: number, z: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
// A prop's own random stream, from its position, so its look does not depend on the others.
const propRand = (p: Prop): Rand => {
  const rng = { rngState: (Math.floor(p.x * 131) * 7919 + Math.floor(p.y * 137)) | 0 };
  return (min = 0, max = 1) => min + nextRandom(rng) * (max - min);
};

function tank(place: Placer, p: Prop): void {
  const rand = propRand(p);
  const paint = FADED_PAINT[Math.floor(rand(0, FADED_PAINT.length))]!;
  // One stands, its neighbour lies toppled and half sunk.
  place(cyl(2, 2, 3.2, 14), [0, 1.6, 0], paint);
  place(cyl(0.3, 2.05, 0.6, 14), [0, 3.5, 0], shaded(paint, 0.85));
  for (const y of [0.9, 2.2]) place(cyl(2.04, 2.04, 0.12, 14), [0, y, 0], RUST);
  place(box(0.9, 1.2, 0.2), [0.8, 1.5, 1.92], SOOT);
  for (const y of [0.3, 0.9, 1.5, 2.1, 2.7]) place(box(0.5, 0.05, 0.05), [-1.2, y, 1.6], DARK_METAL);
  for (const x of [-1.45, -0.95]) place(box(0.05, 3.1, 0.05), [x, 1.55, 1.6], DARK_METAL);
  if (p.solo) return;
  place(cyl(1.4, 1.4, 4, 12), [4.2, 0.9, 1], shaded(paint, 0.9), euler(0, 0.4, Math.PI / 2));
  place(cyl(1.42, 1.42, 0.1, 12), [4.2, 0.9, 1], RUST, euler(0, 0.4, Math.PI / 2));
}

function waterTower(place: Placer): void {
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const legs = [[1, 1], [1, -1], [-1, -1], [-1, 1]] as const;
  for (let k = 0; k < 4; k++) {
    const [x, z] = legs[k]!, [nx, nz] = legs[(k + 1) % 4]!;
    beam(place, v(x * 1.3, 0, z * 1.3), v(x * 0.9, 6, z * 0.9), 0.14, RUST);
    beam(place, v(x * 1.2, 1.5, z * 1.2), v(nx * 1.05, 4.5, nz * 1.05), 0.06, DARK_METAL);
    beam(place, v(x * 1.05, 4.5, z * 1.05), v(nx * 1.2, 1.5, nz * 1.2), 0.06, DARK_METAL);
  }
  place(cyl(1.7, 1.7, 2.2, 14), [0, 7.1, 0], 0x8a8478);
  place(cyl(1.75, 1.75, 0.12, 14), [0, 6.1, 0], RUST);
  place(cyl(0.1, 1.85, 0.8, 14), [0, 8.6, 0], shaded(RUST, 1.1));
  place(box(2.2, 0.05, 0.3), [0, 6.05, 1.75], DARK_METAL);
  place(cyl(0.12, 0.12, 6, 6), [0.3, 3, 0.3], DARK_METAL);
}

function billboard(place: Placer, p: Prop): void {
  const rand = propRand(p);
  // The right leg snapped and the frame fell back: its lower right corner in the sand, its top left corner propped on the bent left leg.
  const tilt = euler(-0.95, 0, -0.3);
  const corner = new THREE.Vector3(2.6, -1.3, 0).applyQuaternion(tilt);
  const centre = new THREE.Vector3(0, 0.02 - corner.y, 0);
  const onFrame = (x: number, y: number, z: number): [number, number, number] => new THREE.Vector3(x, y, z).applyQuaternion(tilt).add(centre).toArray();
  const prop = new THREE.Vector3(...onFrame(-2.3, 1.2, -0.2));
  beam(place, new THREE.Vector3(prop.x - 0.3, 0, prop.z + 0.9), new THREE.Vector3(prop.x - 0.3, prop.y * 0.6, prop.z + 0.4), 0.25, RUST);
  beam(place, new THREE.Vector3(prop.x - 0.3, prop.y * 0.6, prop.z + 0.4), prop.clone().setY(prop.y + 0.25), 0.22, shaded(RUST, 0.85));
  place(box(0.25, 1.1, 0.25), [2.0, 0.55, 1.2], RUST);
  place(box(0.22, 0.12, 0.22), [2.02, 1.12, 1.22], shaded(RUST, 0.7), euler(0.3, 0, 0.4));
  // The broken-off top of the right leg, lying in the sand.
  place(box(0.25, 2.6, 0.25), [2.9, 0.13, 2.4], shaded(RUST, 0.9), euler(Math.PI / 2, rand(-0.4, 0.4), 0).multiply(euler(0, 0, 0.3)));
  place(box(5.2, 2.6, 0.12), centre.toArray(), 0x4e4740, tilt);
  for (const y of [-0.8, 0.5]) place(box(5.3, 0.1, 0.14), onFrame(0, y, -0.14), DARK_METAL, tilt);
  for (const x of [-1.6, 0.2, 1.9]) place(box(0.08, 2.5, 0.12), onFrame(x, 0, -0.14), DARK_METAL, tilt);
  // Faded, peeling boards; one fell off and lies in front.
  const colors = [0xc8b89a, 0x9a4030, 0x5a7080, 0xd0c4a0];
  const missing = Math.floor(rand(0, 3));
  for (let i = 0; i < 3; i++) {
    const color = shaded(colors[Math.floor(rand(0, colors.length))]!, rand(0.75, 0.95));
    if (i === missing) place(box(1.6, 0.03, 2.3), [-1.7 + i * 1.7 + rand(-0.3, 0.3), 0.04, 2.6], color, euler(rand(-0.05, 0.05), rand(-0.5, 0.5), 0.08));
    else place(box(1.6, 2.3 * (i === 2 ? rand(0.6, 0.9) : 1), 0.03), onFrame(-1.7 + i * 1.7, i === 2 ? 0.2 : 0, 0.08), color, tilt);
  }
}

function plane(place: Placer, p: Prop): void {
  const rand = propRand(p);
  // A fuselage section sunk to the windows, its torn end open and burnt, one broken wing angled into the sand.
  const along = euler(0, 0, Math.PI / 2);
  // Along the cylinder, local -y points to the torn end at +x.
  place(cyl(1.5, 1.5, 8, 14), [0, 0.7, 0], (q) => new THREE.Color(PLANE_SKIN).multiplyScalar(0.9 + 0.12 * hash2(Math.round(q.y), Math.round(Math.atan2(q.z, q.x) * 2)))
    .lerp(new THREE.Color(SOOT), 0.85 * smoothstep(-2, -4, q.y)).getHex(), along);
  place(cyl(1.3, 1.3, 0.1, 14), [4.02, 0.7, 0], SOOT, along);
  place(cyl(1.5, 0.6, 2.5, 14), [-5.2, 0.9, 0], shaded(PLANE_SKIN, 0.92), along);
  for (let i = 0; i < 9; i++) place(box(0.3, 0.35, 0.06), [-3.4 + i * 0.8, 1.6, 1.32], 0x2a3036, euler(-0.5, 0, 0));
  place(box(6, 0.04, 1.4), [0, 1.25, 1.1], 0x8a3a2a, euler(0.25, 0, 0));
  // Span along -z, tip drooping into the sand, the leading edge toward the nose.
  const tilt = euler(0, Math.PI / 2, 0).multiply(euler(rand(-0.06, 0.06), 0, -0.28));
  const root = new THREE.Vector3(-1.9, 1.05, -1.1);
  const onWing = (x: number, y: number, z: number): [number, number, number] => new THREE.Vector3(x, y, z).applyQuaternion(tilt).add(root).toArray();
  wing(place, rand, onWing(0, 0, 0), tilt);
  // A flap torn half off the trailing edge, and spars poking out of the break.
  place(box(1.8, 0.05, 0.55), onWing(2.6, -0.25, 2.6), shaded(PLANE_SKIN, 0.75), tilt.clone().multiply(euler(0.6, 0.1, 0)));
  for (const z of [0.7, 1.4]) place(box(0.7, 0.06, 0.06), onWing(WING_SPAN - 0.1, 0, z), DARK_METAL, tilt.clone().multiply(euler(0, rand(-0.3, 0.3), rand(-0.2, 0.2))));
  place(box(1.6, 2.2, 0.15), [5.3, 0.9, 1.4], shaded(PLANE_SKIN, 0.8), euler(0.2, 0.6, 0.5));
}
const PLANE_SKIN = 0x9c988e;
const WING_SPAN = 6.2;

// A tapered, swept wing with a thick root and a jagged broken tip: span along +x, chord along +z, leading edge at z = 0.
// Built panel by panel so each skin panel keeps its own flat tone.
function wing(place: Placer, rand: Rand, at: [number, number, number], rotation: THREE.Quaternion): void {
  const stations = 6, chords = 5;
  const chordAt = (u: number): number => 2.8 - 1.4 * u, sweep = (u: number): number => 0.9 * u, thick = (u: number): number => 0.34 - 0.22 * u;
  const breakAt = Array.from({ length: chords + 1 }, () => 1 - rand(0, 0.16));
  // Thickest a third of the way back, thin at both edges.
  const profile = (v: number): number => 2.6 * Math.sqrt(v) * (1 - v);
  const point = (i: number, j: number, side: number): THREE.Vector3 => {
    const u = i === stations ? breakAt[j]! : i / stations, v = j / chords;
    return new THREE.Vector3(u * WING_SPAN, thick(u) * profile(v) * (side > 0 ? 0.7 : -0.3), sweep(u) + v * chordAt(u));
  };
  type Quad = [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  const up = new THREE.Vector3(0, 1, 0), down = new THREE.Vector3(0, -1, 0), tip = new THREE.Vector3(1, 0, 0), base = new THREE.Vector3(-1, 0, 0);
  const sheet = (quads: Quad[], color: number): void => {
    const positions: number[] = [];
    for (const [a, b, c, d, out] of quads) {
      const flip = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).dot(out) < 0;
      for (const q of flip ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) positions.push(q.x, q.y, q.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.computeVertexNormals();
    place(g, at, color, rotation);
  };
  for (let i = 0; i < stations; i++) {
    const u = (i + 0.5) / stations;
    // Soot at the burnt root and the break, sand dust drifted over the low outer half.
    const soot = Math.max(0.75 * (1 - smoothstep(0, 0.35, u)), 0.55 * smoothstep(0.75, 1, u));
    for (let j = 0; j < chords; j++) {
      const tone = new THREE.Color(PLANE_SKIN).multiplyScalar(j === 0 ? 0.72 : rand(0.74, 1.04))
        .lerp(new THREE.Color(SAND_DRIFT), rand(0, 0.5) * smoothstep(0.35, 0.9, u)).lerp(new THREE.Color(SOOT), Math.min(1, soot * rand(0.6, 1.2)));
      const quads: Quad[] = [[point(i, j, 1), point(i + 1, j, 1), point(i + 1, j + 1, 1), point(i, j + 1, 1), up]];
      if (i === stations - 1) quads.push([point(stations, j, 1), point(stations, j + 1, 1), point(stations, j + 1, -1), point(stations, j, -1), tip]);
      if (i === 0) quads.push([point(0, j, 1), point(0, j + 1, 1), point(0, j + 1, -1), point(0, j, -1), base]);
      sheet(quads, tone.getHex());
    }
  }
  const under: Quad[] = [];
  for (let i = 0; i < stations; i++) for (let j = 0; j < chords; j++) under.push([point(i, j, -1), point(i + 1, j, -1), point(i + 1, j + 1, -1), point(i, j + 1, -1), down]);
  sheet(under, shaded(PLANE_SKIN, 0.5));
}

// A stable 0..1 hash of two integers, for per-panel tones.
function hash2(a: number, b: number): number {
  const h = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return h - Math.floor(h);
}

function deadTree(place: Placer, p: Prop): void {
  const rand = propRand(p);
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const h = rand(2.2, 3.4);
  place(cyl(0.08, 0.2, h, 6), [0, h / 2, 0], DEAD_WOOD, euler(rand(-0.1, 0.1), 0, rand(-0.1, 0.1)));
  const branches = Math.round(rand(3, 6));
  for (let i = 0; i < branches; i++) {
    const a = rand(0, 2 * Math.PI), y = h * rand(0.45, 0.95), len = rand(0.7, 1.5);
    const end = v(Math.cos(a) * len, y + len * rand(0.3, 0.9), Math.sin(a) * len);
    beam(place, v(0, y, 0), end, 0.07, shaded(DEAD_WOOD, rand(0.85, 1.1)));
    beam(place, end, end.clone().add(v(Math.cos(a + 0.8) * 0.5, 0.35, Math.sin(a + 0.8) * 0.5)), 0.035, DEAD_WOOD);
  }
}

function pool(place: Placer): void {
  // A cracked, empty pool: a concrete rim round a stained floor and a damp patch at the deep end.
  place(box(6.4, 0.03, 4.4), [0, 0.015, 0], POOL_FLOOR);
  for (const [x, z, w, d] of [[0, 2.2, 6.8, 0.4], [0, -2.2, 6.8, 0.4], [3.2, 0, 0.4, 4.4], [-3.2, 0, 0.4, 4.4]] as const) place(box(w, 0.28, d), [x, 0.14, z], CONCRETE_POOL);
  place(box(1.6, 0.26, 0.38), [1.6, 0.13, 2.6], shaded(CONCRETE_POOL, 0.8), euler(0, 0.3, 0.12));
  for (const x of [2.2, 2.6]) place(box(0.05, 0.6, 0.05), [x, 0.4, 2.15], STEEL_RAIL);
}
const STEEL_RAIL = 0x9a9a94;

function pipe(place: Placer): void {
  // A broken main, half buried, leaking into a dark wet patch where the greenery grows.
  const along = euler(0, 0, Math.PI / 2);
  place(cyl(0.4, 0.4, 7, 10), [0, 0.2, 0], RUST, along);
  place(cyl(0.55, 0.55, 0.15, 10), [-1.5, 0.2, 0], DARK_METAL, along);
  place(cyl(0.55, 0.55, 0.15, 10), [3.5, 0.2, 0], DARK_METAL, along);
  place(cyl(0.4, 0.4, 2, 10), [-5, 0.1, 0.7], shaded(RUST, 0.85), euler(0, 0.5, Math.PI / 2 + 0.1));
}

const CLUTTER_CHUNK_M = 40;
const PEBBLE_COLORS_3D = [0x8a7a6a, 0x6e6258, 0xa39282, 0x7d5a42, 0xb8a58c, 0x9c6e4c];
const ROCK_COLORS = [0x8a7c6c, 0x76695c, 0x9a8a78, 0x80624a];
const SCRAP_COLORS = [0x7a4026, 0x8a5236, 0x5e4430, 0x8a8a86, 0x5a5650];
const TUFT_COLORS = [0xa08a5a, 0x8a7444, 0xb09a68, 0x7a6a40];
const TUFT_BLADES = 5;

const euler3 = (x: number, y: number, z: number): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));

function drawClutter(c: Clutter, place: Placer, rand: Rand): void {
  const euler = euler3;
  const pick = (colors: readonly number[]): number => colors[Math.floor(rand(0, colors.length))]!;
  const tilt = (): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(rand(-0.4, 0.4), rand(0, Math.PI), rand(-0.4, 0.4)));
  switch (c.type) {
    case 'pebbles':
      for (let k = 0; k < 3; k++) {
        const r = rand(0.07, 0.15), g = new THREE.OctahedronGeometry(r, 0);
        g.scale(1, rand(0.45, 0.7), rand(0.7, 1));
        place(g, [rand(-0.35, 0.35), r * 0.25, rand(-0.35, 0.35)], pick(PEBBLE_COLORS_3D), tilt());
      }
      return;
    case 'rock': {
      const r = rand(0.16, 0.42), g = new THREE.DodecahedronGeometry(r, 0);
      g.scale(1, rand(0.5, 0.75), rand(0.7, 1));
      place(g, [0, r * 0.2, 0], pick(ROCK_COLORS), tilt());
      if (rand() < 0.6) place(new THREE.OctahedronGeometry(r * 0.4, 0).scale(1, 0.6, 1), [r * 1.3, r * 0.1, rand(-r, r)], pick(ROCK_COLORS), tilt());
      return;
    }
    case 'scrap': {
      const kind = rand();
      if (kind < 0.5) {
        // A bent plate: two leaves meeting at a fold.
        const w = rand(0.25, 0.5), d = rand(0.18, 0.35), color = pick(SCRAP_COLORS), fold = rand(0.3, 0.8);
        place(box(w, 0.025, d), [0, 0.03, 0], color, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 0.05)));
        place(box(w * 0.6, 0.025, d), [w * 0.5 + 0.08, 0.06, 0], color, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, fold)));
      } else if (kind < 0.9) {
        place(cyl(0.04, 0.04, rand(0.4, 0.8), 5), [0, 0.03, 0], pick(SCRAP_COLORS), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, rand(-0.1, 0.1))));
        place(box(0.08, 0.04, 0.08), [rand(-0.2, 0.2), 0.02, 0.2], DARK_METAL);
      } else {
        // A tyre half sunk in the sand.
        place(new THREE.TorusGeometry(0.22, 0.08, 4, 8), [0, 0.02, 0], TYRE, new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + rand(-0.2, 0.2), 0, 0)));
      }
      return;
    }
    case 'boulder': {
      const r = rand(0.25, 0.55);
      place(boulderGeometry(r, rand, rand(0.6, 0.9)), [0, 0, 0], strata(r, rand), euler(0, rand(0, 6), 0));
      if (rand() < 0.5) place(boulderGeometry(r * 0.45, rand, 0.7), [r * 1.2, 0, rand(-r, r)], strata(r * 0.45, rand));
      return;
    }
    case 'barrels':
      for (let k = 0, n = Math.round(rand(1, 3)); k < n; k++) {
        const color = pick(BARREL_COLORS), toppled = rand() < 0.35;
        const z = rand(-0.3, 0.3);
        place(cyl(0.28, 0.28, 0.85, 8), toppled ? [k * 0.6, 0.28, z] : [k * 0.6, 0.425, z], color, toppled ? euler(Math.PI / 2, rand(0, Math.PI), 0) : undefined);
        if (!toppled) place(cyl(0.285, 0.285, 0.05, 8), [k * 0.6, 0.6, z], RUST);
      }
      return;
    case 'sandbags':
      for (let row = 0; row < 2; row++) {
        for (let k = 0; k < 5 - row; k++) {
          place(box(0.5, 0.2, 0.3), [(k - 2 + row * 0.5) * 0.48, 0.1 + row * 0.19, 0], shaded(SANDBAG, rand(0.85, 1.1)), euler(0, rand(-0.15, 0.15), rand(-0.05, 0.05)));
        }
      }
      return;
    case 'skeleton':
      skeleton(place, rand);
      return;
    case 'basalt': {
      // Columns of cooled lava, broken off at different heights, the tallest in the middle.
      for (let k = 0, n = Math.round(rand(2, 6)); k < n; k++) {
        const r = rand(0.13, 0.24), a = rand(0, 2 * Math.PI), d = k === 0 ? 0 : rand(0.2, 0.45), h = rand(0.2, 0.85) * (k === 0 ? 1.2 : 1 - d);
        const color = pick(BASALT);
        place(cyl(r, r * 1.08, h, 6), [Math.cos(a) * d, h / 2, Math.sin(a) * d], (q) => shaded(color, q.y > 0 ? 1.45 : 0.9), euler(rand(-0.06, 0.06), rand(0, 1), rand(-0.06, 0.06)));
      }
      if (rand() < 0.5) place(boulderGeometry(rand(0.12, 0.22), rand, 0.7), [rand(-0.6, 0.6), 0, rand(-0.6, 0.6)], pick(BASALT), euler(0, rand(0, 6), 0));
      return;
    }
    case 'robotWreck': {
      const { body, radius } = wreckBody(c.variant ?? 0);
      place(body.clone(), [0, -radius * 0.25, 0], 'own', euler(0, 0, rand(1.1, 1.5)));
      return;
    }
    case 'tuft': {
      const color = pick(TUFT_COLORS);
      for (let k = 0; k < TUFT_BLADES; k++) {
        const h = rand(0.18, 0.4), a = (k / TUFT_BLADES) * 2 * Math.PI + rand(-0.3, 0.3);
        const g = new THREE.ConeGeometry(0.025, h, 3, 1, true);
        g.translate(0, h / 2, 0);
        place(g, [Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05], shaded(color, rand(0.85, 1.15)), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5)));
      }
      return;
    }
  }
}

const WRECK_KINDS = ['worker', 'soldier', 'heavy'] as const;
const WRECK_RUST = 0x6b4a32;
const WRECK_RUST_SHARE = 0.7;
const WRECK_DARKEN = 0.7;
const wreckBodies = new Map<number, { body: THREE.BufferGeometry; radius: number }>();

// A robot body burnt down to rust: built once per kind, then cloned for each wreck.
function wreckBody(variant: number): { body: THREE.BufferGeometry; radius: number } {
  let wreck = wreckBodies.get(variant);
  if (wreck) return wreck;
  const model = buildModel(WRECK_KINDS[variant] ?? 'worker');
  const body = withPaintedTeam(model), col = body.getAttribute('color');
  const rust = new THREE.Color(WRECK_RUST), c = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    c.fromBufferAttribute(col, i).lerp(rust, WRECK_RUST_SHARE).multiplyScalar(WRECK_DARKEN);
    col.setXYZ(i, c.r, c.g, c.b);
  }
  wreck = { body, radius: model.radius };
  wreckBodies.set(variant, wreck);
  return wreck;
}

// The team panels are part of the hull's shape: without them the wreck would show holes.
function withPaintedTeam(model: { body: THREE.BufferGeometry; team: THREE.BufferGeometry | null }): THREE.BufferGeometry {
  if (!model.team) return model.body.clone();
  const team = model.team.clone(), n = team.getAttribute('position').count, rust = new THREE.Color(WRECK_RUST);
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([rust.r, rust.g, rust.b], i * 3);
  team.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return mergeGeometries([model.body.clone(), team])!;
}

// Lying flat along x, head towards +x, nothing taller than a hand's width so units walk over it.
function skeleton(place: Placer, rand: Rand): void {
  const bone = (): number => shaded(BONE, rand(0.85, 1));
  const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  const limb = (from: THREE.Vector3, to: THREE.Vector3): void => {
    const bend = v((from.x + to.x) / 2 + rand(-0.04, 0.04), 0.04, (from.z + to.z) / 2 + rand(-0.06, 0.06));
    beam(place, from, bend, 0.035, bone());
    beam(place, bend, to, 0.03, bone());
  };
  const skull = ball(0.11);
  skull.scale(1.15, 0.8, 0.95);
  place(skull, [0.5, 0.09, 0], bone());
  place(box(0.08, 0.04, 0.12), [0.6, 0.03, 0], shaded(BONE, 0.7));
  for (let k = 0; k < 6; k++) place(box(0.07, 0.05, 0.06), [0.36 - k * 0.1, 0.03, 0], bone());
  for (let k = 0; k < 5; k++) {
    const x = 0.3 - k * 0.06, len = 0.2 - k * 0.015;
    for (const side of [-1, 1]) place(box(0.025, 0.025, len), [x, 0.06, side * len * 0.45], bone(), euler(side * 0.5, 0, 0));
  }
  place(box(0.12, 0.05, 0.24), [-0.24, 0.03, 0], bone());
  limb(v(0.32, 0.03, 0.14), v(0.0, 0.02, 0.24));
  limb(v(0.32, 0.03, -0.14), v(0.02, 0.02, -0.26));
  limb(v(-0.28, 0.03, 0.08), v(-0.85, 0.02, 0.14));
  // One leg dragged off by scavengers.
  limb(v(-0.4, 0.03, -0.35), v(-0.95, 0.02, -0.5 + rand(-0.1, 0.1)));
}

// Merged by square chunk, so the camera culls what it does not see; each chunk keeps its items in plan order
// (shuffled by the plan) so that drawing a prefix thins it evenly.
function createChunks<T extends { x: number; y: number; rotation: number; scale: number }>(
  items: T[], draw: (item: T, place: Placer, rand: Rand) => void, material: THREE.Material, seed: number,
): { group: THREE.Group; setDensity(fraction: number): void } {
  const chunks = new Map<string, { builder: Builder; ends: number[] }>();
  const rng = { rngState: seed };
  const rand: Rand = (min = 0, max = 1) => min + nextRandom(rng) * (max - min);
  const local = new THREE.Matrix4(), world = new THREE.Matrix4();
  for (const c of items) {
    const key = `${Math.floor(c.x / CLUTTER_CHUNK_M)},${Math.floor(c.y / CLUTTER_CHUNK_M)}`;
    let chunk = chunks.get(key);
    if (!chunk) chunks.set(key, chunk = { builder: new Builder(), ends: [] });
    const builder = chunk.builder;
    world.compose(new THREE.Vector3(c.x, 0, c.y), new THREE.Quaternion().setFromAxisAngle(Y, c.rotation), new THREE.Vector3(c.scale, c.scale, c.scale));
    draw(c, (geometry, at, color, rotation) => {
      local.compose(new THREE.Vector3(...at), rotation ?? new THREE.Quaternion(), new THREE.Vector3(1, 1, 1));
      const matrix = new THREE.Matrix4().multiplyMatrices(world, local);
      if (color === 'own') builder.partOwnColors(geometry, matrix);
      else if (typeof color === 'number') builder.part(geometry, matrix, color);
      else builder.partColored(geometry, matrix, color);
    }, rand);
    chunk.ends.push(builder.vertices);
  }
  const group = new THREE.Group();
  const meshes: { mesh: THREE.Mesh; ends: number[] }[] = [];
  for (const { builder, ends } of chunks.values()) {
    const mesh = new THREE.Mesh(builder.build(), material);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    meshes.push({ mesh, ends });
  }
  return {
    group,
    setDensity(fraction: number): void {
      group.visible = fraction > 0;
      for (const { mesh, ends } of meshes) mesh.geometry.setDrawRange(0, ends[Math.max(0, Math.ceil(ends.length * fraction) - 1)] ?? 0);
    },
  };
}

const DRY_GRASS = 0xb0a060;
const GREEN_GRASS = 0x5fb02e;
const DRY_SHRUB = 0x7c7650;
const GREEN_SHRUB = 0x3d8c26;
const SUCCULENT = 0x6a8a72;
const CACTUS = 0x4f6a3a;
const GRASS_BLADES = 7;
const FERN = 0x2f8a2c;
const BUSHES = [0x3a8f30, 0x2b7228, 0x5c9a2c, 0x3f7f3a] as const;
const PALM_TRUNK = 0x7a5c3a;
const PALM_FROND = 0x4fa034;
const PETALS = [0xe8485e, 0xf4c43c, 0xf28a22, 0xc45ad8, 0xf2f0e6] as const;
const SWAY = 0.05;

// Turns a blade standing along +Y to lean `tilt` radians from upright toward heading `a`, its flat side facing up.
function outward(a: number, tilt: number): THREE.Quaternion {
  const lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, -1), tilt);
  return new THREE.Quaternion().setFromAxisAngle(Y, -a).multiply(lean).multiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.PI / 2));
}

function drawPlant(p: Plant, place: Placer, rand: Rand): void {
  const tint = (dry: number, green: number): number => new THREE.Color(dry).lerp(new THREE.Color(green), p.lush).multiplyScalar(rand(0.85, 1.12)).getHex();
  const euler = euler3;
  switch (p.type) {
    case 'grass':
      for (let k = 0; k < GRASS_BLADES; k++) {
        const h = rand(0.25, 0.55) * (0.8 + p.lush * 0.5), a = rand(0, 2 * Math.PI);
        const g = new THREE.ConeGeometry(0.03, h, 3, 1, true);
        g.translate(0, h / 2, 0);
        place(g, [Math.cos(a) * 0.08, 0, Math.sin(a) * 0.08], tint(DRY_GRASS, GREEN_GRASS), euler(Math.sin(a) * 0.45, 0, -Math.cos(a) * 0.45));
      }
      return;
    case 'shrub': {
      // Twigs fanning out of one root, leaf tufts at their tips: sparse and brown when dry, fuller near water.
      const twigs = Math.round(rand(5, 8)), leaves = 0.4 + p.lush * 0.6;
      for (let k = 0; k < twigs; k++) {
        const a = (k / twigs) * 2 * Math.PI + rand(-0.3, 0.3), len = rand(0.45, 0.8) * (0.8 + p.lush * 0.4), tilt = rand(0.5, 0.9);
        const tip = new THREE.Vector3(Math.cos(a) * Math.sin(tilt) * len, Math.cos(tilt) * len, Math.sin(a) * Math.sin(tilt) * len);
        place(cyl(0.008, 0.02, len, 3).translate(0, len / 2, 0), [0, 0, 0], shaded(DEAD_WOOD, rand(0.8, 1.1)), new THREE.Quaternion().setFromUnitVectors(Y, tip.clone().normalize()));
        if (rand() > leaves) continue;
        const r = rand(0.14, 0.26) * (0.8 + p.lush * 0.5), g = new THREE.IcosahedronGeometry(r, 0);
        g.scale(1, rand(0.55, 0.8), 1);
        place(g, [tip.x, tip.y, tip.z], tint(DRY_SHRUB, GREEN_SHRUB), euler(rand(0, 1), rand(0, 3), 0));
      }
      return;
    }
    case 'deadTree': {
      // A small leafless tree, bleached and split, a crook in each branch.
      const h = rand(1.2, 2);
      place(cyl(0.04, 0.09, h, 5), [0, h / 2, 0], DEAD_WOOD, euler(rand(-0.15, 0.15), 0, rand(-0.15, 0.15)));
      for (let k = 0, n = Math.round(rand(2, 4)); k < n; k++) {
        const a = rand(0, 2 * Math.PI), y = h * rand(0.5, 0.95), len = rand(0.4, 0.8);
        const end = new THREE.Vector3(Math.cos(a) * len, y + len * rand(0.4, 0.9), Math.sin(a) * len);
        beam(place, new THREE.Vector3(0, y, 0), end, 0.035, shaded(DEAD_WOOD, rand(0.9, 1.25)));
        beam(place, end, end.clone().add(new THREE.Vector3(Math.cos(a + 0.9) * 0.3, 0.25, Math.sin(a + 0.9) * 0.3)), 0.02, DEAD_WOOD);
      }
      return;
    }
    case 'succulent':
      // A rosette of thick pointed leaves, the outer ones lying flatter.
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * 2 * Math.PI + rand(-0.2, 0.2), outer = k % 2 === 0, h = outer ? 0.55 : 0.4;
        const g = new THREE.ConeGeometry(0.06, h, 3);
        g.translate(0, h / 2, 0);
        place(g, [0, 0.02, 0], shaded(SUCCULENT, rand(0.85, 1.1)), euler(Math.sin(a) * (outer ? 1.0 : 0.5), 0, -Math.cos(a) * (outer ? 1.0 : 0.5)));
      }
      return;
    case 'fern':
      // Fronds arching out of a crown, flattened into blades.
      for (let k = 0, n = Math.round(rand(6, 9)); k < n; k++) {
        const a = (k / n) * 2 * Math.PI + rand(-0.25, 0.25), len = rand(0.5, 0.85), g = new THREE.ConeGeometry(0.09, len, 4, 1);
        g.scale(1, 1, 0.25).translate(0, len / 2, 0);
        place(g, [0, 0.02, 0], shaded(FERN, rand(0.8, 1.15)), outward(a, rand(0.8, 1.15)));
      }
      return;
    case 'flower': {
      for (let k = 0; k < 4; k++) {
        const h = rand(0.2, 0.4), a = rand(0, 2 * Math.PI), g = new THREE.ConeGeometry(0.03, h, 3, 1, true);
        g.translate(0, h / 2, 0);
        place(g, [Math.cos(a) * 0.06, 0, Math.sin(a) * 0.06], shaded(GREEN_GRASS, rand(0.85, 1.1)), euler(Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4));
      }
      const petal = PETALS[Math.floor(rand(0, PETALS.length))]!;
      for (let k = 0, n = Math.round(rand(3, 6)); k < n; k++) {
        const a = rand(0, 2 * Math.PI), d = rand(0.05, 0.22), h = rand(0.3, 0.55);
        place(cyl(0.01, 0.012, h, 3), [Math.cos(a) * d, h / 2, Math.sin(a) * d], GREEN_SHRUB);
        place(ball(rand(0.05, 0.08), 0), [Math.cos(a) * d, h, Math.sin(a) * d], shaded(petal, rand(0.9, 1.1)));
      }
      return;
    }
    case 'bush':
      // A few leafy masses heaped together.
      for (let k = 0, n = Math.round(rand(3, 6)); k < n; k++) {
        const a = rand(0, 2 * Math.PI), d = rand(0, 0.35), r = rand(0.3, 0.55), g = new THREE.IcosahedronGeometry(r, 1);
        g.scale(1, rand(0.65, 0.85), 1);
        place(g, [Math.cos(a) * d, r * 0.6, Math.sin(a) * d], shaded(BUSHES[Math.floor(rand(0, BUSHES.length))]!, rand(0.75, 1.1)), euler(rand(0, 1), rand(0, 3), 0));
      }
      return;
    case 'palm': {
      // A low palm: a leaning trunk in rings, a crown of drooping fronds.
      const h = rand(1.6, 2.4), lean = rand(0.1, 0.3), rings = 4;
      let top = new THREE.Vector3();
      for (let k = 0; k < rings; k++) {
        const next = new THREE.Vector3(Math.sin(lean * (k + 1) / rings) * h * 0.35 * (k + 1) / rings, h * (k + 1) / rings, 0);
        beam(place, top, next, 0.13 - k * 0.015, shaded(PALM_TRUNK, k % 2 ? 0.85 : 1.05));
        top = next;
      }
      // Each frond arches: a broad base rising out of the crown, then a tapering tip falling away.
      for (let k = 0, n = Math.round(rand(7, 10)); k < n; k++) {
        const a = (k / n) * 2 * Math.PI + rand(-0.2, 0.2), rise = rand(0.8, 1.1), color = shaded(PALM_FROND, rand(0.8, 1.15));
        const base = rand(0.5, 0.7), tip = rand(0.6, 0.85);
        place(box(0.26, base, 0.03).translate(0, base / 2, 0), [top.x, top.y, top.z], color, outward(a, rise));
        const bend = new THREE.Vector3(Math.cos(a) * Math.sin(rise), Math.cos(rise), Math.sin(a) * Math.sin(rise)).multiplyScalar(base).add(top);
        const g = new THREE.ConeGeometry(0.15, tip, 4, 1);
        g.scale(1, 1, 0.2).translate(0, tip / 2, 0);
        place(g, [bend.x, bend.y, bend.z], color, outward(a, rise + rand(0.7, 1)));
      }
      return;
    }
    case 'cactus': {
      const h = rand(1, 1.8), color = tint(0x6a7040, CACTUS);
      place(cyl(0.13, 0.16, h, 6), [0, h / 2, 0], color);
      place(ball(0.13, 0), [0, h, 0], color);
      for (const side of rand() < 0.5 ? [1] : [1, -1]) {
        const y = h * rand(0.35, 0.6), up = rand(0.3, 0.6);
        place(cyl(0.08, 0.08, 0.3, 5), [side * 0.22, y, 0], color, euler(0, 0, Math.PI / 2));
        place(cyl(0.08, 0.09, up, 5), [side * 0.36, y + up / 2, 0], color);
      }
      return;
    }
  }
}

// Plants bend with the wind, more at the tip than at the root; the merged geometry is in world space, so its height is y.
function plantMaterial(time: { value: number }): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float sway = ${SWAY.toFixed(3)} * min(transformed.y, 1.5);
        transformed.x += sway * sin(uTime * 1.7 + transformed.x * 0.31 + transformed.z * 0.23);
        transformed.z += sway * 0.6 * sin(uTime * 1.3 + transformed.x * 0.19);`);
  };
  return material;
}

// Ground stains: soot round craters and rubble heaps, damp sand and puddles where pipes and pools leak.
// Painted into a texture the ground shader blends in, so they take the ground's light and shadows at no extra draw call.
// Each is a ragged disc, solid out to `solid` of its radius, then fading out.
function createStainTexture(plan: DecorPlan, map: GameMap): THREE.CanvasTexture {
  const px = Math.min(STAIN_MAX_PX, Math.ceil(map.size * STAIN_PX_PER_M)), k = px / map.size;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d')!;
  const stain = (p: Prop, rand: Rand, lx: number, lz: number, radius: number, color: string, alpha: number, solid = 0): void => {
    const cos = Math.cos(p.rotation), sin = Math.sin(p.rotation);
    const x0 = (p.x + (lx * cos + lz * sin) * p.scale) * k, y0 = (p.y + (-lx * sin + lz * cos) * p.scale) * k, r = radius * p.scale * k;
    const gradient = ctx.createRadialGradient(x0, y0, 0, x0, y0, r * 1.1);
    gradient.addColorStop(0, `rgba(${color}, ${alpha})`);
    gradient.addColorStop(Math.max(solid, 0.05), `rgba(${color}, ${alpha})`);
    gradient.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    for (let s = 0; s < SCORCH_SIDES; s++) {
      const a = (s / SCORCH_SIDES) * 2 * Math.PI, rr = r * rand(0.7, 1.1);
      if (s) ctx.lineTo(x0 + Math.cos(a) * rr, y0 + Math.sin(a) * rr); else ctx.moveTo(x0 + Math.cos(a) * rr, y0 + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
  };
  for (const m of plan.meadows) {
    const p = { type: 'crater', x: m.x, y: m.y, rotation: 0, scale: 1 } as const;
    stain(p, propRand(p), 0, 0, (m.radius * MEADOW_STAIN_REACH) / 1.1, MEADOW_RGB, m.pond === undefined ? 0.38 : 0.6, 0.45);
    // Damp ground around the water.
    if (m.pond !== undefined) stain(p, propRand(p), 0, 0, m.pond * 1.45, POND_SHORE_RGB, 0.6, 0.75);
  }
  for (const j of plan.jungles) {
    for (const c of j.discs) {
      const p = { type: 'crater', x: c.x, y: c.y, rotation: 0, scale: 1 } as const;
      stain(p, propRand(p), 0, 0, (c.radius * MEADOW_STAIN_REACH) / 1.1, JUNGLE_RGB, 0.75, 0.6);
    }
  }
  // Black volcanic earth reaches well past the crust, and its ash greys the sand further still.
  for (const [reach, rgb, alpha, solid] of [[2.3, ASH_RGB, 0.5, 0.5], [1.75, BLACK_EARTH_RGB, 0.84, 0.7]] as const) {
    for (const f of plan.lavaFields) {
      for (const c of f.discs) {
        const p = { type: 'crater', x: c.x + reach, y: c.y, rotation: 0, scale: 1 } as const;
        stain({ ...p, x: c.x }, propRand(p), 0, 0, c.radius * reach, rgb, alpha, solid);
      }
    }
  }
  // Skylight the walls hide from the ground at their foot: the shade that sets a building on the sand.
  for (const r of plan.ruins) {
    if (r.cover === 'rock') continue;
    const p = { type: 'crater', x: r.cx + 0.5, y: r.cy + 0.5, rotation: 0, scale: 1 } as const;
    stain(p, propRand(p), 0, 0, r.cover === 'site' ? 0.9 : CONTACT_RADIUS, CONTACT_RGB, CONTACT_ALPHA, 0.5);
  }
  for (const c of plan.clutter) {
    if (c.type !== 'robotWreck') continue;
    const p = { type: 'crater', x: c.x, y: c.y, rotation: c.rotation, scale: 1 } as const;
    stain(p, propRand(p), 0, 0, WRECK_SCORCH_RADIUS, SCORCH_RGB, 0.5, 0.3);
  }
  for (const p of plan.props) {
    if (p.x < 0 || p.y < 0 || p.x >= map.size || p.y >= map.size) continue;
    const rand = propRand(p);
    if (p.type === 'crater') stain(p, rand, 0, 0, SCORCH_RADIUS, SCORCH_RGB, 0.8, 0.55);
    if (p.type === 'rubble') stain(p, rand, 0, 0, SCORCH_RADIUS * 0.5, SCORCH_RGB, 0.55);
    if (p.type === 'pipe') { stain(p, rand, 4.6, 0, 2.6, WET_SAND_RGB, 0.7, 0.3); stain(p, rand, 4.9, 0.2, 1, PUDDLE_RGB, 0.85, 0.5); }
    if (p.type === 'pool') { stain(p, rand, -1.8, -0.9, 1.5, WET_SAND_RGB, 0.65, 0.3); stain(p, rand, -2, -1, 0.6, PUDDLE_RGB, 0.85, 0.5); }
  }
  // Clear border: the texture clamps to its edge over the ground past the map.
  ctx.clearRect(0, 0, px, 1); ctx.clearRect(0, px - 1, px, 1); ctx.clearRect(0, 0, 1, px); ctx.clearRect(px - 1, 0, 1, px);
  const texture = new THREE.CanvasTexture(canvas);
  texture.flipY = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const STAIN_PX_PER_M = 6;
const CONTACT_RGB = '58, 46, 36';
const CONTACT_ALPHA = 0.32;
const CONTACT_RADIUS = 1.35;
const STAIN_MAX_PX = 2048;
const SCORCH_RGB = '42, 36, 32';
const WRECK_SCORCH_RADIUS = 1.6;
const WET_SAND_RGB = '122, 98, 72';
const PUDDLE_RGB = '74, 86, 88';
const MEADOW_RGB = '84, 130, 48';
const POND_SHORE_RGB = '70, 72, 44';
const JUNGLE_RGB = '52, 92, 34';
const ASH_RGB = '74, 64, 58';
const BLACK_EARTH_RGB = '36, 32, 33';
// The green ground reaches a little past the lawn, so the grass does not stop on a hard edge.
const MEADOW_STAIN_REACH = 1.3;

const TRACK_GAUGE = 0.8;
const TRACK_WIDTH = 0.34;
const TRACK_Y = 0.015;
const TRACK_TREAD_M = 0.8;

function createTrackTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  // Soft across the width, with tread bars along it.
  const g = ctx.createLinearGradient(0, 0, 32, 0);
  g.addColorStop(0, 'rgba(255, 255, 255, 0)');
  g.addColorStop(0.2, 'rgba(255, 255, 255, 0.7)');
  g.addColorStop(0.8, 'rgba(255, 255, 255, 0.7)');
  g.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 32, 64);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)';
  for (let y = 0; y < 64; y += 16) {
    ctx.beginPath();
    ctx.moveTo(4, y); ctx.lineTo(16, y + 6); ctx.lineTo(28, y); ctx.lineTo(28, y + 5); ctx.lineTo(16, y + 11); ctx.lineTo(4, y + 5);
    ctx.closePath();
    ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Pairs of tyre ribbons along each track, fading at both ends and where sand has drifted over them.
function createTracks(tracks: Track[]): THREE.Mesh {
  const positions: number[] = [], uvs: number[] = [], colors: number[] = [];
  const rng = { rngState: SAND_TEXTURE_SEED + 4 };
  const rand: Rand = (min = 0, max = 1) => min + nextRandom(rng) * (max - min);
  for (const t of tracks) {
    const pts = t.points;
    const fades = pts.map(() => rand(0.35, 1));
    for (const side of [-1, 1]) {
      let v = 0;
      for (let k = 0; k + 1 < pts.length; k++) {
        const a = pts[k]!, b = pts[k + 1]!;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        const nx = -(b.y - a.y) / len, ny = (b.x - a.x) / len;
        const edge = (p: { x: number; y: number }, i: number, s: number): number[] => [p.x + nx * (side * TRACK_GAUGE + s * TRACK_WIDTH / 2), TRACK_Y, p.y + ny * (side * TRACK_GAUGE + s * TRACK_WIDTH / 2), i];
        const alpha = (i: number): number => fades[i]! * Math.min(1, i / 4, (pts.length - 1 - i) / 4);
        const quad = [edge(a, k, -1), edge(a, k, 1), edge(b, k + 1, 1), edge(b, k + 1, -1)];
        const vs = [v, v, v + len / TRACK_TREAD_M, v + len / TRACK_TREAD_M], us = [0, 1, 1, 0];
        // Ribbons run in every direction: wind each quad so that it faces up.
        const cross = (quad[1]![0]! - quad[0]![0]!) * (quad[3]![2]! - quad[0]![2]!) - (quad[1]![2]! - quad[0]![2]!) * (quad[3]![0]! - quad[0]![0]!);
        for (const q of cross < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
          const [x, y, z, i] = quad[q]!;
          positions.push(x!, y!, z!);
          uvs.push(us[q]!, vs[q]!);
          colors.push(0.3, 0.2, 0.12, alpha(i!) * 0.45);
        }
        v += len / TRACK_TREAD_M;
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ map: createTrackTexture(), vertexColors: true, transparent: true, depthWrite: false, roughness: 1 });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = -2;
  return mesh;
}

export function createDecor(plan: DecorPlan, map: GameMap): { group: THREE.Group; setDetail(props: boolean, clutter: number): void; update(seconds: number): void } {
  const group = new THREE.Group();
  const sand = createSandTexture(), macro = createMacroTexture(), stains = createStainTexture(plan, map);
  const props = createPropMesh(plan, map);
  const clutter = createChunks(plan.clutter, drawClutter, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), SAND_TEXTURE_SEED + 3);
  const time = { value: 0 };
  const plants = createChunks(plan.plants, drawPlant, plantMaterial(time), SAND_TEXTURE_SEED + 5);
  const lava = createLavaFields(plan.lavaFields, map, time);
  group.add(
    createGround(map, groundMaterial(sand, macro, stains, map.size)),
    createTracks(plan.tracks),
    createRoadMesh(plan),
    createPonds(plan.meadows, time),
    lava.crust,
    lava.details,
    props,
    clutter.group,
    plants.group,
  );
  if (plan.ruins.length) group.add(createRuinMesh(plan, map), createDrifts(plan, map));
  return {
    group,
    setDetail(on: boolean, density: number): void {
      props.visible = lava.details.visible = on;
      clutter.setDensity(on ? density : 0);
      plants.setDensity(on ? density : 0);
    },
    update(seconds: number): void {
      time.value = seconds;
    },
  };
}
