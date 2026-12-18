import * as THREE from 'three';

export class Batch {
  private current: THREE.InstancedMesh;
  private geometry: THREE.BufferGeometry;
  private capacity: number;
  private n = 0;
  private order = 0;

  constructor(private readonly parent: THREE.Object3D, geometry: THREE.BufferGeometry, private readonly material: THREE.Material, capacity: number, private readonly shadows: boolean) {
    this.geometry = geometry;
    this.capacity = capacity;
    this.current = this.create();
    parent.add(this.current);
  }

  get mesh(): THREE.InstancedMesh {
    return this.current;
  }

  push(matrix: THREE.Matrix4, color: THREE.Color): void {
    if (this.n < this.capacity) {
      this.current.setMatrixAt(this.n, matrix);
      this.current.setColorAt(this.n, color);
    }
    this.n++;
  }

  flush(): void {
    const mesh = this.current;
    mesh.count = Math.min(this.n, this.capacity);
    mesh.visible = mesh.count > 0;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    if (this.n > this.capacity) this.grow(this.n);
    this.n = 0;
  }

  dispose(): void {
    this.parent.remove(this.current);
    this.current.dispose();
  }

  // Kept across a grow, which swaps the mesh.
  setRenderOrder(order: number): this {
    this.order = order;
    this.current.renderOrder = order;
    return this;
  }

  setGeometry(geometry: THREE.BufferGeometry): void {
    this.geometry = geometry;
    this.current.geometry = geometry;
  }

  // The overflow of this frame is lost; the larger mesh holds every instance from the next one.
  private grow(needed: number): void {
    this.capacity = 2 ** Math.ceil(Math.log2(needed));
    const old = this.current;
    this.current = this.create();
    this.current.instanceMatrix.array.set(old.instanceMatrix.array);
    if (old.instanceColor) this.current.instanceColor!.array.set(old.instanceColor.array);
    this.current.count = old.count;
    this.current.visible = old.visible;
    this.parent.remove(old);
    old.dispose();
    this.parent.add(this.current);
  }

  private create(): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, this.capacity);
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = this.order;
    mesh.castShadow = this.shadows;
    mesh.receiveShadow = this.shadows;
    mesh.setColorAt(0, new THREE.Color());
    return mesh;
  }
}
