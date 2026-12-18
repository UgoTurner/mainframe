export type QualityLevel = 'low' | 'medium' | 'high';
// clutter: the share of the ground clutter drawn.
export interface QualitySpec { pixelRatio: number; shadowMapSize: number; bloom: boolean; particles: number; props: boolean; clutter: number }

export const QUALITY: Record<QualityLevel, QualitySpec> = {
  low: { pixelRatio: 1, shadowMapSize: 0, bloom: false, particles: 1000, props: false, clutter: 0 },
  medium: { pixelRatio: 1.5, shadowMapSize: 2048, bloom: false, particles: 4000, props: true, clutter: 0.5 },
  high: { pixelRatio: 2, shadowMapSize: 4096, bloom: true, particles: 8000, props: true, clutter: 1 },
};

export function snapToTexel(x: number, y: number, texel: number): { x: number; y: number } {
  return { x: Math.floor(x / texel) * texel, y: Math.floor(y / texel) * texel };
}

// Where the 'auto' setting starts, before the governor steps it down.
export const AUTO_START_LEVEL: QualityLevel = 'high';
// Accents must be brighter than white for the bloom to pick them up.
const BLOOM_ACCENT_GAIN = 3;

export function accentGain(level: QualityLevel): number {
  return QUALITY[level].bloom ? BLOOM_ACCENT_GAIN : 1;
}

const LEVELS: QualityLevel[] = ['low', 'medium', 'high'];
const MAX_FRAME_MS = 250;
const WARMUP_MS = 2000;
const WINDOW_MS = 3000;
const MIN_FPS = 40;

export class QualityGovernor {
  level: QualityLevel;
  private warmup = WARMUP_MS;
  private elapsed = 0;
  private frames = 0;

  constructor(start: QualityLevel) { this.level = start; }

  frame(dtMs: number): QualityLevel | null {
    if (dtMs > MAX_FRAME_MS) return null;
    if (this.warmup > 0) { this.warmup -= dtMs; return null; }
    this.elapsed += dtMs;
    this.frames++;
    if (this.elapsed < WINDOW_MS) return null;
    const fps = this.frames / (this.elapsed / 1000);
    this.elapsed = 0;
    this.frames = 0;
    const lowerIndex = LEVELS.indexOf(this.level) - 1;
    if (fps >= MIN_FPS || lowerIndex < 0) return null;
    this.level = LEVELS[lowerIndex]!;
    this.warmup = WARMUP_MS;
    return this.level;
  }
}
