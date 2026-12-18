import * as THREE from 'three';
import type { GameMap } from '../sim/types';
import { zoneRadius } from '../sim/zone';
import type { ZoneBase } from '../sim/zone';

const FOV = 35;
const PITCH = (52 * Math.PI) / 180;
const MIN_DISTANCE = 20;
const MAX_DISTANCE = 70;
const START_DISTANCE = 36;
const PAN_SPEED_PER_DISTANCE = 1;
const ZOOM_STEP = 1.1;
// Share of the remaining way a cinematic shot covers per second.
const GLIDE_RATE = 2.2;

export class RtsCamera {
  readonly camera: THREE.PerspectiveCamera;
  private targetX: number;
  private targetY: number;
  private distance = START_DISTANCE;
  private bounds: ZoneBase | null = null;
  // While set, the camera glides to this shot and ignores the player.
  private shot: { x: number; y: number; distance: number } | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  constructor(private readonly map: GameMap) {
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 500);
    this.targetX = map.size / 2;
    this.targetY = map.size / 2;
    this.apply();
  }

  get target(): { x: number; y: number } {
    return { x: this.targetX, y: this.targetY };
  }

  get cinematic(): boolean {
    return this.shot !== null;
  }

  // Takes the camera from the player and glides it onto a point, until release().
  frame(x: number, y: number, distance: number): void {
    this.shot = { x, y, distance };
    this.bounds = null;
  }

  release(): void {
    this.shot = null;
  }

  focus(x: number, y: number): void {
    if (this.shot) return;
    this.targetX = x;
    this.targetY = y;
    this.apply();
  }

  setBounds(base: ZoneBase | null): void {
    if (this.shot) return;
    this.bounds = base;
    this.apply();
  }

  panBy(dx: number, dy: number): void {
    if (this.shot) return;
    this.targetX += dx;
    this.targetY += dy;
    this.apply();
  }

  update(dtMs: number, input: { panX: number; panY: number; zoom: number }): void {
    if (this.shot) {
      const k = 1 - Math.exp((-GLIDE_RATE * dtMs) / 1000);
      this.targetX += (this.shot.x - this.targetX) * k;
      this.targetY += (this.shot.y - this.targetY) * k;
      this.distance += (this.shot.distance - this.distance) * k;
      this.apply();
      return;
    }
    const step = (dtMs / 1000) * this.distance * PAN_SPEED_PER_DISTANCE;
    this.targetX += input.panX * step;
    this.targetY += input.panY * step;
    if (input.zoom) this.distance *= Math.pow(ZOOM_STEP, input.zoom);
    this.apply();
  }

  groundPoint(ndcX: number, ndcY: number, clampToMap = true): { x: number; y: number } | null {
    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.camera);
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, new THREE.Vector3());
    if (!hit) return null;
    if (clampToMap && (hit.x < 0 || hit.z < 0 || hit.x >= this.map.size || hit.z >= this.map.size)) return null;
    return { x: hit.x, y: hit.z };
  }

  private apply(): void {
    this.distance = Math.min(MAX_DISTANCE, Math.max(MIN_DISTANCE, this.distance));
    this.targetX = Math.min(this.map.size, Math.max(0, this.targetX));
    this.targetY = Math.min(this.map.size, Math.max(0, this.targetY));
    const b = this.bounds;
    if (b) {
      const dx = this.targetX - b.baseX, dy = this.targetY - b.baseY, d = Math.hypot(dx, dy);
      const radius = d > 0 ? zoneRadius(b, Math.atan2(dy, dx)) : 0;
      if (d > radius) {
        this.targetX = b.baseX + (dx / d) * radius;
        this.targetY = b.baseY + (dy / d) * radius;
      }
    }
    this.camera.position.set(
      this.targetX,
      this.distance * Math.sin(PITCH),
      this.targetY + this.distance * Math.cos(PITCH),
    );
    this.camera.lookAt(this.targetX, 0, this.targetY);
    this.camera.updateMatrixWorld();
  }
}
