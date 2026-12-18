const TAU = 2 * Math.PI;
const IDLE_RATE = 1.6;
const REACH_MARGIN = 0.001;

export function wheelAngle(odometer: number, radius: number): number {
  return odometer / radius;
}

// One cycle is two steps; the foot is planted during the first half, so it slides back exactly as the body moves on and never skates.
export function footOffset(odometer: number, stepLength: number, legPhase: number): { along: number; lift: number } {
  const raw = odometer / (2 * stepLength) + legPhase;
  const c = raw - Math.floor(raw);
  if (c < 0.5) return { along: stepLength / 2 - 2 * stepLength * c, lift: 0 };
  return { along: -stepLength / 2 + 2 * stepLength * (c - 0.5), lift: Math.sin(TAU * (c - 0.5)) };
}

// Two-segment leg in the vertical plane, hip at (0, height), foot aimed at (along, 0). Angles from straight down, positive toward +X; knee relative to the thigh, bending forward.
export function legAngles(along: number, height: number, thigh: number, shin: number): { hip: number; knee: number } {
  const d = Math.min(Math.max(Math.hypot(along, height), Math.abs(thigh - shin) + REACH_MARGIN), thigh + shin - REACH_MARGIN);
  const toward = Math.atan2(along, height);
  const atHip = Math.acos(clamp((thigh * thigh + d * d - shin * shin) / (2 * thigh * d), -1, 1));
  const atKnee = Math.acos(clamp((thigh * thigh + shin * shin - d * d) / (2 * thigh * shin), -1, 1));
  return { hip: toward + atHip, knee: -(Math.PI - atKnee) };
}

export function recoil(sinceShot: number, recoverS: number): number {
  if (!Number.isFinite(sinceShot)) return 0;
  return Math.max(0, 1 - sinceShot / recoverS) ** 2;
}

export function gaitBlend(speed: number, fullSpeed: number): number {
  return fullSpeed > 0 ? clamp(Math.abs(speed) / fullSpeed, 0, 1) : 0;
}

export function idleBob(time: number, phase: number): number {
  return Math.sin(time * IDLE_RATE + phase);
}

export function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}
