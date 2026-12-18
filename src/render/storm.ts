import * as THREE from 'three';
import { BALANCE } from '../sim/balance';
import { ZONE_HARMONICS, zonePhases, zonePoint } from '../sim/zone';
import type { ZoneBase } from '../sim/zone';
import type { FxLayer } from './fx';

const MIST_LIGHT = 0xc9ccd0;
const MIST_DARK = 0x8e939b;
const FADE_MS = 2000;
const SHEET_HEIGHT = 0.08;
const BANK_SEGMENTS = 128;
const BANK_HEIGHT = 10;
const BANK_OPACITY = 0.55;
const DRIFT = { x: 0.6, y: 0.25 };
const BANK_SPEED = 1;
const BANK_RISE = 0.4;
const WISPS_PER_SECOND = 20;
const WISP_INSET = 2;
const WISP_HEIGHT = 0.6;
// After a hidden tab, one frame can span minutes: cap it like the quality governor does.
const MAX_FRAME_MS = 250;
// The mist sits above the fog of war and everything else.
const SHEET_ORDER = 20;
const BANK_ORDER = 21;
const TAU = Math.PI * 2;

const NOISE = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.0, 9.0); a *= 0.5; }
  return v;
}`;

const FOG_OUT = /* glsl */ `
  #ifdef USE_FOG
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, smoothstep(fogNear, fogFar, vFogDepth));
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

const VERTEX = /* glsl */ `
varying vec3 vWorld;
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

// Same formula as zoneRadius in src/sim/zone.ts, so the mist edge is the rule edge.
const SHEET_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec2 uCenter;
uniform float uBase;
uniform vec4 uK;
uniform vec4 uAmp;
uniform vec4 uPhase;
uniform vec3 uLight;
uniform vec3 uDark;
varying vec3 vWorld;
#include <fog_pars_fragment>
${NOISE}
void main() {
  vec2 d = vWorld.xz - uCenter;
  float radius = uBase * (1.0 + dot(uAmp, sin(uK * atan(d.y, d.x) + uPhase)));
  vec2 q = vWorld.xz - vec2(${DRIFT.x.toFixed(2)}, ${DRIFT.y.toFixed(2)}) * uTime;
  float n = fbm(q * 0.08);
  float a = smoothstep(-3.0, 2.0, length(d) - radius + (n - 0.5) * 4.0) * uOpacity;
  if (a < 0.003) discard;
  float shade = fbm(q * 0.03 + 5.0) * 0.6 + n * 0.4;
  gl_FragColor = vec4(mix(uDark, uLight, smoothstep(0.3, 0.7, shade)), a);
  ${FOG_OUT}
}`;

const BANK_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform vec3 uLight;
uniform vec3 uDark;
varying vec2 vUv;
#include <fog_pars_fragment>
${NOISE}
void main() {
  // vUv.x is in metres along the outline, so the billows keep their size whatever the shape.
  vec2 m = vec2(vUv.x, vUv.y * ${BANK_HEIGHT.toFixed(1)});
  vec2 flow = vec2(m.x - uTime * ${BANK_SPEED.toFixed(1)}, m.y - uTime * ${BANK_RISE.toFixed(1)});
  // Warped by a coarser noise, so the billows roll instead of sliding as flat streaks.
  vec2 warp = vec2(fbm(flow * 0.05), fbm(flow * 0.05 + 7.0)) * 6.0;
  float billow = fbm((flow + warp) * 0.12);
  float top = vUv.y + (billow - 0.5) * 0.9;
  float a = (1.0 - smoothstep(0.0, 1.0, top)) * uOpacity;
  if (a < 0.003) discard;
  gl_FragColor = vec4(mix(uDark, uLight, smoothstep(0.3, 0.75, billow + vUv.y * 0.2)), a);
  ${FOG_OUT}
}`;

const mistMaterial = (fragmentShader: string, extra: Record<string, THREE.IUniform>): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uTime: { value: 0 }, uOpacity: { value: 1 },
      uLight: { value: new THREE.Color(MIST_LIGHT) }, uDark: { value: new THREE.Color(MIST_DARK) }, ...extra,
    }]),
    vertexShader: VERTEX,
    fragmentShader,
    transparent: true,
    fog: true,
  });

// A ribbon standing on the outline, wound so its front faces look outward like a cylinder's.
function bankGeometry(outline: (angle: number) => { x: number; y: number }): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  let along = 0, prev = outline(0);
  for (let i = 0; i <= BANK_SEGMENTS; i++) {
    const p = outline((i / BANK_SEGMENTS) * TAU);
    along += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
    positions.push(p.x, 0, p.y, p.x, 1, p.y);
    uvs.push(along, 0, along, 1);
    if (i < BANK_SEGMENTS) {
      const b = i * 2;
      index.push(b, b + 1, b + 2, b + 2, b + 1, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

export class StormLayer {
  private readonly sheetMaterial = mistMaterial(SHEET_FRAGMENT, {
    uCenter: { value: new THREE.Vector2() }, uBase: { value: BALANCE.baseRadius },
    uK: { value: new THREE.Vector4(...ZONE_HARMONICS.map((h) => h.k)) },
    uAmp: { value: new THREE.Vector4(...ZONE_HARMONICS.map((h) => h.amp)) },
    uPhase: { value: new THREE.Vector4() },
  });
  private readonly bankMaterial = mistMaterial(BANK_FRAGMENT, {});
  private readonly sheet: THREE.Mesh;
  private readonly bank: THREE.Mesh;
  private readonly start = performance.now();
  private shapeKey = '';
  private fadeStart: number | null = null;
  private lastMs: number | null = null;

  constructor(scene: THREE.Scene, mapSize: number, private readonly fx: FxLayer) {
    // Without a depth test, so nothing outside the zone shows through, however tall (WebGL then writes no depth either).
    Object.assign(this.sheetMaterial, { depthTest: false, side: THREE.DoubleSide });
    const sheet = new THREE.PlaneGeometry(mapSize * 3, mapSize * 3);
    sheet.rotateX(-Math.PI / 2);
    this.sheet = new THREE.Mesh(sheet, this.sheetMaterial);
    this.sheet.position.set(mapSize / 2, SHEET_HEIGHT, mapSize / 2);
    this.sheet.renderOrder = SHEET_ORDER;
    this.sheet.frustumCulled = false;
    // Inner faces only: seen from outside the zone, the near side would hide the base.
    Object.assign(this.bankMaterial, { depthWrite: false, side: THREE.BackSide });
    this.bank = new THREE.Mesh(new THREE.BufferGeometry(), this.bankMaterial);
    this.bank.renderOrder = BANK_ORDER;
    this.bank.frustumCulled = false;
    this.sheet.visible = this.bank.visible = false;
    scene.add(this.sheet, this.bank);
  }

  update(zone: ZoneBase | null, nowMs: number): void {
    const dtMs = this.lastMs === null ? 0 : Math.min(MAX_FRAME_MS, nowMs - this.lastMs);
    this.lastMs = nowMs;
    const time = (performance.now() - this.start) / 1000;
    this.sheetMaterial.uniforms.uTime!.value = this.bankMaterial.uniforms.uTime!.value = time;
    if (!zone) {
      if (!this.sheet.visible) return;
      this.fadeStart ??= nowMs;
      const t = Math.min(1, (nowMs - this.fadeStart) / FADE_MS);
      this.sheetMaterial.uniforms.uOpacity!.value = 1 - t;
      this.bankMaterial.uniforms.uOpacity!.value = BANK_OPACITY * (1 - t);
      this.bank.scale.y = BANK_HEIGHT * (1 - t);
      if (t >= 1) this.sheet.visible = this.bank.visible = false;
      return;
    }
    this.fadeStart = null;
    this.sheetMaterial.uniforms.uOpacity!.value = 1;
    this.bankMaterial.uniforms.uOpacity!.value = BANK_OPACITY;
    this.bank.scale.y = BANK_HEIGHT;
    const key = `${zone.baseX},${zone.baseY}`;
    if (key !== this.shapeKey) {
      this.shapeKey = key;
      this.bank.geometry.dispose();
      this.bank.geometry = bankGeometry((a) => zonePoint(zone, a));
      (this.sheetMaterial.uniforms.uCenter!.value as THREE.Vector2).set(zone.baseX, zone.baseY);
      (this.sheetMaterial.uniforms.uPhase!.value as THREE.Vector4).set(...(zonePhases(zone) as [number, number, number, number]));
    }
    this.sheet.visible = this.bank.visible = true;
    this.emitWisps(zone, dtMs);
  }

  private emitWisps(zone: ZoneBase, dtMs: number): void {
    // Whole bursts per frame, plus one more with the chance of the fractional remainder.
    const expected = WISPS_PER_SECOND * (dtMs / 1000);
    const n = Math.floor(expected) + (Math.random() < expected % 1 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const p = zonePoint(zone, Math.random() * TAU, Math.random() * WISP_INSET);
      this.fx.burst('mist', p.x, p.y, WISP_HEIGHT);
    }
  }
}

// The mist thickens this far inside the playable rim, so the cut edge of the ground never shows.
const RIM_INSET = 1;
const RIM_ORDER = 18;
const RIM_BANK = { height: 16, opacity: 0.8 };

// The same mist as the storm, standing for good round the playable disc: the world ends in fog, not in a cut.
export class RimLayer {
  private readonly sheetMaterial: THREE.ShaderMaterial;
  private readonly bankMaterial = mistMaterial(BANK_FRAGMENT, {});
  private readonly start = performance.now();

  constructor(scene: THREE.Scene, mapSize: number, radius: number) {
    const c = mapSize / 2, r = radius - RIM_INSET;
    // A round zone: the storm's outline with no harmonics.
    this.sheetMaterial = mistMaterial(SHEET_FRAGMENT, {
      uCenter: { value: new THREE.Vector2(c, c) }, uBase: { value: r },
      // Vector4() is (0, 0, 0, 1): every amplitude must be spelled out as zero.
      uK: { value: new THREE.Vector4(1, 1, 1, 1) }, uAmp: { value: new THREE.Vector4(0, 0, 0, 0) }, uPhase: { value: new THREE.Vector4(0, 0, 0, 0) },
    });
    // Depth-tested, unlike the storm's: nothing stands past the rim, and what stands before it must stay in front.
    // Out of the distance haze, which would tint it the colour of the sky behind and lose it.
    Object.assign(this.sheetMaterial, { depthWrite: false, side: THREE.DoubleSide, fog: false });
    const plane = new THREE.PlaneGeometry(mapSize * 3, mapSize * 3);
    plane.rotateX(-Math.PI / 2);
    const sheet = new THREE.Mesh(plane, this.sheetMaterial);
    sheet.position.set(c, SHEET_HEIGHT, c);
    Object.assign(this.bankMaterial, { depthWrite: false, side: THREE.BackSide, fog: false });
    this.bankMaterial.uniforms.uOpacity!.value = RIM_BANK.opacity;
    const bank = new THREE.Mesh(bankGeometry((a) => ({ x: c + Math.cos(a) * r, y: c + Math.sin(a) * r })), this.bankMaterial);
    bank.scale.y = RIM_BANK.height;
    sheet.renderOrder = RIM_ORDER;
    bank.renderOrder = RIM_ORDER + 1;
    sheet.frustumCulled = bank.frustumCulled = false;
    scene.add(sheet, bank);
  }

  update(): void {
    this.sheetMaterial.uniforms.uTime!.value = this.bankMaterial.uniforms.uTime!.value = (performance.now() - this.start) / 1000;
  }
}
