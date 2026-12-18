import * as THREE from 'three';
import { BALANCE } from '../sim/balance';
import { hasResearch } from '../sim/state';
import type { PlayerState } from '../sim/types';
import { zonePoint } from '../sim/zone';
import type { ZoneBase } from '../sim/zone';
import type { RenderEntity } from '../client/client';
import type { DebugView } from '../net/protocol';
import { centre } from './entities';

export interface OverlayFlags { ranges: boolean; zones: boolean; targets: boolean; field: boolean }

const CIRCLE_SEGMENTS = 64;
const ZONE_SEGMENTS = 96;
const HEIGHT = 0.25;
const FIELD_RADIUS = 40;
const ARROW_HALF = 0.4;
const ARROW_HEAD = 0.18;
const RENDER_ORDER = 30;
const COLORS = { ranges: 0xffd24a, zones: 0x4ad0ff, targets: 0xff4a4a, field: 0x7dff7d };
// Digit - 1 is the index, clockwise from east on the y-down map.
const DIRS: readonly (readonly [number, number])[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]].map(([x, y]) => {
  const n = Math.hypot(x!, y!);
  return [x! / n, y! / n] as const;
});

// One LineSegments mesh, so one draw call, rewritten from a list of segments each frame.
class SegmentLayer {
  readonly mesh: THREE.LineSegments;
  private positions = new Float32Array(0);
  private count = 0;

  constructor(scene: THREE.Scene, color: number) {
    this.mesh = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true }));
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  begin(): void { this.count = 0; }

  segment(x1: number, y1: number, x2: number, y2: number): void {
    if ((this.count + 1) * 6 > this.positions.length) {
      const grown = new Float32Array(Math.max(1536, this.positions.length * 2));
      grown.set(this.positions);
      this.positions = grown;
    }
    this.positions.set([x1, HEIGHT, y1, x2, HEIGHT, y2], this.count * 6);
    this.count++;
  }

  circle(cx: number, cy: number, radius: number): void {
    for (let i = 0; i < CIRCLE_SEGMENTS; i++) {
      const a = (i / CIRCLE_SEGMENTS) * Math.PI * 2, b = ((i + 1) / CIRCLE_SEGMENTS) * Math.PI * 2;
      this.segment(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, cx + Math.cos(b) * radius, cy + Math.sin(b) * radius);
    }
  }

  zone(base: ZoneBase): void {
    let prev = zonePoint(base, 0);
    for (let i = 1; i <= ZONE_SEGMENTS; i++) {
      const next = zonePoint(base, (i / ZONE_SEGMENTS) * Math.PI * 2);
      this.segment(prev.x, prev.y, next.x, next.y);
      prev = next;
    }
  }

  end(on: boolean): void {
    this.mesh.visible = on && this.count > 0;
    if (!this.mesh.visible) return;
    const geometry = this.mesh.geometry;
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!attr || attr.array !== this.positions) geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    else attr.needsUpdate = true;
    geometry.setDrawRange(0, this.count * 2);
  }
}

export class OverlayLayer {
  private readonly ranges: SegmentLayer;
  private readonly zones: SegmentLayer;
  private readonly targets: SegmentLayer;
  private readonly field: SegmentLayer;

  constructor(scene: THREE.Scene) {
    this.ranges = new SegmentLayer(scene, COLORS.ranges);
    this.zones = new SegmentLayer(scene, COLORS.zones);
    this.targets = new SegmentLayer(scene, COLORS.targets);
    this.field = new SegmentLayer(scene, COLORS.field);
  }

  update(flags: OverlayFlags, entities: RenderEntity[], players: PlayerState[], view: DebugView | null, focus: { x: number; y: number }): void {
    this.ranges.begin();
    if (flags.ranges) {
      for (const e of entities) {
        if (e.kind !== 'turret' || e.buildProgress < 1) continue;
        const boost = hasResearch(players[e.owner], 'turretRange') ? BALANCE.research.turretRange.factor : 1;
        const c = centre(e);
        this.ranges.circle(c.x, c.y, BALANCE.kinds.turret.range * boost);
      }
    }
    this.ranges.end(flags.ranges);

    this.zones.begin();
    if (flags.zones) for (const p of players) if (p.alive) this.zones.zone(p);
    this.zones.end(flags.zones);

    this.targets.begin();
    if (flags.targets && view) {
      const byId = new Map(entities.map((e) => [e.id, e]));
      for (const [id, , x, y] of view.orders) {
        const e = byId.get(id);
        if (e) { const c = centre(e); this.targets.segment(c.x, c.y, x, y); }
      }
    }
    this.targets.end(flags.targets);

    this.field.begin();
    const f = flags.field ? view?.field : null;
    if (f) {
      for (let ly = 0; ly < f.size; ly++) {
        for (let lx = 0; lx < f.size; lx++) {
          const d = DIRS[Number(f.dirs[ly * f.size + lx]) - 1];
          if (!d) continue;
          const cx = f.x0 + lx + 0.5, cy = f.y0 + ly + 0.5;
          if (Math.hypot(cx - focus.x, cy - focus.y) > FIELD_RADIUS) continue;
          const tx = cx + d[0] * ARROW_HALF, ty = cy + d[1] * ARROW_HALF;
          this.field.segment(cx - d[0] * ARROW_HALF, cy - d[1] * ARROW_HALF, tx, ty);
          for (const side of [1, -1]) {
            // Head barbs: the shaft direction turned by 150 degrees either way.
            const c = Math.cos(Math.PI * 5 / 6), s = Math.sin(Math.PI * 5 / 6) * side;
            this.field.segment(tx, ty, tx + (d[0] * c - d[1] * s) * ARROW_HEAD * 2, ty + (d[0] * s + d[1] * c) * ARROW_HEAD * 2);
          }
        }
      }
    }
    this.field.end(flags.field);
  }
}
