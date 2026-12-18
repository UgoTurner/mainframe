import { BALANCE } from './balance';

export interface ZoneBase { baseX: number; baseY: number }

// Amplitudes sum to 0.2, which bounds the radius to baseRadius ± 20 % (32–48 m).
export const ZONE_HARMONICS: readonly { k: number; amp: number }[] = [
  { k: 1, amp: 0.07 }, { k: 2, amp: 0.06 }, { k: 3, amp: 0.04 }, { k: 5, amp: 0.03 },
];

const phaseCache = new Map<string, number[]>();

// Hashed from the base position so host and clients agree without extra snapshot data.
export function zonePhases(base: ZoneBase): number[] {
  const key = `${base.baseX},${base.baseY}`;
  const cached = phaseCache.get(key);
  if (cached) return cached;
  let h = (Math.imul(Math.round(base.baseX), 73856093) ^ Math.imul(Math.round(base.baseY), 19349663)) >>> 0;
  const phases = ZONE_HARMONICS.map(() => {
    h = (Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return (h / 0x100000000) * 2 * Math.PI;
  });
  phaseCache.set(key, phases);
  return phases;
}

export function zoneRadius(base: ZoneBase, angle: number): number {
  const phases = zonePhases(base);
  let f = 1;
  for (let i = 0; i < ZONE_HARMONICS.length; i++) f += ZONE_HARMONICS[i]!.amp * Math.sin(ZONE_HARMONICS[i]!.k * angle + phases[i]!);
  return BALANCE.baseRadius * f;
}

export function inBaseZone(base: ZoneBase, x: number, y: number): boolean {
  const dx = x - base.baseX, dy = y - base.baseY;
  if (dx === 0 && dy === 0) return true;
  return Math.hypot(dx, dy) <= zoneRadius(base, Math.atan2(dy, dx));
}

export function zonePoint(base: ZoneBase, angle: number, inset = 0): { x: number; y: number } {
  const r = zoneRadius(base, angle) - inset;
  return { x: base.baseX + Math.cos(angle) * r, y: base.baseY + Math.sin(angle) * r };
}
