import type { SoundName } from '../app/cues';

export interface SoundOut { play(name: SoundName, gain: number, pan: number): void }

const HEARING_RANGE = 60;
const PAN_RANGE = 40;
const MIN_GAIN = 0.02;
const FAST_NAMES: readonly SoundName[] = ['shot', 'clang', 'pop'];
const FAST_GAP_MS = 60;
const SLOW_GAP_MS = 150;

export class SoundBoard {
  volume = 1;
  private listener = { x: 0, y: 0 };
  private lastPlayed = new Map<SoundName, number>();

  constructor(private readonly out: SoundOut) {}

  setListener(x: number, y: number): void {
    this.listener = { x, y };
  }

  cue(name: SoundName, at: { x: number; y: number } | null, nowMs: number): void {
    let gain = this.volume, pan = 0;
    if (at) {
      gain *= Math.max(0, 1 - Math.hypot(at.x - this.listener.x, at.y - this.listener.y) / HEARING_RANGE);
      pan = Math.min(1, Math.max(-1, (at.x - this.listener.x) / PAN_RANGE));
    }
    if (gain < MIN_GAIN) return;
    const last = this.lastPlayed.get(name);
    if (last !== undefined && nowMs - last < (FAST_NAMES.includes(name) ? FAST_GAP_MS : SLOW_GAP_MS)) return;
    this.lastPlayed.set(name, nowMs);
    this.out.play(name, gain, pan);
  }
}

type Ctx = AudioContext;
type Voice = { dest: AudioNode; t: number };

const NOISE_SECONDS = 2;
const LIMITER_THRESHOLD_DB = -6;
const LIMITER_KNEE_DB = 0;
const LIMITER_RATIO = 20;
const LIMITER_ATTACK_S = 0.003;
const LIMITER_RELEASE_S = 0.25;

function noiseBuffer(ctx: Ctx): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate * NOISE_SECONDS, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function tone(ctx: Ctx, v: Voice, type: OscillatorType, from: number, to: number, start: number, dur: number, peak: number, attack = 0.005): void {
  const osc = ctx.createOscillator(), env = ctx.createGain();
  const t0 = v.t + start;
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  if (to !== from) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  env.gain.setValueAtTime(0.0001, t0);
  env.gain.linearRampToValueAtTime(peak, t0 + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env).connect(v.dest);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

function noise(ctx: Ctx, buffer: AudioBuffer, v: Voice, filter: BiquadFilterType, from: number, to: number, dur: number, peak: number, swell = 0.005): void {
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), env = ctx.createGain();
  src.buffer = buffer;
  f.type = filter;
  f.frequency.setValueAtTime(from, v.t);
  if (to !== from) f.frequency.exponentialRampToValueAtTime(to, v.t + dur);
  env.gain.setValueAtTime(0.0001, v.t);
  env.gain.linearRampToValueAtTime(peak, v.t + swell);
  env.gain.exponentialRampToValueAtTime(0.0001, v.t + dur);
  src.connect(f).connect(env).connect(v.dest);
  src.start(v.t);
  src.stop(v.t + dur + 0.02);
}

const NOTE_GAP = 0.12;
const arpeggio = (ctx: Ctx, v: Voice, freqs: number[]): void =>
  freqs.forEach((f, i) => tone(ctx, v, 'triangle', f, f, i * NOTE_GAP, 0.25, 0.4));

function recipe(ctx: Ctx, buffer: AudioBuffer, name: SoundName, v: Voice): void {
  switch (name) {
    case 'shot': noise(ctx, buffer, v, 'bandpass', 3000, 800, 0.06, 0.5); break;
    case 'cannon': tone(ctx, v, 'sine', 80, 40, 0, 0.25, 0.9); noise(ctx, buffer, v, 'lowpass', 1500, 200, 0.25, 0.5); break;
    case 'clang': tone(ctx, v, 'square', 520, 520, 0, 0.12, 0.25); tone(ctx, v, 'square', 787, 787, 0, 0.12, 0.25); break;
    case 'pop': noise(ctx, buffer, v, 'lowpass', 900, 300, 0.09, 0.5); break;
    case 'explosion': noise(ctx, buffer, v, 'lowpass', 1200, 80, 0.5, 0.9); tone(ctx, v, 'sine', 50, 50, 0, 0.5, 0.8); break;
    case 'collapse': noise(ctx, buffer, v, 'lowpass', 600, 60, 0.9, 0.9, 0.08); break;
    case 'horn': tone(ctx, v, 'sawtooth', 110, 110, 0, 1.2, 0.3, 0.4); tone(ctx, v, 'sawtooth', 165, 165, 0, 1.2, 0.3, 0.4); break;
    case 'alarm': [880, 660, 880].forEach((f, i) => tone(ctx, v, 'square', f, f, i * 0.2, 0.15, 0.25)); break;
    case 'powerDown': tone(ctx, v, 'sine', 400, 40, 0, 1, 0.7); break;
    case 'wind': noise(ctx, buffer, v, 'bandpass', 500, 900, 2, 0.4, 1); break;
    case 'built': tone(ctx, v, 'triangle', 440, 440, 0, 0.08, 0.4); tone(ctx, v, 'triangle', 660, 660, 0.08, 0.08, 0.4); break;
    case 'denied': tone(ctx, v, 'square', 150, 150, 0, 0.12, 0.3); break;
    case 'click': tone(ctx, v, 'square', 1200, 1200, 0, 0.02, 0.2, 0.001); break;
    case 'victory': arpeggio(ctx, v, [523, 659, 784]); break;
    case 'defeat': arpeggio(ctx, v, [392, 311, 233]); break;
  }
}

export function createWebAudioOut(): SoundOut {
  let ctx: Ctx | null = null;
  let buffer: AudioBuffer | null = null;
  let master: GainNode | null = null;
  let broken = false;

  const open = (): void => {
    try {
      ctx = new AudioContext();
      buffer = noiseBuffer(ctx);
      master = ctx.createGain();
      // Cannon and explosion peaks stack in a battle: limit them instead of clipping.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = LIMITER_THRESHOLD_DB;
      limiter.knee.value = LIMITER_KNEE_DB;
      limiter.ratio.value = LIMITER_RATIO;
      limiter.attack.value = LIMITER_ATTACK_S;
      limiter.release.value = LIMITER_RELEASE_S;
      master.connect(limiter).connect(ctx.destination);
      const resume = (): void => {
        void ctx?.resume();
        window.removeEventListener('pointerdown', resume);
        window.removeEventListener('keydown', resume);
      };
      window.addEventListener('pointerdown', resume);
      window.addEventListener('keydown', resume);
      void ctx.resume();
    } catch {
      broken = true;
      ctx = null;
    }
  };

  return {
    play(name, gain, pan) {
      if (broken) return;
      if (!ctx && typeof AudioContext === 'undefined') { broken = true; return; }
      if (!ctx) open();
      // Until a user gesture resumes the context, scheduled sounds would all fire together on the first click.
      if (!ctx || !buffer || !master || ctx.state !== 'running') return;
      try {
        const out = ctx.createGain(), panner = ctx.createStereoPanner();
        out.gain.value = gain;
        panner.pan.value = pan;
        out.connect(panner).connect(master);
        recipe(ctx, buffer, name, { dest: out, t: ctx.currentTime });
      } catch {
        // a failing node must never break the frame loop
      }
    },
  };
}
