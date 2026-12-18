import * as THREE from 'three';
import type { RenderEntity } from '../client/client';
import { BALANCE } from '../sim/balance';
import type { EntityId, Kind } from '../sim/types';
import { centre } from './entities';

export type FxName = 'muzzle' | 'impact' | 'sparks' | 'scrap' | 'explosion' | 'collapse' | 'dust' | 'mist' | 'smoke' | 'order' | 'spawn' | 'thrust' | 'blast';
interface Spot { x: number; y: number; height: number }

// With bloom only: additive colours above 1 so the bloom catches them, kept low enough not to turn every spark white.
// Without bloom nothing spreads that excess, so it would only clip the colours to white.
const GLOW_GAIN = 2.5;
const GLOW_SHARE = 0.5;
const GROUND_CLEARANCE = 0.05;
const FADE_IN = 10;
const TRACER_POOL = 64;
const TRACER_MS = 120;
const TRACER_WIDTH = 0.09;
const TRACER_GAIN = 4;
const DUST_STEP = 1;
const DUST_BEHIND = 0.7;
// A jump longer than this is a teleport or a fresh sighting, not travel.
const MAX_STEP = 5;
const SMOKE_PER_SECOND = 5;
const SMOKE_HEIGHT_PER_CELL = 0.6;
const WELD_PER_SECOND = 6;
const WELD_PARTICLES = 3;
const WELD_HEIGHT = 0.4;
const HARVEST_REACH = 3;
// Sparks where a still harvester's claws meet the heap.
const SCRAPE_PER_SECOND = 6;
const SCRAPE_REACH = 0.5;
const SCRAPE_HEIGHT = 0.3;
const SOCKET_SPARK_HEIGHT = 0.6;
const VEHICLES: readonly Kind[] = ['heavy', 'buggy', 'belier'];

type Range = readonly [number, number];
interface Emitter {
  glow: boolean; count: number; colors: readonly number[]; opacity: number;
  speed: Range; up: Range; spread: number; life: Range; size: Range; endSize: number; gravity: number; drag: number;
}
const GLOW = { glow: true, opacity: 1, spread: 0.05, drag: 0 } as const;
const HAZE = { glow: false, spread: 0.1, drag: 0 } as const;

const FX: Record<FxName, Emitter[]> = {
  muzzle: [
    { ...GLOW, count: 6, colors: [0xfff4c8, 0xffd870, 0xffb040], speed: [0.3, 1.6], up: [0, 0.5], life: [0.08, 0.16], size: [1.3, 2.1], endSize: 0.4, gravity: 0, drag: 6 },
    { ...HAZE, count: 2, colors: [0xcbb595, 0x9a8a78], opacity: 0.35, speed: [0.2, 0.6], up: [0.2, 0.5], life: [0.4, 0.7], size: [0.4, 0.6], endSize: 2.5, gravity: 0, drag: 2 },
  ],
  impact: [
    { ...GLOW, count: 1, colors: [0xfff0c0], speed: [0, 0.1], up: [0, 0.1], life: [0.06, 0.1], size: [1.6, 2.2], endSize: 0.5, gravity: 0, drag: 0 },
    { ...GLOW, count: 8, colors: [0xff9a40, 0xffc060, 0xffe0a0], speed: [1.2, 3], up: [1.5, 3.5], spread: 0.1, life: [0.25, 0.45], size: [0.3, 0.5], endSize: 0.4, gravity: -9, drag: 1 },
    { ...HAZE, count: 3, colors: [0xd8c3a0, 0xb8a080], opacity: 0.5, speed: [0.4, 1], up: [0.3, 0.8], spread: 0.15, life: [0.6, 1], size: [0.5, 0.8], endSize: 2.4, gravity: 0, drag: 2 },
  ],
  sparks: [{ ...GLOW, count: 8, colors: [0xe8f4ff, 0x9cc8ff], speed: [1.2, 3], up: [2, 4], spread: 0.15, life: [0.4, 0.7], size: [0.3, 0.45], endSize: 0.5, gravity: -12, drag: 0.5 }],
  scrap: [
    { ...HAZE, count: 7, colors: [0x2a2622, 0x3e362c], opacity: 1, speed: [1.5, 3.5], up: [2, 4], life: [0.5, 0.8], size: [0.25, 0.35], endSize: 1, gravity: -12, drag: 0.5 },
    { ...HAZE, count: 3, colors: [0xb8a07a], opacity: 0.5, speed: [0.3, 0.8], up: [0.2, 0.5], spread: 0.3, life: [0.8, 1.2], size: [0.8, 1.2], endSize: 2.2, gravity: 0, drag: 1.5 },
  ],
  explosion: [
    { ...GLOW, count: 16, colors: [0xffb040, 0xff6a20, 0xffe080], speed: [1, 3.5], up: [1, 3], spread: 0.3, life: [0.35, 0.7], size: [1.2, 2.2], endSize: 1.8, gravity: 0, drag: 3 },
    { ...GLOW, count: 10, colors: [0xffd080, 0xffa040], speed: [3, 6], up: [3, 6], spread: 0.2, life: [0.5, 0.9], size: [0.25, 0.4], endSize: 0.4, gravity: -12, drag: 0.4 },
    { ...HAZE, count: 12, colors: [0x2c2824, 0x3c3630], opacity: 0.7, speed: [0.3, 1], up: [0.8, 1.6], spread: 0.4, life: [1.5, 2.5], size: [1, 1.6], endSize: 3, gravity: 0.2, drag: 0.8 },
  ],
  collapse: [
    { ...HAZE, count: 22, colors: [0xc8b08a, 0xa89070], opacity: 0.55, speed: [1, 3], up: [0.3, 1], spread: 1.2, life: [1.5, 2.5], size: [1.5, 2.5], endSize: 2.5, gravity: 0, drag: 1.5 },
    { ...HAZE, count: 12, colors: [0x2a2622, 0x4a4038], opacity: 1, speed: [3, 6], up: [3, 6], spread: 0.6, life: [0.6, 1], size: [0.2, 0.35], endSize: 1, gravity: -12, drag: 0.3 },
    { ...GLOW, count: 6, colors: [0xff8a30, 0xffb050], speed: [0.3, 1], up: [1, 2], spread: 0.8, life: [0.4, 0.8], size: [0.6, 1], endSize: 0.5, gravity: 0, drag: 1 },
  ],
  dust: [{ ...HAZE, count: 1, colors: [0xd8c3a0, 0xc8b08a], opacity: 0.45, speed: [0.1, 0.4], up: [0.1, 0.3], spread: 0.2, life: [1, 1.6], size: [0.6, 0.9], endSize: 2, gravity: 0, drag: 1 }],
  mist: [{ ...HAZE, count: 1, colors: [0xd4d7db, 0xb4b9c0], opacity: 0.3, speed: [0.05, 0.25], up: [0.02, 0.1], spread: 0.6, life: [2.5, 4], size: [1.6, 2.4], endSize: 4, gravity: 0, drag: 1 }],
  // A robot rolling out of its factory: a blue flash and a ring of dust, so the player spots it.
  spawn: [
    { ...GLOW, count: 1, colors: [0xbfe4ff], speed: [0, 0.1], up: [0, 0.1], life: [0.15, 0.25], size: [2, 2.6], endSize: 0.3, gravity: 0, drag: 0 },
    { ...GLOW, count: 10, colors: [0xe8f4ff, 0x9cc8ff], speed: [1, 2.5], up: [1.5, 3], spread: 0.2, life: [0.4, 0.7], size: [0.3, 0.45], endSize: 0.5, gravity: -10, drag: 0.5 },
    { ...HAZE, count: 8, colors: [0xd8c3a0, 0xc8b08a], opacity: 0.5, speed: [1.2, 2.2], up: [0.1, 0.3], spread: 0.3, life: [0.8, 1.2], size: [0.6, 0.9], endSize: 2.2, gravity: 0, drag: 2 },
  ],
  // Under a burning nozzle: fire thrown down, and the smoke it leaves behind.
  thrust: [
    { ...GLOW, count: 3, colors: [0xfff0c0, 0xffb040, 0xff6a20], speed: [0.4, 2.2], up: [-26, -15], spread: 0.6, life: [0.3, 0.6], size: [2.4, 4], endSize: 0.3, gravity: 0, drag: 0.6 },
    { ...HAZE, count: 1, colors: [0xd9d2c8, 0xa8a098, 0x6e6862], opacity: 0.4, speed: [0.6, 2.4], up: [-9, -4], spread: 0.8, life: [1.8, 3], size: [2.4, 3.6], endSize: 3.5, gravity: 0, drag: 1.4 },
  ],
  // Where the plume hits the pad: sand and smoke driven outward along the ground.
  blast: [
    { ...HAZE, count: 5, colors: [0xd8c3a0, 0xc8b08a, 0xa89070], opacity: 0.5, speed: [9, 20], up: [0.4, 2.6], spread: 3.5, life: [1.4, 2.6], size: [2.6, 4.2], endSize: 3, gravity: 0, drag: 1.5 },
    { ...GLOW, count: 2, colors: [0xffb050, 0xff7a28], speed: [6, 14], up: [0.5, 3], spread: 2.5, life: [0.3, 0.6], size: [1, 1.8], endSize: 0.4, gravity: -6, drag: 1 },
  ],
  smoke: [{ ...HAZE, count: 1, colors: [0x3a3632, 0x2a2826], opacity: 0.6, speed: [0.05, 0.2], up: [0.6, 1], spread: 0.3, life: [2, 3], size: [0.6, 0.9], endSize: 3, gravity: 0.1, drag: 0 }],
  // A bullet hitting sand: a tight spout of grains thrown up and falling back, clods kicked sideways, a puff that settles.
  order: [
    // Grains darker than the sunlit sand, or the spout vanishes against it.
    { ...HAZE, count: 26, colors: [0x7e603e, 0x6c5236, 0x94744c], opacity: 1, speed: [0.3, 1.4], up: [4, 7], spread: 0.08, life: [0.7, 1], size: [0.4, 0.6], endSize: 0.6, gravity: -16, drag: 0.3 },
    { ...HAZE, count: 12, colors: [0x5e4832, 0x4c3a28], opacity: 1, speed: [2.5, 4.5], up: [0.8, 1.8], spread: 0.1, life: [0.4, 0.65], size: [0.3, 0.42], endSize: 0.8, gravity: -16, drag: 1 },
    { ...HAZE, count: 3, colors: [0xcbb08a, 0xbfa27a], opacity: 0.3, speed: [0.5, 1.4], up: [0.6, 1.4], spread: 0.15, life: [0.8, 1.2], size: [0.5, 0.7], endSize: 3.2, gravity: 0, drag: 2.5 },
  ],
};

const VERTEX = /* glsl */ `
uniform float uTime;
uniform float uScale;
attribute vec3 origin;
attribute vec3 velocity;
attribute vec4 timing;
attribute vec3 shape;
attribute vec3 tint;
varying vec4 vColor;
#include <fog_pars_vertex>
void main() {
  float age = uTime - timing.x;
  float t = age / timing.y;
  if (age < 0.0 || t >= 1.0) {
    gl_Position = vec4(0.0, 0.0, -2.0, 1.0);
    gl_PointSize = 0.0;
    vColor = vec4(0.0);
    return;
  }
  float drag = shape.y;
  float travel = drag > 0.0 ? (1.0 - exp(-drag * age)) / drag : age;
  vec3 p = origin + velocity * travel;
  p.y = max(p.y + 0.5 * timing.w * age * age, ${GROUND_CLEARANCE.toFixed(2)});
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = timing.z * mix(1.0, shape.x, t) * uScale / -mvPosition.z;
  vColor = vec4(tint, shape.z * (1.0 - t) * min(1.0, t * ${FADE_IN.toFixed(1)}));
  #include <fog_vertex>
}`;

const FRAGMENT = /* glsl */ `
varying vec4 vColor;
#include <fog_pars_fragment>
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d = dot(c, c);
  if (d > 1.0) discard;
  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - d));
  #ifdef USE_FOG
    float fogFactor = smoothstep(fogNear, fogFar, vFogDepth);
    #ifdef GLOW
      gl_FragColor.a *= 1.0 - fogFactor;
    #else
      gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, fogFactor);
    #endif
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const ATTRIBUTES = { origin: 3, velocity: 3, timing: 4, shape: 3, tint: 3 } as const;
type AttributeName = keyof typeof ATTRIBUTES;

// A ring of particles: the CPU writes a particle once, at its birth; the vertex shader moves it.
class ParticleRing {
  readonly points: THREE.Points;
  private capacity = 0;
  private head = 0;
  private written = 0;
  private firstWritten = 0;
  private attrs = {} as Record<AttributeName, THREE.BufferAttribute>;

  constructor(scene: THREE.Scene, uniforms: Record<string, THREE.IUniform>, glow: boolean, capacity: number) {
    const material = new THREE.ShaderMaterial({
      uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, defines: glow ? { GLOW: '' } : {},
      transparent: true, depthWrite: false, fog: true, toneMapped: false,
      blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(new THREE.BufferGeometry(), material);
    this.points.frustumCulled = false;
    this.resize(capacity);
    scene.add(this.points);
  }

  resize(capacity: number): void {
    this.capacity = Math.max(1, capacity);
    this.head = 0;
    this.written = 0;
    this.points.geometry.dispose();
    const geometry = new THREE.BufferGeometry();
    // Unused by the shader, but three needs a position attribute to count the vertices.
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.capacity * 3), 3));
    for (const name of Object.keys(ATTRIBUTES) as AttributeName[]) {
      const attr = new THREE.BufferAttribute(new Float32Array(this.capacity * ATTRIBUTES[name]), ATTRIBUTES[name]);
      attr.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, attr);
      this.attrs[name] = attr;
    }
    // Born long ago, so every slot starts dead.
    for (let i = 0; i < this.capacity; i++) this.attrs.timing.setXYZW(i, -1e6, 1, 0, 0);
    this.points.geometry = geometry;
  }

  spawn(o: THREE.Vector3, v: THREE.Vector3, birth: number, life: number, size: number, gravity: number, endSize: number, drag: number, opacity: number, color: THREE.Color): void {
    const i = this.head;
    if (this.written === 0) this.firstWritten = i;
    this.written++;
    this.head = (i + 1) % this.capacity;
    const a = this.attrs;
    a.origin.setXYZ(i, o.x, o.y, o.z);
    a.velocity.setXYZ(i, v.x, v.y, v.z);
    a.timing.setXYZW(i, birth, life, size, gravity);
    a.shape.setXYZ(i, endSize, drag, opacity);
    a.tint.setXYZ(i, color.r, color.g, color.b);
  }

  flush(): void {
    if (this.written === 0) return;
    const count = Math.min(this.written, this.capacity);
    const start = this.written >= this.capacity ? 0 : this.firstWritten;
    for (const name of Object.keys(ATTRIBUTES) as AttributeName[]) {
      const attr = this.attrs[name], size = ATTRIBUTES[name];
      attr.clearUpdateRanges();
      const tail = Math.min(count, this.capacity - start);
      attr.addUpdateRange(start * size, tail * size);
      if (tail < count) attr.addUpdateRange(0, (count - tail) * size);
      attr.needsUpdate = true;
    }
    this.written = 0;
  }
}

interface Tracer { from: THREE.Vector3; to: THREE.Vector3; color: THREE.Color; born: number }

export class FxLayer {
  private readonly uniforms: Record<string, THREE.IUniform> = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uScale: { value: 1 } }]);
  private readonly glow: ParticleRing;
  private readonly haze: ParticleRing;
  private capacity: number;
  private readonly start = performance.now();
  private readonly tracers: Tracer[] = [];
  private nextTracer = 0;
  private readonly tracerMesh: THREE.InstancedMesh;
  private readonly travel = new Map<EntityId, { x: number; y: number; acc: number }>();
  private readonly progress = new Map<EntityId, number>();
  private readonly o = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly axis = new THREE.Vector3(1, 0, 0);
  private readonly size = new THREE.Vector2();
  private glowGain = 1;
  private tracerGain = 1;

  constructor(scene: THREE.Scene, capacity: number) {
    this.capacity = capacity;
    this.glow = new ParticleRing(scene, this.uniforms, true, Math.ceil(capacity * GLOW_SHARE));
    this.haze = new ParticleRing(scene, this.uniforms, false, capacity - Math.ceil(capacity * GLOW_SHARE));
    const scale = (renderer: THREE.WebGLRenderer, _scene: THREE.Scene, camera: THREE.Camera): void => {
      if (!(camera instanceof THREE.PerspectiveCamera)) return;
      renderer.getDrawingBufferSize(this.size);
      this.uniforms.uScale!.value = this.size.y / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    };
    this.glow.points.onBeforeRender = scale;
    this.haze.points.onBeforeRender = scale;

    const material = new THREE.MeshBasicMaterial({ toneMapped: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.tracerMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, TRACER_WIDTH, TRACER_WIDTH), material, TRACER_POOL);
    this.tracerMesh.frustumCulled = false;
    this.tracerMesh.count = 0;
    this.tracerMesh.setColorAt(0, this.c.set(0));
    scene.add(this.tracerMesh);
    for (let i = 0; i < TRACER_POOL; i++) this.tracers.push({ from: new THREE.Vector3(), to: new THREE.Vector3(), color: new THREE.Color(), born: -Infinity });
  }

  setCapacity(capacity: number): void {
    if (capacity === this.capacity) return;
    this.capacity = capacity;
    this.glow.resize(Math.ceil(capacity * GLOW_SHARE));
    this.haze.resize(capacity - Math.ceil(capacity * GLOW_SHARE));
  }

  setBloom(on: boolean): void {
    this.glowGain = on ? GLOW_GAIN : 1;
    this.tracerGain = on ? TRACER_GAIN : 1;
  }

  burst(name: FxName, x: number, y: number, height: number): void {
    for (const emitter of FX[name]) this.emit(emitter, x, y, height, emitter.count);
  }

  tracer(from: Spot, to: Spot, color: number): void {
    const t = this.tracers[this.nextTracer]!;
    this.nextTracer = (this.nextTracer + 1) % TRACER_POOL;
    t.from.set(from.x, from.height, from.y);
    t.to.set(to.x, to.height, to.y);
    t.color.set(color).multiplyScalar(this.tracerGain);
    t.born = performance.now();
  }

  ambient(entities: RenderEntity[], unplugging: { x: number; y: number }[], dtMs: number): void {
    const seconds = dtMs / 1000;
    const seen = new Set<EntityId>();
    const deposits: { x: number; y: number }[] = [];
    const harvesters: { x: number; y: number; still: boolean }[] = [];
    for (const e of entities) {
      seen.add(e.id);
      const at = centre(e);
      if (VEHICLES.includes(e.kind)) this.trail(e.id, at.x, at.y);
      const footprint = BALANCE.kinds[e.kind].footprint;
      if (e.kind === 'deposit') deposits.push(at);
      else if (e.kind === 'worker' && e.orderType === 'harvest') harvesters.push({ ...at, still: e.x === e.prevX && e.y === e.prevY });
      else if (footprint > 0 && e.maxHp > 0) {
        if (e.buildProgress >= 1 && e.hp < e.maxHp / 2 && chance(SMOKE_PER_SECOND * seconds)) this.burst('smoke', at.x, at.y, footprint * SMOKE_HEIGHT_PER_CELL);
        const was = this.progress.get(e.id);
        if (e.buildProgress < 1 && was !== undefined && e.buildProgress > was) this.weld(at.x, at.y, WELD_HEIGHT, seconds);
        if (e.buildProgress < 1) this.progress.set(e.id, e.buildProgress);
        else this.progress.delete(e.id);
      }
    }
    for (const w of harvesters) {
      const d = nearest(deposits, w.x, w.y);
      if (!d) continue;
      this.weld(d.x, d.y, WELD_HEIGHT, seconds);
      const gap = Math.hypot(w.x - d.x, w.y - d.y);
      if (w.still && gap > 0 && chance(SCRAPE_PER_SECOND * seconds)) {
        const k = Math.min(gap, SCRAPE_REACH) / gap;
        this.burst('sparks', d.x + (w.x - d.x) * k, d.y + (w.y - d.y) * k, SCRAPE_HEIGHT);
      }
    }
    for (const s of unplugging) this.weld(s.x, s.y, SOCKET_SPARK_HEIGHT, seconds);
    for (const id of this.travel.keys()) if (!seen.has(id)) this.travel.delete(id);
    for (const id of this.progress.keys()) if (!seen.has(id)) this.progress.delete(id);
  }

  update(nowMs: number): void {
    this.uniforms.uTime!.value = this.time(nowMs);
    this.glow.flush();
    this.haze.flush();
    let n = 0;
    for (const t of this.tracers) {
      const fade = 1 - (nowMs - t.born) / TRACER_MS;
      if (fade <= 0 || fade > 1) continue;
      this.v.subVectors(t.to, t.from);
      const length = this.v.length();
      if (length === 0) continue;
      this.q.setFromUnitVectors(this.axis, this.v.divideScalar(length));
      this.o.addVectors(t.from, t.to).multiplyScalar(0.5);
      this.s.set(length, 1, 1);
      this.m.compose(this.o, this.q, this.s);
      this.tracerMesh.setMatrixAt(n, this.m);
      this.tracerMesh.setColorAt(n, this.c.copy(t.color).multiplyScalar(fade));
      n++;
    }
    this.tracerMesh.count = n;
    this.tracerMesh.instanceMatrix.needsUpdate = true;
    this.tracerMesh.instanceColor!.needsUpdate = true;
  }

  private time(nowMs: number): number {
    return (nowMs - this.start) / 1000;
  }

  private emit(e: Emitter, x: number, y: number, height: number, count: number): void {
    const ring = e.glow ? this.glow : this.haze;
    const birth = this.time(performance.now());
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2, r = e.spread * Math.sqrt(Math.random());
      this.o.set(x + Math.cos(angle) * r, height, y + Math.sin(angle) * r);
      const heading = Math.random() * Math.PI * 2, speed = pick(e.speed);
      this.v.set(Math.cos(heading) * speed, pick(e.up), Math.sin(heading) * speed);
      this.c.set(e.colors[Math.floor(Math.random() * e.colors.length)]!);
      if (e.glow) this.c.multiplyScalar(this.glowGain);
      ring.spawn(this.o, this.v, birth, pick(e.life), pick(e.size), e.gravity, e.endSize, e.drag, e.opacity, this.c);
    }
  }

  // One puff of dust per metre travelled, dropped behind the vehicle.
  private trail(id: EntityId, x: number, y: number): void {
    const last = this.travel.get(id);
    if (!last) { this.travel.set(id, { x, y, acc: 0 }); return; }
    const dx = x - last.x, dy = y - last.y, step = Math.hypot(dx, dy);
    if (step > MAX_STEP) { this.travel.set(id, { x, y, acc: 0 }); return; }
    let acc = last.acc + step;
    for (; acc >= DUST_STEP; acc -= DUST_STEP) this.burst('dust', x - (dx / step) * DUST_BEHIND, y - (dy / step) * DUST_BEHIND, GROUND_CLEARANCE);
    this.travel.set(id, { x, y, acc });
  }

  private weld(x: number, y: number, height: number, seconds: number): void {
    if (chance(WELD_PER_SECOND * seconds)) this.emit(FX.sparks[0]!, x, y, height, WELD_PARTICLES);
  }
}

const pick = ([min, max]: Range): number => min + Math.random() * (max - min);
const chance = (p: number): boolean => Math.random() < p;

function nearest(spots: { x: number; y: number }[], x: number, y: number): { x: number; y: number } | null {
  let best = null, bestD = HARVEST_REACH ** 2;
  for (const s of spots) {
    const d = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d <= bestD) { best = s; bestD = d; }
  }
  return best;
}
