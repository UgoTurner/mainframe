import * as THREE from 'three';
import type { Sight } from '../client/visibility';

// Dark desaturated sand: the ground and the deposits stay discernible under it.
const FOG_RGB = '40, 35, 28';
const FOG_ALPHA = 0.68;
const FOG_FILL = `rgba(${FOG_RGB}, ${FOG_ALPHA})`;
// The dunes past the map are never in sight: without this the lit outskirts frame the fogged map as a dark square.
const OUTSKIRTS_SPAN = 6;
const OPAQUE_UNTIL = 0.75;
const REDRAW_MS = 200;
const HEIGHT = 0.05;
// Under the storm, above everything else.
const RENDER_ORDER = 10;

export function sightKey(sight: Sight): string {
  const points = sight.points.map((p) => `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.radius)}`);
  return `${sight.all ? 1 : 0}${sight.storm ? 1 : 0}:${points.join(';')}`;
}

export class FogLayer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;
  private readonly mesh: THREE.Mesh;
  private readonly outskirts: THREE.Mesh;
  private lastDraw = -Infinity;
  private drawnKey: string | null = null;

  constructor(scene: THREE.Scene, private readonly mapSize: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = mapSize;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    // Without a depth test, so the tops of ruins and pylons under the fog are darkened too.
    const material = new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, depthTest: false, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(mapSize, mapSize), material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.set(mapSize / 2, HEIGHT, mapSize / 2);
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.visible = false;
    const half = (mapSize * OUTSKIRTS_SPAN) / 2, inner = mapSize / 2;
    const frame = new THREE.Shape([new THREE.Vector2(-half, -half), new THREE.Vector2(half, -half), new THREE.Vector2(half, half), new THREE.Vector2(-half, half)]);
    frame.holes.push(new THREE.Path([new THREE.Vector2(-inner, -inner), new THREE.Vector2(-inner, inner), new THREE.Vector2(inner, inner), new THREE.Vector2(inner, -inner)]));
    this.outskirts = new THREE.Mesh(
      new THREE.ShapeGeometry(frame),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(`rgb(${FOG_RGB})`), opacity: FOG_ALPHA, transparent: true, depthTest: false, depthWrite: false }),
    );
    this.outskirts.rotation.x = -Math.PI / 2;
    this.outskirts.position.copy(this.mesh.position);
    this.outskirts.renderOrder = RENDER_ORDER;
    this.outskirts.visible = false;
    scene.add(this.mesh, this.outskirts);
  }

  update(sight: Sight, nowMs: number): void {
    const show = !sight.all && !sight.storm;
    this.mesh.visible = this.outskirts.visible = show;
    if (!show || nowMs - this.lastDraw < REDRAW_MS) return;
    const key = sightKey(sight);
    if (key === this.drawnKey) return;
    this.drawnKey = key;
    this.lastDraw = nowMs;
    const { ctx, mapSize } = this;
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(0, 0, mapSize, mapSize);
    ctx.fillStyle = FOG_FILL;
    ctx.fillRect(0, 0, mapSize, mapSize);
    ctx.globalCompositeOperation = 'destination-out';
    for (const p of sight.points) {
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.radius);
      g.addColorStop(0, 'rgba(0, 0, 0, 1)');
      g.addColorStop(OPAQUE_UNTIL, 'rgba(0, 0, 0, 1)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - p.radius, p.y - p.radius, p.radius * 2, p.radius * 2);
    }
    this.texture.needsUpdate = true;
  }
}
