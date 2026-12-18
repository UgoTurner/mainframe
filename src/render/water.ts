import * as THREE from 'three';
import type { Meadow } from './decor';

const POND_SIDES = 40;
const POND_HEIGHT = 0.04;
// Shares of the rim's radius: enough rings for the shore distance to vary smoothly across the sheet.
const POND_RINGS = [0.3, 0.6, 0.85, 1] as const;
const POND_DEEP = 0x0f3a48;
const POND_SHALLOW = 0x5fb5a6;
const POND_SKY = 0xa9c4dc;
const POND_FOAM = 0xe6f0ea;
const POND_ROUGHNESS = 0.1;

const WATER_GLSL = `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uSky;
  uniform vec3 uFoam;
  varying vec3 vPond;
  varying vec2 vWater;
  float wHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float wNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1.0, 0.0)), f.x), mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  // Slope of one train of ripples.
  vec2 wRipple(vec2 p, vec2 dir, float freq, float speed, float steep) { return dir * (steep * cos(dot(p, dir) * freq + uTime * speed)); }
  // Light the ripples focus on the bed: bright threads where two drifting fields cross.
  float wCaustics(vec2 p) {
    float a = wNoise(p * 1.9 + vec2(uTime * 0.21, uTime * 0.13));
    float b = wNoise(p * 2.7 - vec2(uTime * 0.17, -uTime * 0.19) + 4.1);
    float line = 1.0 - smoothstep(0.0, 0.3, abs(a - b));
    return line * line * line;
  }`;

// After the normal is set and before the lights read the colour: ripples tilt the normal so the sun and the sky glint on them.
const WATER_SURFACE = `
  {
    vec2 w = vWater + 0.4 * vec2(wNoise(vWater * 0.5 + uTime * 0.05), wNoise(vWater * 0.5 + 7.3 - uTime * 0.04));
    // The waterline breathes in and out on the shore.
    float lap = vPond.z + 0.025 * sin(uTime * 0.9 + wNoise(vWater * 0.8) * 6.2832);
    float depth = 1.0 - smoothstep(0.2, 1.0, lap);
    vec2 slope = wRipple(w, vec2(0.92, 0.39), 1.7, 0.9, 0.05) + wRipple(w, vec2(-0.47, 0.88), 2.9, 1.3, 0.045)
      + wRipple(w, vec2(0.31, -0.95), 4.3, 1.7, 0.04) + wRipple(w, vec2(-0.83, -0.56), 6.1, 2.2, 0.03) + wRipple(w, vec2(0.6, 0.8), 9.0, 2.9, 0.025);
    slope *= mix(0.45, 1.0, depth);
    normal = normalize((viewMatrix * vec4(normalize(vec3(-slope.x, 1.0, -slope.y)), 0.0)).xyz);
    vec3 water = mix(diffuseColor.rgb, uDeep, pow(depth, 0.7));
    water += vec3(0.1, 0.13, 0.09) * (wCaustics(w * 2.3) + wCaustics(w * 3.7 + 9.0)) * (1.0 - 0.85 * depth);
    float fresnel = pow(1.0 - max(dot(normal, normalize(vViewPosition)), 0.0), 4.0);
    water = mix(water, uSky, 0.55 * fresnel);
    float foam = smoothstep(0.84, 0.92, lap) * (1.0 - smoothstep(0.96, 1.0, lap)) * (0.5 + 0.5 * wNoise(vWater * 5.0 + uTime * 0.3));
    diffuseColor.rgb = mix(water, uFoam, 0.8 * foam);
    // Clear in the shallows, where the bed shows through.
    diffuseColor.a = max(mix(0.5, 0.94, smoothstep(0.0, 0.6, depth)), 0.85 * foam) * (1.0 - smoothstep(0.97, 1.0, lap)) * (1.0 - smoothstep(0.96, 1.0, vPond.z));
    roughnessFactor = mix(roughnessFactor, 0.6, foam);
  }`;

// Shallow water: units wade through it, so it is a thin sheet just above the sand, fading out at the shore.
export function createPonds(meadows: Meadow[], time: { value: number }): THREE.Mesh {
  const positions: number[] = [], local: number[] = [];
  for (const m of meadows) {
    if (m.pond === undefined) continue;
    // A lumpy outline, the same on every client since it only depends on the pond's place.
    const rim = (k: number): number => {
      const a = (k / POND_SIDES) * 2 * Math.PI;
      return m.pond! * (1 + 0.12 * Math.sin(2 * a + m.x) + 0.08 * Math.sin(3 * a + m.y * 1.7) + 0.05 * Math.sin(5 * a + m.x * 0.6));
    };
    const at = (k: number, share: number): [number, number, number] => {
      const a = (k / POND_SIDES) * 2 * Math.PI, r = rim(k % POND_SIDES) * share;
      return [Math.cos(a) * r, Math.sin(a) * r, share];
    };
    const put = ([x, z, edge]: [number, number, number]): void => {
      positions.push(m.x + x, POND_HEIGHT, m.y + z);
      local.push(x, z, edge);
    };
    for (let k = 0; k < POND_SIDES; k++) {
      for (const v of [[0, 0, 0] as [number, number, number], at(k + 1, POND_RINGS[0]), at(k, POND_RINGS[0])]) put(v);
      for (let r = 0; r + 1 < POND_RINGS.length; r++) {
        const a0 = at(k, POND_RINGS[r]!), a1 = at(k + 1, POND_RINGS[r]!), b0 = at(k, POND_RINGS[r + 1]!), b1 = at(k + 1, POND_RINGS[r + 1]!);
        for (const v of [a0, a1, b1, a0, b1, b0]) put(v);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('pond', new THREE.Float32BufferAttribute(local, 3));
  geometry.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ color: POND_SHALLOW, roughness: POND_ROUGHNESS, metalness: 0, transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.uniforms.uDeep = { value: new THREE.Color(POND_DEEP) };
    shader.uniforms.uSky = { value: new THREE.Color(POND_SKY) };
    shader.uniforms.uFoam = { value: new THREE.Color(POND_FOAM) };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 pond;\nvarying vec3 vPond;\nvarying vec2 vWater;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPond = pond;\n  vWater = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${WATER_GLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${WATER_SURFACE}`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.renderOrder = -1;
  return mesh;
}
