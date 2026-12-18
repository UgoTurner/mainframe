import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { GameMap } from '../sim/types';
import { planDecor } from './decor';
import { createDecor } from './decorMesh';
import { QUALITY, snapToTexel, type QualityLevel } from './quality';

// Late afternoon: a warm sun high enough to keep shadows readable, the sky and the sand lighting what it misses.
const SUN_COLOR = 0xffd6a8;
const SUN_INTENSITY = 3.1;
const SUN_ELEVATION = (34 * Math.PI) / 180;
// Shadows fall toward +x and +z, down and to the right on screen.
const SUN_AZIMUTH = Math.atan2(-0.4, -0.6);
const SUN_DISTANCE = 150;
const SKY_FILL = 0x86a4d0;
const GROUND_FILL = 0x7a5a3a;
const FILL_INTENSITY = 0.55;
// Image-based light from a sky-over-sand gradient: shade turns blue from above and warm from the ground's bounce, and metal picks up the sky.
const ENV_INTENSITY = 0.45;
const ENV_SAND = '#a07850';
const SHADOW_SPAN = 140;
const SHADOW_NEAR = 1;
const SHADOW_FAR = 320;
const SHADOW_BIAS = -0.0004;
const SHADOW_NORMAL_BIAS = 0.04;
const SHADOW_SOFTNESS = 2.5;

const HAZE = 0xd9b88c;
const SKY_TOP = '#8fa8c4';
const SKY_HORIZON = '#e0bf90';
const SKY_PX = 256;
// Measured from the focus, so the focus stays clear at any zoom while the top of the screen fades.
const FOG_NEAR_MARGIN = 2;
const FOG_FAR_MARGIN = 65;
const EXPOSURE = 1;

const MSAA_SAMPLES = 4;
const BLOOM_STRENGTH = 0.45;
const BLOOM_RADIUS = 0.4;
const BLOOM_THRESHOLD = 1;

// Display-space grade, after tone mapping: contrast, saturation, warm highlights over cool shadows, and a vignette.
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 1.2);
      c = (c - 0.5) * 1.06 + 0.5;
      // Lifted toe: shadows stay readable instead of crushing to black.
      c = mix(c, c * 0.88 + 0.06, 1.0 - smoothstep(0.0, 0.5, l));
      c *= mix(vec3(0.97, 0.99, 1.03), vec3(1.02, 1.0, 0.97), smoothstep(0.15, 0.75, l));
      vec2 d = vUv - 0.5;
      c *= mix(vec3(1.0), vec3(0.86, 0.84, 0.82), smoothstep(0.45, 0.95, length(d * vec2(1.1, 1.0))));
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
};

export interface View {
  scene: THREE.Scene; renderer: THREE.WebGLRenderer;
  render(camera: THREE.Camera, focus: { x: number; y: number }): void;
  resize(): void;
  setQuality(level: QualityLevel): void;
  stats(): { calls: number; triangles: number };
  onContextLost(cb: () => void): void;
}

// An equirectangular gradient: rays above the horizon see the sky, rays below it the haze.
function createSky(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = SKY_PX;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, SKY_PX / 2);
  gradient.addColorStop(0, SKY_TOP);
  gradient.addColorStop(1, SKY_HORIZON);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1, SKY_PX / 2);
  ctx.fillStyle = SKY_HORIZON;
  ctx.fillRect(0, SKY_PX / 2, 1, SKY_PX / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// The sky above the horizon, the sand below it.
function createEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = SKY_PX;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, SKY_PX);
  gradient.addColorStop(0, SKY_TOP);
  gradient.addColorStop(0.48, SKY_HORIZON);
  gradient.addColorStop(0.52, ENV_SAND);
  gradient.addColorStop(1, ENV_SAND);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 1, SKY_PX);
  const source = new THREE.CanvasTexture(canvas);
  source.mapping = THREE.EquirectangularReflectionMapping;
  source.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(source).texture;
  pmrem.dispose();
  source.dispose();
  return env;
}

export function createScene(canvas: HTMLCanvasElement, map: GameMap, seed: number): View {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = EXPOSURE;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // Counted over every pass of a frame (shadow, scene, bloom), reset in render().
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  scene.background = createSky();
  scene.environment = createEnvironment(renderer);
  scene.environmentIntensity = ENV_INTENSITY;
  const fog = new THREE.Fog(HAZE);
  scene.fog = fog;

  const decor = createDecor(planDecor(map, seed), map);
  scene.add(decor.group);

  scene.add(new THREE.HemisphereLight(SKY_FILL, GROUND_FILL, FILL_INTENSITY));
  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  const sunOffset = new THREE.Vector3(
    Math.cos(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
    Math.sin(SUN_ELEVATION),
    Math.sin(SUN_AZIMUTH) * Math.cos(SUN_ELEVATION),
  ).multiplyScalar(SUN_DISTANCE);
  const s = sun.shadow.camera;
  s.left = -SHADOW_SPAN / 2;
  s.right = SHADOW_SPAN / 2;
  s.top = SHADOW_SPAN / 2;
  s.bottom = -SHADOW_SPAN / 2;
  s.near = SHADOW_NEAR;
  s.far = SHADOW_FAR;
  sun.shadow.bias = SHADOW_BIAS;
  sun.shadow.normalBias = SHADOW_NORMAL_BIAS;
  sun.shadow.radius = SHADOW_SOFTNESS;
  scene.add(sun, sun.target);

  // The axes of the shadow camera, which looks from the sun toward its target with +Y up.
  const right = new THREE.Vector3(), up = new THREE.Vector3(), back = new THREE.Vector3();
  new THREE.Matrix4().lookAt(sunOffset, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP).extractBasis(right, up, back);
  const focusPoint = new THREE.Vector3();
  const placeSun = (focus: { x: number; y: number }): void => {
    focusPoint.set(focus.x, 0, focus.y);
    const snapped = snapToTexel(focusPoint.dot(right), focusPoint.dot(up), SHADOW_SPAN / sun.shadow.mapSize.x);
    sun.target.position.set(0, 0, 0)
      .addScaledVector(right, snapped.x)
      .addScaledVector(up, snapped.y)
      .addScaledVector(back, focusPoint.dot(back));
    sun.position.copy(sun.target.position).add(sunOffset);
    sun.target.updateMatrixWorld();
  };

  let composer: EffectComposer | null = null;
  let renderPass: RenderPass | null = null;
  let bloom = false;
  const ensureComposer = (): void => {
    if (composer) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: MSAA_SAMPLES }));
    renderPass = new RenderPass(scene, new THREE.PerspectiveCamera());
    composer.addPass(renderPass);
    composer.addPass(new UnrealBloomPass(size, BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD));
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass(GRADE_SHADER));
  };
  // The bloom targets weigh hundreds of MB on a weak machine, which is exactly where the governor turns bloom off.
  const releaseComposer = (): void => {
    if (!composer) return;
    for (const pass of composer.passes) pass.dispose();
    composer.dispose();
    composer = null;
    renderPass = null;
  };

  const resize = (): void => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    composer?.setPixelRatio(renderer.getPixelRatio());
    composer?.setSize(canvas.clientWidth, canvas.clientHeight);
  };

  const lostListeners: Array<() => void> = [];
  // preventDefault lets the browser restore the context; three.js re-uploads its resources on restore.
  canvas.addEventListener('webglcontextlost', (ev) => { ev.preventDefault(); for (const cb of lostListeners) cb(); });
  canvas.addEventListener('webglcontextrestored', resize);

  return {
    scene,
    renderer,
    onContextLost(cb: () => void): void { lostListeners.push(cb); },
    render(camera: THREE.Camera, focus: { x: number; y: number }): void {
      const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      if (camera instanceof THREE.PerspectiveCamera && camera.aspect !== aspect) {
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
      }
      placeSun(focus);
      decor.update(performance.now() / 1000);
      const focusDistance = camera.position.distanceTo(focusPoint);
      fog.near = focusDistance + FOG_NEAR_MARGIN;
      fog.far = focusDistance + FOG_FAR_MARGIN;
      renderer.info.reset();
      if (bloom && composer && renderPass) {
        renderPass.camera = camera;
        composer.render();
      } else {
        renderer.render(scene, camera);
      }
    },
    resize,
    setQuality(level: QualityLevel): void {
      const spec = QUALITY[level];
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, spec.pixelRatio));
      sun.castShadow = spec.shadowMapSize > 0;
      if (sun.castShadow && sun.shadow.mapSize.x !== spec.shadowMapSize) {
        sun.shadow.mapSize.set(spec.shadowMapSize, spec.shadowMapSize);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
      bloom = spec.bloom;
      if (bloom) ensureComposer();
      else releaseComposer();
      decor.setDetail(spec.props, spec.clutter);
      resize();
    },
    stats(): { calls: number; triangles: number } {
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
  };
}
