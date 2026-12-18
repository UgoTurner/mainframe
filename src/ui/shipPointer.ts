import * as THREE from 'three';

// Distance kept from the screen's edges, in pixels, so the arrow clears the frame.
const MARGIN_PX = 64;
const HEIGHT = 6;
// The minimap's corner, bottom right, with room for the label: the arrow slides left out of it.
const MINIMAP_CORNER_PX = 230;

// Where on screen the arrow to a target off screen sits: the edge point on the line from the centre toward it.
// ndc: the target's normalised device coordinates; behind: it is behind the camera, so the direction flips.
export function edgePoint(ndcX: number, ndcY: number, behind: boolean, width: number, height: number): { x: number; y: number; angle: number } | null {
  if (!behind && Math.abs(ndcX) <= 1 && Math.abs(ndcY) <= 1) return null;
  const dx = behind ? -ndcX : ndcX, dy = behind ? ndcY : -ndcY;
  const hw = width / 2 - MARGIN_PX, hh = height / 2 - MARGIN_PX;
  const sx = dx * (width / 2), sy = dy * (height / 2);
  const k = Math.min(hw / Math.max(Math.abs(sx), 1e-6), hh / Math.max(Math.abs(sy), 1e-6));
  const x = width / 2 + sx * k, y = height / 2 + sy * k;
  const inCorner = x > width - MINIMAP_CORNER_PX && y > height - MINIMAP_CORNER_PX;
  return { x: inCorner ? width - MINIMAP_CORNER_PX : x, y, angle: Math.atan2(sy, sx) };
}

// A gold arrow on the screen's edge that points at the Mothership while it is off screen; a click centres on it.
export class ShipPointer {
  private readonly el: HTMLButtonElement;
  private readonly v = new THREE.Vector3();

  constructor(root: HTMLElement, private readonly at: { x: number; y: number }, onClick: () => void) {
    this.el = document.createElement('button');
    this.el.className = 'hud-ship-pointer';
    this.el.dataset.testid = 'ship-pointer';
    this.el.title = 'The Mothership';
    this.el.innerHTML = '<span class="hud-ship-arrow"></span><span class="hud-ship-label">MOTHERSHIP</span>';
    this.el.hidden = true;
    this.el.addEventListener('click', onClick);
    root.append(this.el);
  }

  update(camera: THREE.Camera, width: number, height: number): void {
    this.v.set(this.at.x, HEIGHT, this.at.y).applyMatrix4(camera.matrixWorldInverse);
    const behind = this.v.z > 0;
    this.v.applyMatrix4((camera as THREE.PerspectiveCamera).projectionMatrix);
    const p = edgePoint(this.v.x, this.v.y, behind, width, height);
    this.el.hidden = p === null;
    if (!p) return;
    this.el.style.left = `${p.x}px`;
    this.el.style.top = `${p.y}px`;
    this.el.style.setProperty('--angle', `${p.angle}rad`);
  }
}
