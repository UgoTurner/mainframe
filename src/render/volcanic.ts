import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { nextRandom } from '../sim/rng';
import type { GameMap } from '../sim/types';
import type { LavaField } from './decor';

const LAVA_STEP = 0.75;
const LAVA_Y = 0.02;
// The crust fades out past a disc's radius: heat is 1 at its centre, 0 on its rim, and the mesh reaches down to this.
const LAVA_MIN_HEAT = -0.3;
// Brighter than white, so the bloom picks the molten rock up.
const LAVA_GAIN = 1.5;
const LAVA_SEED = 0x1a7a;

const VENT_HEIGHT = 0.38;
const VENT_ROCK = 0x2c2729;
const VENT_LIP = 0x4a3a34;
const VENT_GLOW: readonly [number, number, number] = [2.2, 0.7, 0.12];
const SMOKE_PUFFS = 7;
const EMBERS = 5;

const LAVA_GLSL = `
  uniform float uTime;
  varying float vHeat;
  varying vec2 vLava;
  vec2 lvHash(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
  float lvNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(lvHash(i).x, lvHash(i + vec2(1.0, 0.0)).x, f.x), mix(lvHash(i + vec2(0.0, 1.0)).x, lvHash(i + vec2(1.0, 1.0)).x, f.x), f.y);
  }
  // Basalt plates: x is the distance to the nearest crack between two plates, y a number of its own for each plate.
  vec2 lvPlates(vec2 p) {
    vec2 n = floor(p), f = fract(p), nearest = vec2(0.0), cell = vec2(0.0);
    float best = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j)), r = g + lvHash(n + g) - f;
      float d = dot(r, r);
      if (d < best) { best = d; nearest = r; cell = g; }
    }
    best = 8.0;
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
      vec2 g = cell + vec2(float(i), float(j)), r = g + lvHash(n + g) - f;
      if (dot(nearest - r, nearest - r) > 0.00001) best = min(best, dot(0.5 * (nearest + r), normalize(r - nearest)));
    }
    return vec2(best, lvHash(n + cell).x);
  }
  // From the dull red of cooling rock to the yellow of the hottest melt.
  vec3 lvMelt(float heat) {
    return mix(mix(vec3(0.9, 0.1, 0.02), vec3(1.0, 0.5, 0.07), smoothstep(0.2, 0.7, heat)), vec3(1.0, 0.88, 0.42), smoothstep(0.75, 1.0, heat));
  }`;

const LAVA_COLOR = `
  float lvWarp = lvNoise(vLava * 0.35);
  // Ragged rim: the crust does not stop on the discs' outline.
  float lvCover = vHeat + (lvWarp - 0.5) * 0.3 + (lvNoise(vLava * 1.3) - 0.5) * 0.1;
  float lvHot = smoothstep(0.12, 0.6, lvCover);
  vec2 lvPlate = lvPlates(vLava * 0.55 + lvWarp * 0.6);
  vec2 lvChip = lvPlates(vLava * 1.9 + 3.7);
  vec3 lvRock = mix(vec3(0.03, 0.027, 0.03), vec3(0.085, 0.075, 0.078), lvPlate.y) * (0.8 + 0.3 * lvNoise(vLava * 6.0));
  // Plates dip toward their cracks, and finer fractures craze them.
  lvRock *= (0.5 + 0.5 * smoothstep(0.0, 0.16, lvPlate.x)) * (0.78 + 0.22 * smoothstep(0.0, 0.05, lvChip.x));
  // The cold rim crumbles into the black earth round it.
  lvRock = mix(vec3(0.02, 0.017, 0.018), lvRock, smoothstep(0.02, 0.32, lvCover));
  float lvWidth = mix(0.008, 0.045, lvHot);
  float lvCrack = (1.0 - smoothstep(0.0, lvWidth, lvPlate.x)) * smoothstep(0.02, 0.2, lvCover);
  // Pools where the crust gave way, dark floes drifting on them.
  float lvPool = smoothstep(0.6, 0.72, lvNoise(vLava * 0.22 + 11.0)) * smoothstep(0.35, 0.7, lvCover);
  float lvFlow = 0.6 * lvNoise(vLava * 1.1 + vec2(uTime * 0.05, -uTime * 0.03)) + 0.4 * lvNoise(vLava * 2.7 - uTime * 0.06);
  float lvMolten = max(lvCrack * (0.35 + 0.65 * lvHot), lvPool * (1.0 - 0.85 * smoothstep(0.42, 0.62, lvFlow)));
  float lvPulse = 0.8 + 0.2 * sin(uTime * 0.9 + lvPlate.y * 6.2832);
  // The rock beside a crack glows faintly too.
  float lvHalo = (1.0 - smoothstep(0.0, lvWidth * 3.5, lvPlate.x)) * lvHot;
  vec3 lavaGlow = (lvMelt(lvMolten) * lvMolten * ${LAVA_GAIN.toFixed(1)} + vec3(1.0, 0.22, 0.04) * lvHalo * 0.1) * lvPulse;
  diffuseColor.rgb = mix(lvRock, vec3(0.05, 0.02, 0.01), lvMolten);
  diffuseColor.a = smoothstep(-0.02, 0.14, lvCover);`;

// A grid over each field, each vertex carrying how deep it lies in the field's discs: the shader draws crust, cracks and pools from that.
function createCrust(fields: LavaField[], map: GameMap, time: { value: number }): THREE.Mesh {
  const positions: number[] = [], heats: number[] = [], index: number[] = [];
  const centre = map.size / 2;
  for (const f of fields) {
    const reach = (c: LavaField['discs'][number]): number => c.radius * (1 - LAVA_MIN_HEAT) + LAVA_STEP;
    const x0 = Math.min(...f.discs.map((c) => c.x - reach(c))), z0 = Math.min(...f.discs.map((c) => c.y - reach(c)));
    const nx = Math.ceil((Math.max(...f.discs.map((c) => c.x + reach(c))) - x0) / LAVA_STEP);
    const nz = Math.ceil((Math.max(...f.discs.map((c) => c.y + reach(c))) - z0) / LAVA_STEP);
    const first = positions.length / 3, heat: number[] = [], inside: boolean[] = [];
    for (let j = 0; j <= nz; j++) {
      for (let i = 0; i <= nx; i++) {
        const x = x0 + i * LAVA_STEP, z = z0 + j * LAVA_STEP;
        const h = Math.max(...f.discs.map((c) => 1 - Math.hypot(x - c.x, z - c.y) / c.radius));
        positions.push(x, LAVA_Y, z);
        heats.push(h);
        heat.push(h);
        inside.push(Math.hypot(x - centre, z - centre) <= map.radius);
      }
    }
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, c = d + 1;
        if (Math.max(heat[a]!, heat[b]!, heat[c]!, heat[d]!) < LAVA_MIN_HEAT || !(inside[a] && inside[b] && inside[c] && inside[d])) continue;
        index.push(first + a, first + d, first + b, first + b, first + d, first + c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('heat', new THREE.Float32BufferAttribute(heats, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    roughness: 0.82, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float heat;\nvarying float vHeat;\nvarying vec2 vLava;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vHeat = heat;\n  vLava = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${LAVA_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${LAVA_COLOR}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += lavaGlow;');
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  return mesh;
}

// A low spatter cone round each vent, and the melt glowing in its throat.
function createVents(vents: LavaField['vents']): THREE.Group {
  const group = new THREE.Group();
  if (!vents.length) return group;
  const cones: THREE.BufferGeometry[] = [], throats: THREE.BufferGeometry[] = [];
  const low = new THREE.Color(VENT_ROCK), high = new THREE.Color(VENT_LIP), c = new THREE.Color();
  for (const v of vents) {
    const cone = new THREE.CylinderGeometry(0.17, 0.8, VENT_HEIGHT, 9, 2, true).translate(0, VENT_HEIGHT / 2, 0).rotateY(v.x + v.y);
    const pos = cone.getAttribute('position'), colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // A lumpy heap, not a turned cone.
      const k = 0.85 + 0.3 * Math.abs(Math.sin(pos.getX(i) * 9.1 + pos.getZ(i) * 7.3 + v.x));
      pos.setXYZ(i, pos.getX(i) * k, pos.getY(i), pos.getZ(i) * k);
      c.copy(low).lerp(high, pos.getY(i) / VENT_HEIGHT).multiplyScalar(k);
      colors.set([c.r, c.g, c.b], i * 3);
    }
    cone.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    cone.computeVertexNormals();
    cones.push(cone.translate(v.x, 0, v.y));
    throats.push(new THREE.CircleGeometry(0.2, 9).rotateX(-Math.PI / 2).translate(v.x, VENT_HEIGHT * 0.9, v.y));
  }
  const cone = new THREE.Mesh(mergeGeometries(cones)!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  cone.castShadow = cone.receiveShadow = true;
  group.add(cone, new THREE.Mesh(mergeGeometries(throats)!, new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...VENT_GLOW) })));
  return group;
}

// Smoke puffs and embers rising from each vent: their whole flight is a function of the clock, so nothing is simulated.
function createSmoke(vents: LavaField['vents'], time: { value: number }): THREE.Points {
  const positions: number[] = [], puffs: number[] = [];
  const rng = { rngState: LAVA_SEED };
  const rand = (min = 0, max = 1): number => min + nextRandom(rng) * (max - min);
  for (const v of vents) {
    for (let k = 0; k < SMOKE_PUFFS + EMBERS; k++) {
      const ember = k >= SMOKE_PUFFS;
      positions.push(v.x, VENT_HEIGHT, v.y);
      // Phase, lives per second, heading, ember or smoke.
      puffs.push(rand(), ember ? rand(0.35, 0.7) : rand(0.14, 0.2), rand(0, 2 * Math.PI), ember ? 1 : 0);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('puff', new THREE.Float32BufferAttribute(puffs, 4));
  const material = new THREE.PointsMaterial({ size: 1, sizeAttenuation: true, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nattribute vec4 puff;\nvarying vec2 vPuff;\nvarying float vMetres;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float life = fract(uTime * puff.y + puff.x), ember = puff.w;
        transformed.y += life * mix(3.4, 2.0, ember);
        // Spreading from the throat, then carried off by the wind.
        transformed.xz += vec2(cos(puff.z), sin(puff.z)) * life * mix(0.45, 0.7, ember) + vec2(0.9, 0.35) * life * life * mix(1.5, 0.4, ember);
        transformed.x += ember * 0.08 * sin(uTime * 4.0 + puff.x * 40.0);
        vMetres = mix(mix(0.5, 1.7, life), 0.07, ember);
        vPuff = vec2(mix(0.3 * smoothstep(0.0, 0.12, life) * (1.0 - life), 1.0 - life * life, ember), ember);`)
      .replace('gl_PointSize = size;', 'gl_PointSize = size * vMetres;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPuff;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        diffuseColor.rgb = mix(vec3(0.15, 0.13, 0.12), vec3(${VENT_GLOW.map((v) => v.toFixed(2)).join(', ')}), vPuff.y);
        diffuseColor.a = vPuff.x * (1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5)));`);
  };
  const points = new THREE.Points(geometry, material);
  // The puffs fly well clear of the vents their bounds are computed from.
  points.frustumCulled = false;
  return points;
}

// details: what stands or flies above the crust, hidden at low quality with the other props.
export function createLavaFields(fields: LavaField[], map: GameMap, time: { value: number }): { crust: THREE.Mesh; details: THREE.Group } {
  const vents = fields.flatMap((f) => f.vents);
  const details = createVents(vents);
  if (vents.length) details.add(createSmoke(vents, time));
  return { crust: createCrust(fields, map, time), details };
}
