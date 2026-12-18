import * as THREE from 'three';
import type { FxLayer } from './fx';
import { NOZZLES, SHIP_LIFT } from './models/race';

// Flame lengths in nozzle radii, and how far the plume's glow reaches on the ground.
const OUTER = { length: 11, width: 1.15, color: 0xff6a1c };
const CORE = { length: 6.5, width: 0.6, color: 0xfff1c4 };
const WASH = { radius: 16, reach: 30, color: 0xff8a3a, opacity: 0.55 };
const FLICKER = { rate: 31, depth: 0.14 };

// A cone hanging from y = 0, its light fading to nothing at the tip.
function flameGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 0.12, 1, 14, 6, true).translate(0, -0.5, 0);
  const pos = g.getAttribute('position'), colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) colors.fill(Math.pow(1 + pos.getY(i), 1.6), i * 3, i * 3 + 3);
  return g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

function washGeometry(): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  const pos = g.getAttribute('position'), colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) colors.fill(Math.pow(Math.max(0, 1 - Math.hypot(pos.getX(i), pos.getZ(i))), 2), i * 3, i * 3 + 3);
  return g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

const additive = (): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({
  vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
});

// The Mothership's burners: a flame and its white core under each nozzle, and their glow on the ground while it is still low.
export class ShipExhaust {
  private readonly group = new THREE.Group();
  private readonly flames: { outer: THREE.Mesh; core: THREE.Mesh; radius: number; phase: number }[] = [];
  private readonly outer = additive();
  private readonly core = additive();
  private readonly wash: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const geometry = flameGeometry();
    NOZZLES.forEach((n, i) => {
      const outer = new THREE.Mesh(geometry, this.outer), core = new THREE.Mesh(geometry, this.core);
      for (const m of [outer, core]) {
        m.position.set(n.x, n.y - SHIP_LIFT, n.z);
        m.frustumCulled = false;
        m.renderOrder = 31;
        this.group.add(m);
      }
      this.flames.push({ outer, core, radius: n.radius, phase: i * 1.7 });
    });
    this.wash = new THREE.Mesh(washGeometry(), additive());
    this.wash.renderOrder = 29;
    this.wash.visible = false;
    this.group.visible = false;
    scene.add(this.group, this.wash);
  }

  hide(): void {
    this.group.visible = false;
    this.wash.visible = false;
  }

  // (x, y): the pad's centre. lift: metres above the pad. thrust: 0 to 1. gain: above 1 when a bloom is there to catch it.
  update(x: number, y: number, lift: number, thrust: number, timeS: number, gain: number): void {
    if (thrust <= 0) { this.hide(); return; }
    this.group.visible = true;
    this.group.position.set(x, lift, y);
    this.outer.color.set(OUTER.color).multiplyScalar(thrust * Math.max(1, gain * 0.6));
    this.core.color.set(CORE.color).multiplyScalar(thrust * Math.max(1, gain * 0.8));
    for (const f of this.flames) {
      const flicker = 1 + FLICKER.depth * (Math.sin(timeS * FLICKER.rate + f.phase) * 0.6 + Math.sin(timeS * FLICKER.rate * 2.3 + f.phase * 2) * 0.4);
      const power = (0.25 + 0.75 * thrust) * flicker;
      f.outer.scale.set(f.radius * OUTER.width, f.radius * OUTER.length * power, f.radius * OUTER.width);
      f.core.scale.set(f.radius * CORE.width, f.radius * CORE.length * power, f.radius * CORE.width);
    }
    const near = Math.max(0, 1 - lift / WASH.reach);
    this.wash.visible = near > 0;
    this.wash.position.set(x, 0.12, y);
    this.wash.scale.setScalar(WASH.radius * (0.6 + 0.4 * near));
    (this.wash.material as THREE.MeshBasicMaterial).color.set(WASH.color).multiplyScalar(WASH.opacity * thrust * near * near * (0.9 + 0.1 * Math.sin(timeS * FLICKER.rate)));
  }
}

// Exhaust bursts per second under each nozzle, and on the pad while the ship is below `blastBelow` metres.
const TRAIL = { perSecond: 30, blastBelow: 28, maxBursts: 3, groundHeight: 0.5 };

// The fire and smoke the burners leave behind, fed to the particle layer as the ship climbs.
export class ExhaustTrail {
  private due = 0;

  update(fx: FxLayer, flight: { x: number; y: number; lift: number; thrust: number } | null, dtMs: number): void {
    if (!flight || flight.thrust <= 0) return;
    this.due = Math.min(TRAIL.maxBursts, this.due + (dtMs / 1000) * TRAIL.perSecond * flight.thrust);
    for (; this.due >= 1; this.due--) {
      for (const n of NOZZLES) fx.burst('thrust', flight.x + n.x, flight.y + n.z, flight.lift + n.y - SHIP_LIFT);
      if (flight.lift < TRAIL.blastBelow) fx.burst('blast', flight.x, flight.y, TRAIL.groundHeight);
    }
  }
}
