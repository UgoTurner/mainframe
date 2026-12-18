import { fit, rng } from '../ui/homeFx';

// The intro's first act, painted on a 2D canvas: a living city, its war, its ruins, and the spent Earth around them.
// Everything is a function of the film's time, so a frame can be drawn at any moment.
export const STORY = { city: 0, war: 6.5, silence: 13, earth: 19.5, end: 26 } as const;
const CROSSFADE = 1.2;
const HORIZON = 0.8;

type Rgb = readonly [number, number, number];
const clamp = (v: number, lo = 0, hi = 1): number => Math.min(hi, Math.max(lo, v));
const ease = (t: number): number => { const c = clamp(t); return c * c * (3 - 2 * c); };
const span = (t: number, from: number, to: number): number => clamp((t - from) / (to - from));
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: Rgb, alpha = 1): string => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${alpha.toFixed(3)})`;

// Sky at the top, halfway down and on the horizon, for each moment of the act.
const SKIES: readonly { at: number; top: Rgb; mid: Rgb; low: Rgb }[] = [
  { at: STORY.city, top: [9, 13, 36], mid: [44, 36, 84], low: [232, 142, 84] },
  { at: STORY.war + 1.5, top: [24, 8, 14], mid: [96, 24, 22], low: [236, 96, 40] },
  { at: STORY.war + 5.5, top: [20, 6, 6], mid: [84, 22, 12], low: [226, 84, 28] },
  { at: STORY.silence + 2, top: [22, 13, 11], mid: [58, 28, 16], low: [192, 106, 42] },
  { at: STORY.end, top: [22, 13, 11], mid: [58, 28, 16], low: [192, 106, 42] },
];

interface Tower {
  x: number; w: number; h: number;
  cols: number; rows: number; lit: Float32Array;
  antenna: number; blink: number;
  // Seconds into the war at which it comes down, and the share of it left standing.
  fallAt: number; left: number;
  // Its broken top, as heights across its width once fallen.
  jag: number[];
}
interface Layer { towers: Tower[]; depth: number; day: Rgb; ruin: Rgb }

// Where and when the warheads land, in screen widths and seconds into the war.
const IMPACTS: readonly { x: number; at: number; from: number }[] = [
  { x: 0.24, at: 1.5, from: -0.2 }, { x: 0.68, at: 2.3, from: 1.2 }, { x: 0.45, at: 3.0, from: -0.15 },
  { x: 0.86, at: 3.5, from: 1.25 }, { x: 0.1, at: 4.0, from: 1.1 }, { x: 0.57, at: 4.5, from: -0.2 },
];
const MISSILE_FLIGHT = 1.5;
const BLAST_RADIUS = 0.16;

function makeLayer(seed: number, depth: number, minH: number, maxH: number, day: Rgb, ruin: Rgb): Layer {
  const r = rng(seed);
  const towers: Tower[] = [];
  let x = -0.08;
  while (x < 1.08) {
    const w = (0.03 + r() * 0.055) * (0.6 + depth * 0.6);
    const h = minH + r() * r() * (maxH - minH) + (r() < 0.12 ? 0.12 : 0);
    const cols = Math.max(2, Math.round(w * 90)), rows = Math.max(3, Math.round(h * 46));
    const lit = new Float32Array(cols * rows);
    for (let i = 0; i < lit.length; i++) lit[i] = r() < 0.55 ? 0.35 + r() * 0.65 : 0;
    const cx = x + w / 2;
    const hit = IMPACTS.filter((p) => Math.abs(p.x - cx) < BLAST_RADIUS).sort((a, b) => a.at - b.at)[0];
    const fallAt = hit ? hit.at + Math.abs(hit.x - cx) * 2.5 + r() * 0.3 : 4.6 + r() * 1.2;
    towers.push({
      x, w, h, cols, rows, lit, antenna: r() < 0.4 ? 0.02 + r() * 0.05 : 0, blink: r() * 6,
      fallAt, left: hit ? 0.25 + r() * 0.35 : 0.5 + r() * 0.4,
      jag: Array.from({ length: 6 }, () => r()),
    });
    x += w + (r() < 0.25 ? r() * 0.02 : -r() * 0.006);
  }
  return { towers, depth, day, ruin };
}

interface Mote { x: number; y: number; z: number; phase: number }
const motes = (seed: number, n: number): Mote[] => {
  const r = rng(seed);
  return Array.from({ length: n }, () => ({ x: r(), y: r(), z: 0.2 + r() * 0.8, phase: r() * Math.PI * 2 }));
};

export class StoryFilm {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly layers = [
    makeLayer(11, 0.3, 0.1, 0.34, [58, 44, 92], [70, 34, 20]),
    makeLayer(23, 0.6, 0.12, 0.46, [30, 24, 58], [38, 19, 12]),
    makeLayer(37, 1, 0.08, 0.3, [10, 9, 22], [12, 7, 6]),
  ];
  private readonly stars = motes(5, 140);
  private readonly traffic = motes(9, 26);
  private readonly ash = motes(13, 160);
  private readonly cores = motes(17, 15);
  private readonly rocks = motes(29, 46);
  private w = 1;
  private h = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  frame(t: number): void {
    const { w, h, dpr } = fit(this.canvas);
    this.w = w;
    this.h = h;
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    if (t < STORY.earth + CROSSFADE) this.city(t);
    const fade = span(t, STORY.earth, STORY.earth + CROSSFADE);
    if (fade > 0) {
      ctx.globalAlpha = ease(fade);
      this.earth(t - STORY.earth);
      ctx.globalAlpha = 1;
    }
    this.vignette();
  }

  private sky(t: number): { top: Rgb; mid: Rgb; low: Rgb } {
    let i = 0;
    while (i < SKIES.length - 2 && t >= SKIES[i + 1]!.at) i++;
    const a = SKIES[i]!, b = SKIES[i + 1]!, k = ease(span(t, a.at, b.at));
    return { top: mixRgb(a.top, b.top, k), mid: mixRgb(a.mid, b.mid, k), low: mixRgb(a.low, b.low, k) };
  }

  private city(t: number): void {
    const { ctx, w, h } = this;
    const war = t - STORY.war, silence = t - STORY.silence;
    const ground = h * HORIZON;
    // A slow push toward the skyline, and the ground shaking under each blast.
    const zoom = 1 + 0.07 * span(t, 0, STORY.earth);
    let shake = 0;
    for (const p of IMPACTS) shake += Math.max(0, 1 - Math.abs(war - p.at - 0.15) / 0.6);
    const sx = Math.sin(t * 71) * shake * h * 0.006, sy = Math.cos(t * 83) * shake * h * 0.008;

    const sky = this.sky(t);
    const g = ctx.createLinearGradient(0, 0, 0, ground);
    g.addColorStop(0, css(sky.top));
    g.addColorStop(0.55, css(sky.mid));
    g.addColorStop(1, css(sky.low));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    const night = 1 - span(war, 0.5, 2.5);
    if (night > 0) {
      for (const s of this.stars) {
        const twinkle = 0.5 + 0.5 * Math.sin(t * (1 + s.z * 2) + s.phase);
        ctx.fillStyle = `rgba(235, 238, 255, ${(night * (0.25 + 0.6 * twinkle) * s.z * (1 - s.y)).toFixed(3)})`;
        ctx.fillRect(s.x * w, s.y * ground * 0.75, 1 + s.z, 1 + s.z);
      }
    }
    // The sun going down behind the city, later a disc choked by dust.
    const sunX = w * 0.7, sunY = ground - h * (0.1 - 0.05 * span(t, 0, STORY.war));
    const dusty = span(silence, 0, 2);
    const sun = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * (0.5 + 0.15 * dusty));
    sun.addColorStop(0, `rgba(255, 240, 200, ${0.95 - 0.25 * dusty})`);
    sun.addColorStop(0.05, `rgba(255, 190, 110, ${0.8 - 0.3 * dusty})`);
    sun.addColorStop(0.2, 'rgba(230, 110, 50, 0.28)');
    sun.addColorStop(1, 'rgba(200, 80, 30, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, ground);

    ctx.save();
    ctx.translate(w / 2 + sx, ground + sy);
    ctx.scale(zoom, zoom);
    ctx.translate(-w / 2, -ground);

    this.layers.forEach((layer, i) => {
      if (i === 1) { this.missiles(war, ground); this.smoke(t, war, ground); }
      this.towers(layer, t, war, ground);
      // Haze between two rows of towers gives the city its depth.
      const haze = ctx.createLinearGradient(0, ground - h * 0.3, 0, ground);
      haze.addColorStop(0, css(sky.low, 0));
      haze.addColorStop(1, css(sky.low, i === 2 ? 0 : 0.34 - i * 0.1));
      ctx.fillStyle = haze;
      ctx.fillRect(-w, ground - h * 0.3, w * 3, h * 0.3);
    });
    this.blasts(war, ground);

    ctx.fillStyle = '#060404';
    ctx.fillRect(-w, ground - 1, w * 3, h);
    ctx.restore();

    if (war < 1.5) this.airTraffic(t, 1 - span(war, 0, 1.5), ground);
    if (silence > -1) this.ashFall(t, span(silence, -1, 1.5));
    if (silence > 1.6) this.wakeCores(t, silence - 1.6, ground, zoom);

    let flash = 0;
    for (const p of IMPACTS) flash = Math.max(flash, 1 - Math.abs(war - p.at) / (war < p.at ? 0.05 : 0.5));
    if (flash > 0) {
      ctx.fillStyle = `rgba(255, 236, 200, ${(flash * 0.5).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  private towers(layer: Layer, t: number, war: number, ground: number): void {
    const { ctx, w, h } = this;
    const ruined = span(war, 1, 6);
    const body = css(mixRgb(layer.day, layer.ruin, ruined));
    const push = (layer.depth - 0.5) * w * 0.02 * span(t, 0, STORY.earth);
    for (const tw of layer.towers) {
      const fall = span(war, tw.fallAt, tw.fallAt + 0.9);
      const standing = 1 - (1 - tw.left) * fall * fall;
      const x = tw.x * w + push * (tw.x - 0.5) * 2, bw = tw.w * w, full = tw.h * h, bh = full * standing;
      const top = ground - bh;
      ctx.fillStyle = body;
      if (fall <= 0) {
        ctx.fillRect(x, top, bw + 0.5, bh);
      } else {
        // The broken top: a jagged line instead of a roof.
        const bite = Math.min(bh * 0.5, full * 0.12 * fall);
        ctx.beginPath();
        ctx.moveTo(x, ground);
        ctx.lineTo(x, top + tw.jag[0]! * bite);
        tw.jag.forEach((j, k) => ctx.lineTo(x + (bw * (k + 0.5)) / tw.jag.length, top + j * bite * (k % 2 ? 1 : 0.2)));
        ctx.lineTo(x + bw, top + tw.jag[5]! * bite);
        ctx.lineTo(x + bw, ground);
        ctx.fill();
      }
      if (tw.antenna > 0 && fall <= 0) {
        ctx.fillRect(x + bw * 0.5 - 0.5, top - tw.antenna * h, 1.2, tw.antenna * h);
        if (Math.sin(t * 2.2 + tw.blink) > 0.6) {
          ctx.fillStyle = 'rgba(255, 70, 60, 0.9)';
          ctx.fillRect(x + bw * 0.5 - 1.5, top - tw.antenna * h - 1.5, 3, 3);
        }
      }
      // Windows: lit while the tower stands and its power holds, flickering as the war closes in.
      const power = 1 - span(war, tw.fallAt - 1.2, tw.fallAt - 0.1);
      if (power <= 0) continue;
      const cw = bw / tw.cols, ch = full / tw.rows;
      const flicker = war > 0 ? 0.6 + 0.4 * Math.sin(t * 23 + tw.blink * 5) : 1;
      for (let r = 0; r < tw.rows; r++) {
        const y = ground - full + r * ch + ch * 0.25;
        if (y < top + 2) continue;
        for (let c = 0; c < tw.cols; c++) {
          const lit = tw.lit[r * tw.cols + c]!;
          if (lit === 0) continue;
          const glow = lit * power * flicker * (0.45 + 0.55 * layer.depth) * (0.85 + 0.15 * Math.sin(t * 0.7 + lit * 40));
          ctx.fillStyle = lit > 0.9 ? `rgba(190, 225, 255, ${glow.toFixed(3)})` : `rgba(255, 196, 110, ${glow.toFixed(3)})`;
          ctx.fillRect(x + c * cw + cw * 0.22, y, cw * 0.56, ch * 0.5);
        }
      }
    }
    // Dust thrown up where a tower comes down.
    for (const tw of layer.towers) {
      const age = war - tw.fallAt;
      if (age <= 0 || age > 3) continue;
      const cx = (tw.x + tw.w / 2) * w, r = h * (0.03 + 0.07 * Math.sqrt(age)) * (0.5 + layer.depth * 0.5);
      const puff = ctx.createRadialGradient(cx, ground, 0, cx, ground, r);
      puff.addColorStop(0, `rgba(150, 100, 70, ${(0.55 * (1 - age / 3)).toFixed(3)})`);
      puff.addColorStop(1, 'rgba(120, 70, 40, 0)');
      ctx.fillStyle = puff;
      ctx.fillRect(cx - r, ground - r, r * 2, r);
    }
  }

  private missiles(war: number, ground: number): void {
    const { ctx, w, h } = this;
    for (const p of IMPACTS) {
      const flight = span(war, p.at - MISSILE_FLIGHT, p.at);
      const fade = 1 - span(war, p.at, p.at + 2.5);
      if (flight <= 0 || fade <= 0) continue;
      // A ballistic arc from off screen down to the impact, its trail left hanging in the sky.
      const x0 = p.from * w, x1 = p.x * w, peak = h * 0.62;
      const at = (k: number): [number, number] => [x0 + (x1 - x0) * k, ground - h * 0.02 - peak * 4 * k * (1 - k) * 0.5 - (1 - k) * h * 0.35];
      ctx.lineWidth = Math.max(1.2, h * 0.003);
      ctx.strokeStyle = `rgba(255, 214, 170, ${(0.55 * fade).toFixed(3)})`;
      ctx.beginPath();
      const steps = 28;
      for (let i = 0; i <= steps * flight; i++) {
        const [x, y] = at(i / steps);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
      if (flight < 1) {
        const [x, y] = at(flight);
        const head = ctx.createRadialGradient(x, y, 0, x, y, h * 0.03);
        head.addColorStop(0, 'rgba(255, 250, 230, 1)');
        head.addColorStop(0.3, 'rgba(255, 170, 80, 0.7)');
        head.addColorStop(1, 'rgba(255, 90, 30, 0)');
        ctx.fillStyle = head;
        ctx.fillRect(x - h * 0.03, y - h * 0.03, h * 0.06, h * 0.06);
      }
    }
  }

  private blasts(war: number, ground: number): void {
    const { ctx, w, h } = this;
    for (const p of IMPACTS) {
      const age = war - p.at;
      if (age <= 0 || age > 3.5) continue;
      const x = p.x * w, grow = 1 - Math.exp(-age * 2.2), fade = 1 - span(age, 0.4, 3.5);
      const r = h * 0.34 * grow;
      const ball = ctx.createRadialGradient(x, ground, 0, x, ground, r);
      ball.addColorStop(0, `rgba(255, 248, 220, ${fade.toFixed(3)})`);
      ball.addColorStop(0.25, `rgba(255, 176, 70, ${(0.9 * fade).toFixed(3)})`);
      ball.addColorStop(0.6, `rgba(214, 70, 24, ${(0.55 * fade).toFixed(3)})`);
      ball.addColorStop(1, 'rgba(90, 20, 10, 0)');
      ctx.fillStyle = ball;
      ctx.beginPath();
      ctx.arc(x, ground, r, Math.PI, 0);
      ctx.fill();
      // The shock front racing out along the ground.
      const ring = span(age, 0, 1.4);
      if (ring < 1) {
        ctx.strokeStyle = `rgba(255, 230, 190, ${(0.7 * (1 - ring)).toFixed(3)})`;
        ctx.lineWidth = h * 0.006 * (1 - ring) + 1;
        ctx.beginPath();
        ctx.ellipse(x, ground, w * 0.42 * ring, h * 0.16 * ring, 0, Math.PI, 0);
        ctx.stroke();
      }
    }
  }

  // Columns of smoke leaning in the wind over every impact, long after the fire.
  private smoke(t: number, war: number, ground: number): void {
    const { ctx, w, h } = this;
    for (const p of IMPACTS) {
      const age = war - p.at - 0.4;
      if (age <= 0) continue;
      const rise = Math.min(1, age / 5), alpha = 0.34 * Math.min(1, age) * (1 - 0.35 * span(t, STORY.silence + 2, STORY.earth));
      for (let i = 0; i < 9; i++) {
        const k = i / 8;
        if (k > rise) break;
        const sway = Math.sin(t * 0.5 + i * 0.8 + p.x * 9) * h * 0.012 * i;
        const x = p.x * w + k * k * w * 0.07 + sway, y = ground - k * h * 0.6, r = h * (0.035 + 0.075 * k);
        const puff = ctx.createRadialGradient(x, y, 0, x, y, r);
        puff.addColorStop(0, `rgba(26, 16, 14, ${alpha.toFixed(3)})`);
        puff.addColorStop(1, 'rgba(26, 16, 14, 0)');
        ctx.fillStyle = puff;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
    }
  }

  // Lights crossing the evening sky in lanes: the last traffic of the old world.
  private airTraffic(t: number, alpha: number, ground: number): void {
    const { ctx, w, h } = this;
    for (const m of this.traffic) {
      const dir = m.phase > Math.PI ? 1 : -1, lane = ground * (0.2 + m.y * 0.55);
      const x = ((((m.x + t * (0.02 + m.z * 0.05) * dir) % 1) + 1) % 1) * w * 1.2 - w * 0.1;
      const len = h * 0.03 * m.z;
      const trail = ctx.createLinearGradient(x - len * dir, lane, x, lane);
      trail.addColorStop(0, 'rgba(255, 220, 160, 0)');
      trail.addColorStop(1, dir > 0 ? `rgba(255, 226, 170, ${(0.8 * alpha * m.z).toFixed(3)})` : `rgba(255, 120, 100, ${(0.8 * alpha * m.z).toFixed(3)})`);
      ctx.strokeStyle = trail;
      ctx.lineWidth = 1 + m.z;
      ctx.beginPath();
      ctx.moveTo(x - len * dir, lane);
      ctx.lineTo(x, lane);
      ctx.stroke();
    }
  }

  private ashFall(t: number, alpha: number): void {
    const { ctx, w, h } = this;
    for (const m of this.ash) {
      const y = ((m.y + t * (0.02 + m.z * 0.045)) % 1) * h;
      const x = ((m.x + Math.sin(t * 0.4 + m.phase) * 0.015 + t * 0.008 * m.z) % 1) * w;
      const ember = m.phase < 0.5;
      ctx.fillStyle = ember ? `rgba(255, 140, 60, ${(alpha * (0.4 + 0.4 * Math.sin(t * 5 + m.phase * 30))).toFixed(3)})` : `rgba(190, 170, 150, ${(alpha * 0.1 + alpha * 0.3 * m.z).toFixed(3)})`;
      const s = 1 + m.z * 2;
      ctx.fillRect(x, y, s, s);
    }
  }

  // In the ruins the machines come back on, one by one, and find each other.
  private wakeCores(t: number, age: number, ground: number, zoom: number): void {
    const { ctx, w, h } = this;
    const spots = this.cores.map((c, i) => ({
      x: w / 2 + (0.06 + c.x * 0.88 - 0.5) * w * zoom, y: ground - h * (0.03 + c.y * 0.2) * zoom,
      on: clamp((age - i * 0.22) / 0.4), pulse: 0.7 + 0.3 * Math.sin(t * 3 + c.phase),
    }));
    ctx.lineWidth = 1;
    spots.forEach((a, i) => {
      const b = spots[i + 1];
      if (!b || b.on <= 0) return;
      ctx.strokeStyle = `rgba(111, 156, 240, ${(0.3 * b.on).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(a.x + (b.x - a.x) * b.on, a.y + (b.y - a.y) * b.on);
      ctx.stroke();
    });
    for (const s of spots) {
      if (s.on <= 0) continue;
      const r = h * 0.03 * s.pulse;
      const glow = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
      glow.addColorStop(0, `rgba(215, 232, 255, ${s.on.toFixed(3)})`);
      glow.addColorStop(0.18, `rgba(111, 156, 240, ${(0.75 * s.on).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(60, 110, 230, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(s.x - r, s.y - r, r * 2, r * 2);
    }
  }

  // The spent Earth: a dead plain, its machines stopped, and one ship standing on the horizon.
  private earth(t: number): void {
    const { ctx, w, h } = this;
    const horizon = h * 0.6;
    const drift = t * w * 0.006;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#1a100c');
    sky.addColorStop(0.5, '#6b3a1c');
    sky.addColorStop(1, '#e0a868');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon + 1);
    const sunX = w * 0.26 - drift * 0.2, sunY = horizon - h * 0.06;
    const sun = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, h * 0.6);
    sun.addColorStop(0, 'rgba(255, 244, 214, 0.95)');
    sun.addColorStop(0.06, 'rgba(255, 206, 130, 0.75)');
    sun.addColorStop(0.3, 'rgba(224, 130, 60, 0.25)');
    sun.addColorStop(1, 'rgba(200, 90, 30, 0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, horizon);

    // Far mesas, then the ship in front of them.
    const r = rng(41);
    ctx.fillStyle = '#8a5a34';
    ctx.beginPath();
    ctx.moveTo(-w * 0.1, horizon);
    for (let x = -0.1; x <= 1.2; x += 0.035) ctx.lineTo(x * w - drift * 0.3, horizon - h * (0.012 + r() * 0.05 * (r() < 0.3 ? 2 : 0.5)));
    ctx.lineTo(w * 1.2, horizon);
    ctx.fill();
    this.ship(w * 0.7 - drift * 0.5, horizon, h * (0.2 + 0.012 * t), t);

    const ground = ctx.createLinearGradient(0, horizon, 0, h);
    ground.addColorStop(0, '#a87644');
    ground.addColorStop(0.25, '#7a4d2a');
    ground.addColorStop(1, '#1e120a');
    ctx.fillStyle = ground;
    ctx.fillRect(0, horizon, w, h - horizon);
    // Cracks running to the vanishing point, and the dry bed of a river.
    const vx = w * 0.55 - drift;
    ctx.strokeStyle = 'rgba(30, 16, 8, 0.4)';
    for (let i = 0; i < 26; i++) {
      const a = (i / 25 - 0.5) * 2.9, len = h * (0.5 + r() * 0.6);
      ctx.lineWidth = 0.6 + r() * 1.4;
      ctx.beginPath();
      let px = vx + Math.sin(a) * h * 0.02, py = horizon + 2;
      ctx.moveTo(px, py);
      for (let k = 1; k <= 7; k++) {
        const d = (k / 7) ** 2 * len;
        px = vx + Math.sin(a + (r() - 0.5) * 0.18) * d * 2.2;
        py = horizon + 2 + Math.cos(a) * d * 0.8;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(40, 22, 12, 0.5)';
    ctx.beginPath();
    ctx.moveTo(vx - h * 0.01, horizon + 2);
    ctx.bezierCurveTo(vx - w * 0.12, horizon + h * 0.12, vx + w * 0.1, horizon + h * 0.2, vx - w * 0.3, h);
    ctx.lineTo(vx - w * 0.05, h);
    ctx.bezierCurveTo(vx + w * 0.2, horizon + h * 0.22, vx - w * 0.06, horizon + h * 0.1, vx + h * 0.01, horizon + 2);
    ctx.fill();

    // Scrap and stones, larger as they come closer.
    for (const m of this.rocks) {
      const depth = m.z * m.z, y = horizon + depth * (h - horizon) * 0.95 + 3;
      const x = ((((m.x * 1.4 - 0.2) * w - drift * (0.6 + depth * 3)) % (w * 1.4)) + w * 1.4) % (w * 1.4) - w * 0.2;
      const s = h * (0.004 + depth * 0.035);
      ctx.fillStyle = m.phase < 2 ? `rgba(96, 44, 22, ${0.5 + depth * 0.5})` : `rgba(24, 14, 9, ${0.5 + depth * 0.5})`;
      ctx.beginPath();
      ctx.moveTo(x - s, y);
      ctx.lineTo(x - s * 0.5, y - s * (0.5 + (m.phase % 1) * 0.6));
      ctx.lineTo(x + s * 0.4, y - s * 0.8);
      ctx.lineTo(x + s, y);
      ctx.fill();
    }
    // Pumps stopped mid-stroke and a line of pylons going nowhere.
    this.pumpjack(w * 0.14 - drift * 1.2, horizon + h * 0.1, h * 0.12, -0.3);
    this.pumpjack(w * 0.4 - drift * 0.9, horizon + h * 0.045, h * 0.06, 0.25);
    this.pumpjack(w * 0.94 - drift * 1.6, horizon + h * 0.17, h * 0.17, 0.1);
    ctx.strokeStyle = '#1a0f09';
    let last: [number, number] | null = null;
    for (let i = 0; i < 6; i++) {
      const d = 1 / (1 + i * 0.7), x = w * (0.98 - 0.09 * i) - drift * (0.5 + d), base = horizon + h * 0.26 * d, top = base - h * 0.3 * d;
      const lean = (i % 3 === 1 ? 0.18 : -0.04) * h * d;
      ctx.lineWidth = 1 + 4 * d;
      ctx.beginPath();
      ctx.moveTo(x, base);
      ctx.lineTo(x + lean, top);
      ctx.moveTo(x + lean - h * 0.03 * d, top + h * 0.02 * d);
      ctx.lineTo(x + lean + h * 0.03 * d, top + h * 0.02 * d);
      ctx.stroke();
      if (last) {
        ctx.lineWidth = 0.6 + d;
        ctx.beginPath();
        ctx.moveTo(last[0], last[1]);
        ctx.quadraticCurveTo((last[0] + x + lean) / 2, Math.max(last[1], top) + h * 0.07 * d, x + lean, top + h * 0.02 * d);
        ctx.stroke();
      }
      last = [x + lean, top + h * 0.02 * d];
    }
    // Sand blown low across the plain.
    for (const m of this.ash) {
      const x = ((m.x + t * (0.05 + m.z * 0.12)) % 1) * w * 1.1 - w * 0.05, y = horizon + m.y * m.y * (h - horizon);
      ctx.strokeStyle = `rgba(232, 190, 130, ${(0.05 + m.z * 0.16).toFixed(3)})`;
      ctx.lineWidth = 0.6 + m.z;
      ctx.beginPath();
      ctx.moveTo(x - 6 - m.z * 26, y);
      ctx.lineTo(x, y);
      ctx.stroke();
    }
    this.gauges(t);
  }

  // The Mothership as the game draws it, seen from afar: pad, keel, stepped hull, thrusters, and its crystal still alight.
  private ship(x: number, ground: number, s: number, t: number): void {
    const { ctx, h } = this;
    const pulse = 0.75 + 0.25 * Math.sin(t * 2.4);
    const beam = ctx.createLinearGradient(0, ground - s * 1.1, 0, 0);
    beam.addColorStop(0, `rgba(255, 217, 138, ${(0.55 * pulse).toFixed(3)})`);
    beam.addColorStop(1, 'rgba(255, 217, 138, 0)');
    ctx.fillStyle = beam;
    ctx.fillRect(x - s * 0.012, 0, s * 0.024, ground - s * 1.05);
    const halo = ctx.createRadialGradient(x, ground - s * 0.86, 0, x, ground - s * 0.86, s * 0.55);
    halo.addColorStop(0, `rgba(255, 224, 150, ${(0.5 * pulse).toFixed(3)})`);
    halo.addColorStop(1, 'rgba(255, 200, 110, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(x - s * 0.6, ground - s * 1.5, s * 1.2, s * 1.2);

    ctx.fillStyle = '#3a2416';
    const poly = (pts: readonly (readonly [number, number])[]): void => {
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(x + px * s, ground - py * s) : ctx.moveTo(x + px * s, ground - py * s)));
      ctx.fill();
    };
    poly([[-0.34, 0], [-0.34, 0.03], [0.34, 0.03], [0.34, 0]]);
    poly([[-0.07, 0.03], [-0.26, 0.25], [0.26, 0.25], [0.07, 0.03]]);
    poly([[-0.27, 0.25], [-0.27, 0.29], [-0.14, 0.66], [0.14, 0.66], [0.27, 0.29], [0.27, 0.25]]);
    for (const side of [-1, 1]) {
      poly([[side * 0.2, 0.12], [side * 0.3, 0.12], [side * 0.3, 0.36], [side * 0.25, 0.46], [side * 0.2, 0.36]]);
      poly([[side * 0.26, 0.36], [side * 0.4, 0.46], [side * 0.38, 0.5], [side * 0.24, 0.42]]);
      poly([[side * 0.07, 0.66], [side * 0.12, 0.66], [side * 0.12, 0.86], [side * 0.07, 0.86]]);
    }
    ctx.fillStyle = `rgba(255, 226, 160, ${pulse.toFixed(3)})`;
    poly([[0, 0.66], [-0.05, 0.74], [-0.05, 0.9], [0, 1.02], [0.05, 0.9], [0.05, 0.74]]);
    ctx.fillStyle = `rgba(255, 217, 138, ${(0.8 * pulse).toFixed(3)})`;
    ctx.fillRect(x - s * 0.2, ground - s * 0.345, s * 0.4, Math.max(1, s * 0.012));
    // Heat haze where it meets the ground.
    const haze = ctx.createLinearGradient(0, ground - h * 0.03, 0, ground + 1);
    haze.addColorStop(0, 'rgba(224, 168, 104, 0)');
    haze.addColorStop(1, 'rgba(224, 168, 104, 0.55)');
    ctx.fillStyle = haze;
    ctx.fillRect(x - s, ground - h * 0.03, s * 2, h * 0.03 + 1);
  }

  private pumpjack(x: number, base: number, s: number, tilt: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, base);
    ctx.strokeStyle = ctx.fillStyle = '#160d08';
    ctx.lineWidth = Math.max(1.5, s * 0.07);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-s * 0.35, 0);
    ctx.lineTo(0, -s * 0.75);
    ctx.lineTo(s * 0.35, 0);
    ctx.moveTo(-s * 0.9, 0);
    ctx.lineTo(s * 0.9, 0);
    ctx.stroke();
    ctx.translate(0, -s * 0.75);
    ctx.rotate(tilt);
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, 0);
    ctx.lineTo(s * 0.75, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-s * 0.85, s * 0.12, s * 0.2, -Math.PI / 2, Math.PI / 2, true);
    ctx.fill();
    ctx.lineWidth = Math.max(1, s * 0.03);
    ctx.beginPath();
    ctx.moveTo(s * 0.7, 0);
    ctx.lineTo(s * 0.7 - Math.sin(tilt) * s * 0.4, s * 0.55);
    ctx.stroke();
    ctx.restore();
  }

  // What the planet has left, read out as the machines read it: nothing.
  private gauges(t: number): void {
    const { ctx, w, h } = this;
    const unit = Math.max(11, h * 0.019);
    const x = w * 0.08, top = h * 0.2, width = Math.min(w * 0.26, unit * 22);
    ctx.font = `${unit}px ui-monospace, "JetBrains Mono", "DejaVu Sans Mono", Menlo, monospace`;
    ctx.textBaseline = 'middle';
    const show = span(t, 0.9, 1.5);
    ctx.fillStyle = `rgba(111, 156, 240, ${(0.9 * show).toFixed(3)})`;
    ctx.fillText('◢ PLANETARY RESERVES // LAST SURVEY', x, top - unit * 2);
    [['WATER', 0.31, 1.3], ['ORE', 0.44, 1.7], ['FUEL', 0.22, 2.1], ['ARABLE SOIL', 0.17, 2.5]].forEach(([label, start, at], i) => {
      const y = top + i * unit * 2.4;
      const left = (start as number) * (1 - ease(span(t, at as number, (at as number) + 1.8)));
      const empty = left <= 0.001;
      ctx.fillStyle = `rgba(238, 225, 191, ${(0.85 * show).toFixed(3)})`;
      ctx.fillText(label as string, x, y);
      ctx.strokeStyle = `rgba(238, 225, 191, ${(0.4 * show).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.strokeRect(x + unit * 8.5, y - unit * 0.4, width, unit * 0.8);
      ctx.fillStyle = `rgba(224, 178, 120, ${(0.9 * show).toFixed(3)})`;
      ctx.fillRect(x + unit * 8.5 + 2, y - unit * 0.4 + 2, Math.max(0, (width - 4) * left), unit * 0.8 - 4);
      const blink = empty && Math.sin(t * 9) > -0.3;
      ctx.fillStyle = empty ? `rgba(224, 88, 42, ${blink ? show.toFixed(3) : '0.25'})` : `rgba(238, 225, 191, ${(0.85 * show).toFixed(3)})`;
      ctx.fillText(empty ? 'DEPLETED' : `${(left * 100).toFixed(1).padStart(5)} %`, x + unit * 9.5 + width, y);
    });
  }

  private vignette(): void {
    const { ctx, w, h } = this;
    const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    v.addColorStop(0, 'rgba(0, 0, 0, 0)');
    v.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  }
}
