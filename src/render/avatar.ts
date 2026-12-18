import * as THREE from 'three';

const STARS = 16;
const STAR_SHELL = 1.35;
const LINK_DISTANCE = 1.05;
const RING_RADII = [0.62, 0.86, 1.08];
const RING_TILTS: [number, number][] = [[1.2, 0.3], [0.5, -0.9], [-0.4, 1.4]];
const RING_SPEEDS = [0.55, -0.35, 0.22];
const BREATH_HZ = 0.35;
const WHITE = new THREE.Color(0xffffff);
const WHITEN = 0.2;

// The AI's colour, shared by its avatar and the coolant in its hoses.
export function aiColour(playerColour: THREE.ColorRepresentation, out: THREE.Color): THREE.Color {
  return out.set(playerColour).lerp(WHITE, WHITEN);
}

function glowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#ffffffff');
  g.addColorStop(0.25, '#ffffffaa');
  g.addColorStop(1, '#ffffff00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

// Points on a sphere spread by the golden angle, pushed in and out a little so the shell looks hand-placed.
function starPositions(): THREE.Vector3[] {
  return Array.from({ length: STARS }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / STARS;
    const r = Math.sqrt(1 - y * y);
    const a = i * Math.PI * (3 - Math.sqrt(5));
    const shell = STAR_SHELL * (0.85 + 0.3 * Math.abs(Math.sin(i * 12.9898)));
    return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(shell);
  });
}

function additive(color: THREE.ColorRepresentation, opacity: number, extra: Partial<THREE.MeshBasicMaterialParameters> = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, ...extra });
}

// The AI living in the mainframe: a breathing core, orbiting rings and a constellation, all in the owner's colour.
export class CelestialAvatar {
  readonly group = new THREE.Group();
  private readonly tint = new THREE.Color();
  private readonly core = additive(0xffffff, 1);
  private readonly lattice = additive(0xffffff, 0.55, { wireframe: true });
  private readonly halo: THREE.SpriteMaterial;
  private readonly ringMaterial = additive(0xffffff, 0.7);
  private readonly starMaterial: THREE.PointsMaterial;
  private readonly linkMaterial = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  private readonly heart = new THREE.Group();
  private readonly latticeMesh: THREE.Mesh;
  private readonly haloSprite: THREE.Sprite;
  private readonly rings: THREE.Mesh[];
  private readonly sky = new THREE.Group();
  private time = 0;

  constructor() {
    const texture = glowTexture();
    this.halo = new THREE.SpriteMaterial({ map: texture, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.starMaterial = new THREE.PointsMaterial({ map: texture, size: 0.34, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

    this.haloSprite = new THREE.Sprite(this.halo);
    this.haloSprite.scale.setScalar(1.6);
    this.latticeMesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.36, 1), this.lattice);
    this.heart.add(this.haloSprite, new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 2), this.core), this.latticeMesh);

    this.rings = RING_RADII.map((radius, i) => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.012, 6, 96), this.ringMaterial);
      ring.rotation.set(...RING_TILTS[i]!, 0);
      return ring;
    });

    const stars = starPositions();
    const links: THREE.Vector3[] = [];
    stars.forEach((a, i) => stars.slice(i + 1).forEach((b) => { if (a.distanceTo(b) < LINK_DISTANCE) links.push(a, b); }));
    this.sky.add(
      new THREE.Points(new THREE.BufferGeometry().setFromPoints(stars), this.starMaterial),
      new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(links), this.linkMaterial),
    );
    this.group.add(this.heart, ...this.rings, this.sky);
  }

  update(color: THREE.Color, dtMs: number): void {
    this.time += dtMs / 1000;
    const t = this.time;

    aiColour(color, this.tint);
    this.halo.color.copy(this.tint);
    this.lattice.color.copy(this.tint);
    this.ringMaterial.color.copy(this.tint);
    this.starMaterial.color.copy(this.tint);
    this.linkMaterial.color.copy(this.tint);

    const breath = 1 + 0.08 * Math.sin(t * Math.PI * 2 * BREATH_HZ);
    this.heart.scale.setScalar(breath);
    this.haloSprite.scale.setScalar(1.6 * breath);
    this.latticeMesh.rotation.set(t * 0.4, t * 0.6, 0);
    this.rings.forEach((ring, i) => { ring.rotation.z = t * RING_SPEEDS[i]!; });
    this.sky.rotation.y = -t * 0.08;
    this.starMaterial.opacity = 0.7 + 0.3 * Math.sin(t * 1.7);
  }
}
