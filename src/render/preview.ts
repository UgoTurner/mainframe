import * as THREE from 'three';
import { partMatrices, resetPose, restPose, type PartPose } from './anim/pose';
import type { AnimState } from './anim/state';
import { CelestialAvatar } from './avatar';
import type { Model } from './models/kit';

const SIZE_PX = 160;
const MAX_PIXEL_RATIO = 2;
const SPIN_RAD_S = 0.5;
const FOV = 30;
// Three-quarter view from slightly above, far enough to fit the model's height and its ring radius.
const VIEW = { yaw: 0.7, pitch: 0.35, fill: 0.95 };
// Wide enough for the avatar's star shell.
const AVATAR_EXTENT = 3.4;

export class UnitPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 100);
  private readonly turntable = new THREE.Group();
  private readonly bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  private readonly accentMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
  private readonly teamMaterial = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  private meshes: THREE.Mesh[][] = [];
  private model: Model | null = null;
  private pose: Record<string, PartPose> = {};
  private matrices: THREE.Matrix4[] = [];
  private spin = 0;
  private visible = false;
  private readonly avatar = new CelestialAvatar();
  private readonly avatarColour = new THREE.Color();
  private showingAvatar = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    this.renderer.setSize(SIZE_PX, SIZE_PX, false);
    const sun = new THREE.DirectionalLight(0xfff0d8, 2.4);
    sun.position.set(3, 5, 2);
    this.avatar.group.visible = false;
    this.scene.add(sun, new THREE.AmbientLight(0xb0a090, 1.1), this.turntable, this.avatar.group);
  }

  // Rebuilds the meshes only when the model or the colour changes, since this runs every frame.
  show(model: Model, accent: THREE.Color, team: THREE.Color): void {
    if (!this.accentMaterial.color.equals(accent)) this.accentMaterial.color.copy(accent);
    if (!this.teamMaterial.color.equals(team)) this.teamMaterial.color.copy(team);
    this.visible = true;
    if (this.showingAvatar) this.leaveAvatar();
    if (model === this.model) return;
    this.model = model;
    this.turntable.clear();
    this.meshes = model.parts.map((part) => {
      const meshes: THREE.Mesh[] = [];
      if (part.body) meshes.push(new THREE.Mesh(part.body, this.bodyMaterial));
      if (part.accent) meshes.push(new THREE.Mesh(part.accent, this.accentMaterial));
      if (part.team) meshes.push(new THREE.Mesh(part.team, this.teamMaterial));
      for (const mesh of meshes) {
        mesh.matrixAutoUpdate = false;
        this.turntable.add(mesh);
      }
      return meshes;
    });
    this.pose = restPose(model);
    this.matrices = model.parts.map(() => new THREE.Matrix4());
    this.frame(model);
  }

  // The mainframe shows the AI living in it rather than the building, which is already on screen.
  showAvatar(colour: THREE.Color): void {
    this.avatarColour.copy(colour);
    this.visible = true;
    if (this.showingAvatar) return;
    this.showingAvatar = true;
    this.turntable.visible = false;
    this.avatar.group.visible = true;
    this.aim(new THREE.Vector3(), AVATAR_EXTENT);
  }

  render(anim: AnimState, dtMs: number): void {
    if (this.visible && this.showingAvatar) {
      this.avatar.update(this.avatarColour, dtMs);
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const model = this.model;
    if (!this.visible || !model) return;
    this.spin += (SPIN_RAD_S * dtMs) / 1000;
    this.turntable.rotation.y = this.spin;
    resetPose(this.pose);
    model.pose?.(anim, this.pose);
    partMatrices(model, this.pose, this.matrices);
    model.parts.forEach((part, i) => {
      const hidden = this.pose[part.name]?.hidden ?? false;
      for (const mesh of this.meshes[i]!) {
        mesh.matrix.copy(this.matrices[i]!);
        mesh.visible = !hidden;
      }
    });
    this.renderer.render(this.scene, this.camera);
  }

  hide(): void {
    this.visible = false;
  }

  private leaveAvatar(): void {
    this.showingAvatar = false;
    this.turntable.visible = true;
    this.avatar.group.visible = false;
    if (this.model) this.frame(this.model);
  }

  private frame(model: Model): void {
    this.aim(new THREE.Vector3(0, model.height / 2, 0), Math.max(model.height, 2 * model.radius));
  }

  private aim(target: THREE.Vector3, extent: number): void {
    const distance = (VIEW.fill * extent) / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
    this.camera.position.set(
      distance * Math.cos(VIEW.pitch) * Math.cos(VIEW.yaw),
      target.y + distance * Math.sin(VIEW.pitch),
      distance * Math.cos(VIEW.pitch) * Math.sin(VIEW.yaw),
    );
    this.camera.lookAt(target);
  }
}
