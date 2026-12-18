import * as THREE from 'three';
import { CelestialAvatar } from '../render/avatar';
import { PLAYER_COLORS } from '../client/palette';
import { aiRgb } from './aiRoster';

const MAX_PIXEL_RATIO = 2;

export function fit(canvas: HTMLCanvasElement): { w: number; h: number; dpr: number } {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO);
  const w = Math.max(1, canvas.clientWidth), h = Math.max(1, canvas.clientHeight);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  return { w, h, dpr };
}

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Sand blown across the screen by gusts.
export class DustStorm {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly grains: { x: number; y: number; z: number; phase: number }[];
  private time = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const r = rng(7);
    this.grains = Array.from({ length: 220 }, () => ({ x: r(), y: r(), z: 0.2 + r() * 0.8, phase: r() * Math.PI * 2 }));
  }

  frame(dtMs: number): void {
    const { w, h, dpr } = fit(this.canvas);
    const dt = dtMs / 1000;
    this.time += dt;
    const gust = 1 + 0.6 * Math.sin(this.time * 0.35) + 0.25 * Math.sin(this.time * 1.3);
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    for (const g of this.grains) {
      g.x += dt * 0.05 * gust * (0.4 + g.z);
      g.y += dt * 0.006 * Math.sin(this.time * 0.8 + g.phase);
      if (g.x > 1.05) g.x = -0.05;
      const x = g.x * w, y = g.y * h;
      const len = 2 + g.z * 14 * gust;
      ctx.strokeStyle = `rgba(224, 178, 120, ${(0.05 + g.z * 0.22).toFixed(3)})`;
      ctx.lineWidth = 0.6 + g.z * 1.2;
      ctx.beginPath();
      ctx.moveTo(x - len, y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
  }
}

// A steel coolant line with glass windows, the AI's light pulsing through it toward the core (leftward), as in the game.
export class EnergyPipe {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly energy = document.createElement('canvas');
  private readonly bubbles: { x: number; y: number; speed: number; size: number }[];
  private colour: [number, number, number] = aiRgb(0);
  private time = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    const r = rng(11);
    this.bubbles = Array.from({ length: 26 }, () => ({ x: r(), y: r() * 2 - 1, speed: 0.6 + r() * 0.8, size: 0.8 + r() * 1.6 }));
  }

  setColour(color: number): void {
    this.colour = aiRgb(color);
  }

  frame(dtMs: number): void {
    const { w, h, dpr } = fit(this.canvas);
    this.time += dtMs / 1000;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const cy = h / 2, r = h * 0.28, glassR = r * 0.58;
    const flangeEvery = 130, flangeW = 12;

    const body = ctx.createLinearGradient(0, cy - r, 0, cy + r);
    body.addColorStop(0, '#1c1814');
    body.addColorStop(0.22, '#7a6f62');
    body.addColorStop(0.4, '#3a332b');
    body.addColorStop(0.85, '#15110e');
    body.addColorStop(1, '#060504');
    ctx.fillStyle = body;
    ctx.fillRect(0, cy - r, w, 2 * r);

    // Energy: the same pulse as the pipelines' shader, brightest in sharp crests.
    const e = this.energy;
    if (e.width !== this.canvas.width || e.height !== this.canvas.height) { e.width = this.canvas.width; e.height = this.canvas.height; }
    const ec = e.getContext('2d')!;
    ec.setTransform(dpr, 0, 0, dpr, 0, 0);
    ec.clearRect(0, 0, w, h);
    const [cr, cg, cb] = this.colour;
    const k = (Math.PI * 2) / 90;
    for (let x = 0; x < w; x += 2) {
      const pulse = 0.5 + 0.5 * Math.sin((x + this.time * 120) * k);
      const light = Math.min(1, 0.3 + 1.5 * pulse * pulse * pulse);
      ec.fillStyle = `rgba(${cr}, ${cg}, ${cb}, ${light.toFixed(3)})`;
      ec.fillRect(x, cy - glassR, 2, 2 * glassR);
      if (light > 0.85) {
        ec.fillStyle = `rgba(255, 255, 255, ${((light - 0.85) * 2.5).toFixed(3)})`;
        ec.fillRect(x, cy - glassR * 0.3, 2, glassR * 0.6);
      }
    }
    for (const b of this.bubbles) {
      const x = ((b.x * w - this.time * 140 * b.speed) % w + w) % w;
      ec.fillStyle = 'rgba(255, 255, 255, 0.7)';
      ec.beginPath();
      ec.arc(x, cy + b.y * glassR * 0.7, b.size, 0, Math.PI * 2);
      ec.fill();
    }
    // Only the windows show the energy: cut the steel bands out of it.
    ec.globalCompositeOperation = 'destination-out';
    for (let x = flangeEvery / 2; x < w + flangeW; x += flangeEvery) ec.fillRect(x - flangeW - 10, 0, 2 * flangeW + 20, h);
    ec.globalCompositeOperation = 'source-over';

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.filter = 'blur(6px)';
    ctx.globalAlpha = 0.9;
    ctx.drawImage(e, 0, 0, w, h);
    ctx.restore();
    ctx.drawImage(e, 0, 0, w, h);

    const shine = ctx.createLinearGradient(0, cy - glassR, 0, cy + glassR);
    shine.addColorStop(0, 'rgba(255,255,255,0.35)');
    shine.addColorStop(0.18, 'rgba(255,255,255,0.04)');
    shine.addColorStop(0.8, 'rgba(0,0,0,0)');
    shine.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = shine;
    ctx.fillRect(0, cy - glassR, w, 2 * glassR);

    for (let x = flangeEvery / 2; x < w + flangeW; x += flangeEvery) {
      const f = ctx.createLinearGradient(x - flangeW / 2, 0, x + flangeW / 2, 0);
      f.addColorStop(0, '#2a241e');
      f.addColorStop(0.35, '#8d8172');
      f.addColorStop(1, '#14110d');
      ctx.fillStyle = f;
      ctx.fillRect(x - flangeW / 2, cy - r - 7, flangeW, 2 * r + 14);
      ctx.fillStyle = '#b8a890';
      for (const by of [cy - r - 3, cy + r + 3]) {
        ctx.beginPath();
        ctx.arc(x, by, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      // Rust running down from the joint.
      const rust = ctx.createLinearGradient(0, cy, 0, cy + r + 12);
      rust.addColorStop(0, 'rgba(140, 62, 20, 0)');
      rust.addColorStop(1, 'rgba(140, 62, 20, 0.55)');
      ctx.fillStyle = rust;
      ctx.fillRect(x + flangeW / 2, cy, 5, r);
    }
  }
}

const CAMERA = { fov: 30, yaw: 0.7, pitch: 0.3, distance: 7.2 };

// The AI itself, the same avatar that lives in the mainframe during the game.
export class AiStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, 0.1, 50);
  private readonly avatar = new CelestialAvatar();
  private readonly colour = new THREE.Color();
  private readonly target = new THREE.Color();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO));
    this.scene.add(this.avatar.group);
    const { yaw, pitch, distance } = CAMERA;
    this.camera.position.set(distance * Math.cos(pitch) * Math.cos(yaw), distance * Math.sin(pitch), distance * Math.cos(pitch) * Math.sin(yaw));
    this.camera.lookAt(0, 0, 0);
  }

  setColour(color: number, instant = false): void {
    this.target.set(PLAYER_COLORS[color] ?? PLAYER_COLORS[0]!);
    if (instant) this.colour.copy(this.target);
  }

  frame(dtMs: number): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (w === 0 || h === 0) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.colour.lerp(this.target, Math.min(1, dtMs / 180));
    this.avatar.update(this.colour, dtMs);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SKYLINE = { width: 1600, height: 420 };

// Silhouettes of a ruined city: broken towers, bent antennas, sagging cables and a few beacons still lit.
export function skyline(seed: number, layer: 'far' | 'near'): SVGSVGElement {
  const r = rng(seed);
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${SKYLINE.width} ${SKYLINE.height}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
  svg.setAttribute('class', `home-skyline home-skyline-${layer}`);
  svg.setAttribute('aria-hidden', 'true');
  const near = layer === 'near';
  const H = SKYLINE.height;
  let path = '';
  const tops: [number, number][] = [];
  let x = -20;
  while (x < SKYLINE.width + 20) {
    const w = near ? 50 + r() * 140 : 30 + r() * 90;
    // The near layer stays low in the middle, where the panels are, and rises at the edges.
    const edge = Math.abs(x + w / 2 - SKYLINE.width / 2) / (SKYLINE.width / 2);
    const tall = near ? 40 + r() * 120 + edge * edge * 220 : 70 + r() * 220;
    const top = H - tall;
    path += `M${x.toFixed(1)} ${H} L${x.toFixed(1)} ${(top + r() * 20).toFixed(1)} `;
    const notches = 2 + Math.floor(r() * 4);
    for (let i = 1; i <= notches; i++) {
      const nx = x + (w * i) / (notches + 1);
      path += `L${nx.toFixed(1)} ${(top + (r() < 0.5 ? r() * 40 : -r() * 8)).toFixed(1)} `;
    }
    path += `L${(x + w).toFixed(1)} ${(top + r() * 30).toFixed(1)} L${(x + w).toFixed(1)} ${H} Z `;
    tops.push([x + w * (0.2 + r() * 0.6), top]);
    x += w + (r() < 0.3 ? r() * 40 : -r() * 10);
  }
  const add = (tag: string, attrs: Record<string, string | number>): SVGElement => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
    return node;
  };
  add('path', { d: path, class: 'skyline-mass' });
  for (const [tx, ty] of tops) {
    if (r() < 0.35) {
      const lean = (r() - 0.5) * 30, height = 30 + r() * 70;
      add('path', { d: `M${tx} ${ty + 4} L${tx + lean} ${ty - height} M${tx + lean * 0.6} ${ty - height * 0.6} L${tx + lean * 0.6 + 14} ${ty - height * 0.6 + 4}`, class: 'skyline-wire' });
      if (near && r() < 0.7) add('circle', { cx: tx + lean, cy: ty - height, r: 2.2, class: 'skyline-beacon', style: `animation-delay:${(r() * 3).toFixed(2)}s` });
    }
  }
  for (let i = 0; i + 1 < tops.length; i += 2) {
    if (r() < 0.5) continue;
    const [ax, ay] = tops[i]!, [bx, by] = tops[i + 1]!;
    add('path', { d: `M${ax} ${ay + 10} Q${(ax + bx) / 2} ${Math.max(ay, by) + 50} ${bx} ${by + 10}`, class: 'skyline-wire' });
  }
  return svg;
}
