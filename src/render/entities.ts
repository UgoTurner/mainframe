import * as THREE from 'three';
import { BALANCE } from '../sim/balance';
import { HUMANS, NEUTRAL } from '../sim/types';
import { cellIndex } from '../sim/map';
import { chainCells, hullRect } from '../sim/pipeline';
import { footprintCells } from '../sim/state';
import type { BuildingKind, EntityId, GameMap, Kind, PlayerId, PlayerState } from '../sim/types';
import type { RenderEntity } from '../client/client';
import { NEUTRAL_COLOR, PLAYER_COLORS } from '../client/palette';
import { partMatrices, resetPose, restPose, type PartPose } from './anim/pose';
import { AnimStates, REST, type AnimState } from './anim/state';
import { Batch } from './batch';
import { bankGeometry, bankMaterial, scarGeometry, scarMaterial } from './footing';
import { Headings } from './heading';
import { buildModel } from './models';
import { aiColour } from './avatar';
import { buildCable, depositGlints as buildDepositGlints, depositVariants } from './models/base';
import type { Model } from './models/kit';
import { CRYSTAL_SPIN, PIPE_ARMS, SHIP_LIFT, shipLift, shipThrust } from './models/race';
import { ShipExhaust } from './exhaust';
import { RUBBER, STONE_DARK, WAR_PAINT } from './models/palette';

const CAPACITY = 256;
const ARROW_RADIUS = 20;
const BAR_HEIGHT = 0.15;
const RUIN_BODY = 0x6a6a6a;
export const EMBER = 0xff7a30;
const DEPOSIT_SIZE = 1.5;
const DEPOSIT_SCALE_MIN = 0.75;
const DEPOSIT_SCALE_MAX = 2.1;
const GLINT_DIM = 0x9a7a52;
const GLINT_BRIGHT = 0xfff2d0;
const GLINT_SPEED = 1.4;
// Higher: shorter, rarer flashes.
const GLINT_SHARPNESS = 8;
// Above 1, so a flash crosses the bloom threshold at high quality.
const GLINT_GAIN = 1.8;
const HEAP_PULSE = 0.06;
const HEAP_PULSE_SPEED = 0.9;
const CABLE_CAPACITY = 16;
// Three hoses per plug: [sideways offset, sag and thickness].
const CABLE_STRANDS: readonly (readonly [number, number])[] = [[0, 1], [-0.3, 0.7], [0.3, 0.82]];
// Glass sections along the hose, through which the coolant shows.
const CABLE_WINDOWS = 4;
const CABLE_FLOW_SPEED = 2.2;
const CABLE_FLUID_GAIN = 1.3;
const TEAM_PAINT_SHADE = 0.85;
const RUIN_PAINT = 0x3a3530;
// The Mothership's own light: a pale gold no player wears.
export const MOTHERSHIP_GLOW = 0xffd98a;
const BEACON = { height: 70, base: 0.7, top: 0.12, from: 21, opacity: 0.3 };
// Until a line reaches it the Mothership sleeps: its lights a faint gold. Once lit they burn past the usual gain.
const SHIP_ASLEEP = 0.35;
const SHIP_AWAKE = 1.4;
// The hover field under a woken ship: an additive cone from its keel to the ground.
const HOVER = { top: 1.2, bottom: 3.4, keel: 0.2, opacity: 0.35 };
const GLASS_OPACITY = 0.38;
// Pulses of light run along a line toward the Mothership: metres between two pulses, and metres per second.
const FLOW = { spacing: 2.4, speed: 3, dim: 0.35, gain: 1.6 };
const isGlass = (part: string): boolean => part === 'glass' || part.startsWith('arm');
// The hull's docking arms: a stone causeway low enough to walk on, a lit stud on each cell.
const ARM = { height: 0.12, stud: 0.34, glow: 0.7 };
const KINDS = Object.keys(BALANCE.kinds) as Kind[];
const EMPTY = new THREE.BufferGeometry();

const fp = (k: Kind): number => BALANCE.kinds[k].footprint;

const isRuin = (e: { owner: PlayerId; kind: Kind }, players: PlayerState[]): boolean => {
  const p = players[e.owner];
  return e.owner === NEUTRAL || !p || (!p.alive && (e.kind === 'mainframe' || e.kind === 'socket'));
};

export function centre(e: { kind: Kind; x: number; y: number }): { x: number; y: number } {
  const n = fp(e.kind);
  return n > 0 ? { x: e.x + n / 2, y: e.y + n / 2 } : { x: e.x, y: e.y };
}

export function depositScale(amount: number): number {
  return Math.min(DEPOSIT_SCALE_MAX, Math.max(DEPOSIT_SCALE_MIN, DEPOSIT_SIZE * Math.sqrt(amount / BALANCE.depositAmount)));
}

const DEPOSIT_TURN = 2.4;
const DEPOSIT_TIERS = [1, 2, 3] as const;

// How many tiers of the heap still show: all of it until a third is gone, then mid, then only the base.
export function depositTiers(amount: number, peak: number): 1 | 2 | 3 {
  if (peak <= 0 || 3 * amount >= 2 * peak) return 3;
  return 3 * amount >= peak ? 2 : 1;
}

// The sim fills deposits with one of two amounts, so a deposit first seen part harvested still gets its starting size.
export function depositPeak(seen: number, amount: number): number {
  const start = amount > BALANCE.depositAmount ? BALANCE.centre.depositAmount : BALANCE.depositAmount;
  return Math.max(seen, start, amount);
}

// Three blinks that shrink onto the target, the classic RTS "order received" cue.
const FLASH_MS = 900;
const FLASH_BLINK_MS = 150;
const FLASH_GROW = 0.4;
const FLASH_HOSTILE = 0xff5040;
const FLASH_DEPOSIT = 0xffc23a;
const FLASH_FRIENDLY = 0x60ff60;

// The ring's scale at this age, or null while it blinks off and once it is over.
export function targetFlash(ageMs: number): number | null {
  if (ageMs < 0 || ageMs >= FLASH_MS || Math.floor(ageMs / FLASH_BLINK_MS) % 2 === 1) return null;
  return 1 + FLASH_GROW * (1 - ageMs / FLASH_MS);
}

export function depositVariant(id: EntityId): number {
  return id % 3;
}

interface PartBatches { body: Batch | null; accent: Batch | null; team: Batch | null }
interface KindBatches { parts: PartBatches[]; unfinished: Batch; pose: Record<string, PartPose>; matrices: THREE.Matrix4[] }

export function hasTurret(model: Model): boolean {
  return model.parts.some((p) => p.name === 'turret');
}

export class EntityLayer {
  private readonly models = new Map<Kind, Model>();
  private readonly batches = new Map<Kind, KindBatches>();
  private readonly headings = new Headings();
  private readonly anims = new AnimStates();
  private readonly placed = new Map<EntityId, { kind: Kind; x: number; y: number }>();
  private readonly scene: THREE.Scene;
  private readonly bodyMaterial: THREE.Material;
  private readonly accentMaterial: THREE.Material;
  private readonly teamMaterial = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  private readonly translucent: THREE.Material;
  private readonly depositMaterial: THREE.Material;
  private readonly rings: Batch;
  private readonly depositModels = depositVariants();
  private clockMs = 0;
  private flash: { id: EntityId; atMs: number } | null = null;
  private readonly depositBatches: KindBatches[];
  // [variant][tier - 1]
  private readonly glints: Batch[][];
  // The most each deposit has held: its size never shrinks, its tiers empty instead. Kept while out of sight, a few dozen at most.
  private readonly peaks = new Map<EntityId, number>();
  private depositOverride = false;
  private readonly glintTime = { value: 0 };
  private readonly cables: Batch;
  private readonly barBack: Batch;
  private readonly barFront: Batch;
  private readonly ghost: THREE.Mesh;
  private readonly ghostMaterial: THREE.MeshBasicMaterial;
  private ghostKind: Kind | null = null;
  private readonly pipeGhosts: Batch;
  // One bank and one scar per footprint size.
  private readonly footings = new Map<number, { bank: Batch | null; scar: Batch }>();
  private readonly bankMaterial = bankMaterial();
  private readonly scarMaterial = scarMaterial();
  private readonly glassMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: GLASS_OPACITY, roughness: 0.15, metalness: 0.1, depthWrite: false });
  private readonly flowMaterial: THREE.Material;
  private readonly flowCentre = new THREE.Vector2();
  private readonly beacon: THREE.Mesh;
  private readonly arrows: THREE.Mesh[] = [];
  private accentGain = 1;
  private uploader: PlayerId | null = null;
  private wokeAtMs = 0;
  private readonly hover: THREE.Mesh;
  private readonly exhaust: ShipExhaust;
  private shipAt: { x: number; y: number } | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly partMatrix = new THREE.Matrix4();
  private readonly bodyColor = new THREE.Color();
  private readonly ownerColor = new THREE.Color();
  private readonly teamColor = new THREE.Color();
  private players: PlayerState[] = [];

  private map: GameMap | null = null;
  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.bodyMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.accentMaterial = new THREE.MeshBasicMaterial({ toneMapped: false });
    this.translucent = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false });
    // Glossier, so the pale plates of a deposit catch the light.
    this.depositMaterial = this.heapMaterial();
    this.flowMaterial = this.makeFlowMaterial();
    for (const kind of KINDS) {
      const model = buildModel(kind);
      this.models.set(kind, model);
      this.batches.set(kind, this.makeBatches(kind, model));
    }

    this.cables = new Batch(scene, buildCable(), this.cableMaterial(), CABLE_CAPACITY, false);

    const ring = new THREE.RingGeometry(0.85, 1, 32);
    ring.rotateX(-Math.PI / 2);
    this.rings = new Batch(scene, ring, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, toneMapped: false }), CAPACITY, false);
    const glintMaterial = this.glintMaterial();
    this.glints = this.depositModels.map((_, v) => DEPOSIT_TIERS.map((t) => new Batch(scene, buildDepositGlints(v, t), glintMaterial, CAPACITY, false)));
    this.depositBatches = this.depositModels.map((m) => this.makeBatches('deposit', m));
    const bar = new THREE.BoxGeometry(1, BAR_HEIGHT, 0.04);
    this.barBack = new Batch(scene, bar, new THREE.MeshBasicMaterial({ toneMapped: false }), CAPACITY, false);
    this.barFront = new Batch(scene, bar, new THREE.MeshBasicMaterial({ toneMapped: false }), CAPACITY, false);

    this.ghostMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false });
    this.ghost = new THREE.Mesh(EMPTY, this.ghostMaterial);
    this.ghost.visible = false;
    scene.add(this.ghost);
    this.pipeGhosts = new Batch(scene, this.models.get('pipeline')!.body, this.ghostMaterial.clone(), 64, false);
    (this.pipeGhosts.mesh.material as THREE.MeshBasicMaterial).color.set(0xffffff);

    // A shaft of light over the Mothership, so it can be found from anywhere its sky is on screen.
    const shaft = new THREE.CylinderGeometry(BEACON.top, BEACON.base, BEACON.height, 12, 1, true).translate(0, BEACON.from + BEACON.height / 2, 0);
    this.beacon = new THREE.Mesh(shaft, new THREE.MeshBasicMaterial({
      color: MOTHERSHIP_GLOW, transparent: true, opacity: BEACON.opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false,
    }));
    this.beacon.visible = false;
    this.beacon.frustumCulled = false;
    // After the mists, which would otherwise wash over the shaft.
    this.beacon.renderOrder = 30;
    scene.add(this.beacon);

    this.hover = new THREE.Mesh(new THREE.CylinderGeometry(HOVER.top, HOVER.bottom, 1, 16, 1, true).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    }));
    this.hover.visible = false;
    scene.add(this.hover);
    this.exhaust = new ShipExhaust(scene);

    const arrowShape = new THREE.Shape()
      .moveTo(-2, -0.4).lineTo(0.5, -0.4).lineTo(0.5, -1.1).lineTo(2, 0)
      .lineTo(0.5, 1.1).lineTo(0.5, 0.4).lineTo(-2, 0.4).closePath();
    const arrowGeometry = new THREE.ShapeGeometry(arrowShape);
    arrowGeometry.rotateX(Math.PI / 2);
    const arrowMaterial = new THREE.MeshBasicMaterial({ color: 0xff5020, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
    for (let i = 0; i < 2; i++) {
      const arrow = new THREE.Mesh(arrowGeometry, arrowMaterial);
      arrow.visible = false;
      this.arrows.push(arrow);
      scene.add(arrow);
    }
  }

  // Needed to tell linked pipeline segments from orphans; without it every segment shows lit.
  setMap(map: GameMap): void {
    this.map = map;
    this.flowCentre.set(map.size / 2, map.size / 2);
    const cells: number[] = [];
    map.arms.forEach((a, i) => { if (a) cells.push(i); });
    if (cells.length === 0) return;
    const slab = new THREE.InstancedMesh(new THREE.BoxGeometry(1, ARM.height, 1).translate(0, ARM.height / 2, 0), new THREE.MeshStandardMaterial({ color: STONE_DARK, roughness: 0.9 }), cells.length);
    const stud = new THREE.InstancedMesh(new THREE.BoxGeometry(ARM.stud, 0.06, ARM.stud).translate(0, ARM.height + 0.03, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(MOTHERSHIP_GLOW).multiplyScalar(ARM.glow), toneMapped: false }), cells.length);
    cells.forEach((i, n) => {
      this.m.makeTranslation((i % map.size) + 0.5, 0, Math.floor(i / map.size) + 0.5);
      slab.setMatrixAt(n, this.m);
      stud.setMatrixAt(n, this.m);
    });
    slab.receiveShadow = true;
    // One mesh spans the whole map: its bounding sphere at the origin would cull it.
    slab.frustumCulled = stud.frustumCulled = false;
    this.scene.add(slab, stud);
  }

  // The arms of each segment that join nothing: a neighbour is an own segment, the own relay or the hull.
  private looseArms(entities: RenderEntity[], players: PlayerState[]): Map<EntityId, Set<string>> {
    const map = this.map, out = new Map<EntityId, Set<string>>();
    if (!map) return out;
    const pipes = entities.filter((e) => e.kind === 'pipeline');
    if (pipes.length === 0) return out;
    const joins = new Set<string>();
    for (const e of pipes) joins.add(`${e.owner},${Math.floor(e.x)},${Math.floor(e.y)}`);
    for (const p of players) {
      const relay = entities.find((e) => e.id === p.socketId);
      if (relay) for (const c of footprintCells('socket', relay.x, relay.y)) joins.add(`${p.id},${c.cx},${c.cy}`);
    }
    const h = hullRect(map);
    const inHull = (x: number, y: number): boolean => (x >= h.x0 && x < h.x0 + h.size && y >= h.y0 && y < h.y0 + h.size) || map.arms[cellIndex(map, x, y)] === 1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
    for (const e of pipes) {
      const x = Math.floor(e.x), y = Math.floor(e.y), loose = new Set<string>();
      PIPE_ARMS.forEach((arm, i) => {
        const nx = x + dirs[i]![0], ny = y + dirs[i]![1];
        if (!joins.has(`${e.owner},${nx},${ny}`) && !inHull(nx, ny)) loose.add(arm);
      });
      out.set(e.id, loose);
    }
    return out;
  }

  // Same linkage as the sim: a segment cut off from its relay goes dark.
  private orphans(entities: RenderEntity[], players: PlayerState[]): Set<EntityId> {
    const map = this.map, out = new Set<EntityId>();
    if (!map || !entities.some((e) => e.kind === 'pipeline')) return out;
    const relays = new Map(entities.filter((e) => e.kind === 'socket').map((e) => [e.id, e]));
    const linked = new Map<PlayerId, Set<number>>();
    for (const p of players) {
      const relay = relays.get(p.socketId);
      if (relay) linked.set(p.id, chainCells(map, entities, p.id, relay, true));
    }
    for (const e of entities) {
      if (e.kind === 'pipeline' && !linked.get(e.owner)?.has(cellIndex(map, Math.floor(e.x), Math.floor(e.y)))) out.add(e.id);
    }
    return out;
  }

  sync(entities: RenderEntity[], dtMs: number, selected: Set<EntityId>, localPlayer: PlayerId, players: PlayerState[]): void {
    this.players = players;
    const orphans = this.orphans(entities, players);
    const loose = this.looseArms(entities, players);
    this.beacon.visible = false;
    this.hover.visible = false;
    this.exhaust.hide();
    this.shipAt = null;
    this.clockMs += dtMs;
    this.glintTime.value += dtMs / 1000;
    const centred = entities.map((e) => ({
      id: e.id, kind: e.kind, orderType: e.orderType, holdsAim: e.kind === 'turret',
      producing: fp(e.kind) > 0 ? e.queueLength > 0 : undefined, ...centre(e),
    }));
    this.headings.update(centred, dtMs);
    this.anims.update(centred, (id) => this.headings.get(id), dtMs);
    this.placed.clear();
    for (const c of centred) this.placed.set(c.id, c);
    const plugs = new Map<EntityId, RenderEntity>();
    for (const e of entities) {
      if (e.kind === 'mainframe' || e.kind === 'socket') plugs.set(e.id, e);
      const heap = e.kind === 'deposit' && !this.depositOverride;
      const variant = depositVariant(e.id);
      const model = heap ? this.depositModels[variant]! : this.models.get(e.kind)!;
      const batches = heap ? this.depositBatches[variant]! : this.batches.get(e.kind)!;
      const peak = e.kind === 'deposit' ? depositPeak(this.peaks.get(e.id) ?? 0, e.amount) : 0;
      if (e.kind === 'deposit') this.peaks.set(e.id, peak);
      const tiers = heap ? depositTiers(e.amount, peak) : 3;
      const building = fp(e.kind) > 0;
      const { x, y } = centre(e);
      const done = e.buildProgress >= 1;
      const growth = building ? Math.max(0.05, e.buildProgress) : 1;
      const ruin = (isRuin(e, players) && e.kind !== 'mothership') || orphans.has(e.id);
      if (e.kind === 'mothership') {
        this.beacon.position.set(x, 0, y);
        this.beacon.visible = true;
        const awake = this.uploader !== null;
        (this.beacon.material as THREE.MeshBasicMaterial).color.set(awake ? this.shipLight(players) : this.c.set(MOTHERSHIP_GLOW));
        const lift = this.shipLift(), thrust = shipThrust(this.shipAwake());
        this.shipAt = { x, y };
        // The beacon marks a ship to reach: it goes out as the ship leaves.
        if (thrust >= 1) this.beacon.visible = false;
        this.exhaust.update(x, y, lift, thrust, this.clockMs / 1000, this.accentGain);
        // The burners take over from the hover field.
        if (lift > 0 && thrust < 1) {
          this.hover.visible = true;
          this.hover.position.set(x, 0, y);
          this.hover.scale.set(1, lift + HOVER.keel, 1);
          const m = this.hover.material as THREE.MeshBasicMaterial;
          m.color.copy(this.shipLight(players));
          m.opacity = HOVER.opacity * Math.min(1, lift / SHIP_LIFT) * (1 - thrust);
        }
      }
      this.p.set(x, 0, y);
      this.q.setFromAxisAngle(this.up, heap ? e.id * DEPOSIT_TURN : -this.headings.get(e.id));
      if (e.kind === 'deposit') this.s.setScalar(depositScale(peak));
      else this.s.set(1, growth, 1);
      this.m.compose(this.p, this.q, this.s);
      // Deposits are neutral, hence "ruins", but the ruin tint would blacken them.
      this.c.set(building && ruin && e.kind !== 'deposit' ? RUIN_BODY : 0xffffff);
      if (done) {
        this.bodyColor.copy(this.c);
        this.ownerColor.copy(this.accentColor(e, ruin, players));
        this.teamColor.copy(this.paintColor(e, ruin, players));
        this.pushParts(model, batches, ruin && building ? REST : this.anims.get(e.id), tiers, loose.get(e.id));
      } else {
        batches.unfinished.push(this.m, this.c);
      }

      if (heap && done) this.glints[variant]![tiers - 1]!.push(this.m, this.c.set(0xffffff));
      if (building && e.kind !== 'deposit') this.pushFooting(e.kind, x, y);

      const isSelected = selected.has(e.id);
      if (isSelected) {
        this.p.set(x, 0.03, y);
        const radius = e.kind === 'deposit' ? model.radius * depositScale(peak) : model.radius;
        this.s.set(radius, 1, radius);
        this.m.compose(this.p, this.q.identity(), this.s);
        this.c.set(e.kind === 'deposit' ? FLASH_DEPOSIT : e.owner === localPlayer ? 0x60ff60 : 0xff6060);
        this.rings.push(this.m, this.c);
      }
      const flash = this.flash?.id === e.id ? targetFlash(this.clockMs - this.flash.atMs) : null;
      if (flash !== null) {
        this.p.set(x, 0.04, y);
        const radius = (e.kind === 'deposit' ? model.radius * depositScale(peak) : model.radius) * flash;
        this.s.set(radius, 1, radius);
        this.m.compose(this.p, this.q.identity(), this.s);
        this.c.set(e.kind === 'deposit' ? FLASH_DEPOSIT : e.owner === localPlayer ? FLASH_FRIENDLY : FLASH_HOSTILE);
        this.rings.push(this.m, this.c);
      }
      if (e.maxHp > 0 && (isSelected || e.hp < e.maxHp)) this.pushBar(e, x, y, model.height * growth + 0.5, model.radius);
    }
    this.pushCables(plugs, players);
    for (const b of [...this.batches.values(), ...this.depositBatches]) {
      for (const p of b.parts) {
        p.body?.flush();
        p.accent?.flush();
        p.team?.flush();
      }
      b.unfinished.flush();
    }
    for (const f of this.footings.values()) { f.bank?.flush(); f.scar.flush(); }
    this.rings.flush();
    for (const g of this.glints.flat()) g.flush();
    this.cables.flush();
    this.barBack.flush();
    this.barFront.flush();
  }

  // A model with a turret turns only its turret toward the target; any other turns as a whole.
  shot(fromId: EntityId, toward: { x: number; y: number }): void {
    const from = this.placed.get(fromId);
    if (!from) return;
    if (!hasTurret(this.models.get(from.kind)!)) this.headings.aim(fromId, toward.x, toward.y);
    this.anims.shot(fromId, Math.atan2(toward.y - from.y, toward.x - from.x));
  }

  modelOf(kind: Kind): Model {
    return this.models.get(kind)!;
  }

  // Deposits draw one of several heaps, picked by id.
  modelFor(e: { id: EntityId; kind: Kind }): Model {
    return e.kind === 'deposit' && !this.depositOverride ? this.depositModels[depositVariant(e.id)]! : this.modelOf(e.kind);
  }

  depositStart(id: EntityId): number {
    return this.peaks.get(id) ?? 0;
  }

  flashTarget(id: EntityId): void {
    this.flash = { id, atMs: this.clockMs };
  }

  animOf(id: EntityId): AnimState {
    return this.anims.get(id);
  }

  // The player whose line reached the Mothership: it wakes in their colour.
  setUploader(player: PlayerId | null): void {
    if (player !== null && this.uploader === null) this.wokeAtMs = this.clockMs;
    this.uploader = player;
  }

  private shipAwake(): number | null {
    return this.uploader === null ? null : (this.clockMs - this.wokeAtMs) / 1000;
  }

  private shipLift(): number {
    return shipLift(this.shipAwake(), this.clockMs / 1000);
  }

  // The Mothership as last drawn: its pad, how high it flies and how hard its engines burn. Null when it is not on screen.
  shipFlight(): { x: number; y: number; lift: number; thrust: number } | null {
    return this.shipAt && { ...this.shipAt, lift: this.shipLift(), thrust: shipThrust(this.shipAwake()) };
  }

  private shipLight(players: PlayerState[]): THREE.Color {
    const colour = this.uploader === null ? undefined : PLAYER_COLORS[players[this.uploader]?.color ?? -1];
    return colour === undefined
      ? this.c.set(MOTHERSHIP_GLOW).multiplyScalar(SHIP_ASLEEP * this.accentGain)
      : this.c.set(colour).multiplyScalar(SHIP_AWAKE * this.accentGain);
  }

  setAccentGain(gain: number): void {
    this.accentGain = gain;
  }

  setModel(kind: Kind, model: Model): void {
    const old = this.models.get(kind);
    const batches = this.batches.get(kind)!;
    for (const p of batches.parts) {
      p.body?.dispose();
      p.accent?.dispose();
      p.team?.dispose();
    }
    batches.unfinished.dispose();
    this.models.set(kind, model);
    this.batches.set(kind, this.makeBatches(kind, model));
    if (kind === 'deposit') this.depositOverride = true;
    if (this.ghostKind === kind) this.ghost.geometry = model.body;
    if (kind === 'pipeline') this.pipeGhosts.setGeometry(model.body);
    if (old) disposeModel(old);
  }

  heightOf(kind: Kind): number {
    return this.models.get(kind)!.height;
  }

  setGhost(kind: BuildingKind | null, x: number, y: number, valid: boolean): void {
    this.ghostKind = kind;
    if (!kind) {
      this.ghost.visible = false;
      return;
    }
    const n = fp(kind);
    this.ghost.geometry = this.models.get(kind)!.body;
    this.ghost.visible = true;
    this.ghost.position.set(x + n / 2, 0, y + n / 2);
    this.ghostMaterial.color.set(valid ? 0x40ff40 : 0xff4040);
  }

  // The row a pipeline drag would lay: green where a segment will go, red where it cannot.
  setPipeGhosts(cells: readonly { x: number; y: number; ok: boolean }[]): void {
    for (const c of cells) {
      this.m.makeTranslation(c.x + 0.5, 0, c.y + 0.5);
      this.pipeGhosts.push(this.m, this.c.set(c.ok ? 0x40ff40 : 0xff4040));
    }
    this.pipeGhosts.flush();
  }

  setWaveArrows(base: { x: number; y: number } | null, dirs: number[]): void {
    this.arrows.forEach((arrow, i) => {
      const dir = dirs[i];
      arrow.visible = base !== null && dir !== undefined;
      if (!base || dir === undefined) return;
      arrow.position.set(base.x + Math.cos(dir) * ARROW_RADIUS, 0.05, base.y + Math.sin(dir) * ARROW_RADIUS);
      // Points from the spawn side toward the base: local +x mapped onto the inward direction.
      arrow.rotation.y = -(dir + Math.PI);
    });
  }

  private makeBatches(kind: Kind, model: Model): KindBatches {
    const body = kind === 'deposit' ? this.depositMaterial : this.bodyMaterial;
    const pipe = kind === 'pipeline', glassy = (name: string): boolean => (pipe || kind === 'mothership') && isGlass(name);
    return {
      parts: model.parts.map((p) => ({
        body: p.body ? new Batch(this.scene, p.body, glassy(p.name) ? this.glassMaterial : body, CAPACITY, !glassy(p.name)) : null,
        accent: p.accent ? new Batch(this.scene, p.accent, pipe ? this.flowMaterial : this.accentMaterial, CAPACITY, false) : null,
        team: p.team ? new Batch(this.scene, p.team, this.teamMaterial, CAPACITY, true) : null,
      })),
      unfinished: new Batch(this.scene, model.body, this.translucent, CAPACITY, false),
      pose: restPose(model),
      matrices: model.parts.map(() => new THREE.Matrix4()),
    };
  }

  // this.m holds the entity's matrix; each part is drawn at it times the part's pose.
  // A ruin is posed at rest: it does not move.
  private pushParts(model: Model, batches: KindBatches, anim: AnimState, tiers: number, skip?: ReadonlySet<string>): void {
    const animated = model.parts.length > 1 || model.pose;
    if (animated) {
      resetPose(batches.pose);
      model.pose?.(anim, batches.pose);
      // The Mothership sits on its pad asleep; woken, it lifts off and its crystal turns.
      if (batches.pose.ship) {
        batches.pose.ship.dy = this.shipLift() - SHIP_LIFT;
        batches.pose.crystal!.ry = this.uploader === null ? 0 : CRYSTAL_SPIN * (this.clockMs - this.wokeAtMs) / 1000;
      }
      // Only deposits have mid and top parts; a depleted heap drops them.
      if (batches.pose.mid) batches.pose.mid.hidden = tiers < 2;
      if (batches.pose.top) batches.pose.top.hidden = tiers < 3;
      partMatrices(model, batches.pose, batches.matrices);
    }
    model.parts.forEach((part, i) => {
      if (batches.pose[part.name]?.hidden || skip?.has(part.name)) return;
      const matrix = animated ? this.partMatrix.multiplyMatrices(this.m, batches.matrices[i]!) : this.m;
      const b = batches.parts[i]!;
      b.body?.push(matrix, this.bodyColor);
      b.accent?.push(matrix, this.ownerColor);
      b.team?.push(matrix, this.teamColor);
    });
  }

  // The owner's light in a pipeline, brightest in pulses that travel toward the map's centre.
  private makeFlowMaterial(): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial({ toneMapped: false });
    const time = this.glintTime, centre = this.flowCentre;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.uniforms.uCentre = { value: centre };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFlow;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 flowAt = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            flowAt = instanceMatrix * flowAt;
          #endif
          vFlow = (modelMatrix * flowAt).xz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uCentre;\nvarying vec2 vFlow;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          float pulse = 0.5 + 0.5 * sin((length(vFlow - uCentre) + uTime * ${FLOW.speed.toFixed(1)}) * ${(Math.PI * 2 / FLOW.spacing).toFixed(3)});
          diffuseColor.rgb *= ${FLOW.dim.toFixed(2)} + ${FLOW.gain.toFixed(2)} * pulse * pulse * pulse;`);
    };
    return material;
  }

  // Flakes that flash in turn, each on its own phase, offset by the deposit's position so neighbours do not sync.
  private glintMaterial(): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial({ toneMapped: false });
    const time = this.glintTime;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.uniforms.uDim = { value: new THREE.Color(GLINT_DIM) };
      shader.uniforms.uBright = { value: new THREE.Color(GLINT_BRIGHT).multiplyScalar(GLINT_GAIN) };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float phase;\nuniform float uTime;\nvarying float vTwinkle;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTwinkle = pow(max(0.0, sin(uTime * ${GLINT_SPEED.toFixed(2)} + phase + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.9)), ${GLINT_SHARPNESS.toFixed(1)});`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uDim;\nuniform vec3 uBright;\nvarying float vTwinkle;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix(uDim, uBright, vTwinkle);');
    };
    return material;
  }

  // Rubber hose with glass sections: coolant in the AI's colour (the instance colour) pulses through them toward the mainframe, which sits at u = 0.
  private cableMaterial(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color: RUBBER, roughness: 0.6 });
    const time = this.glintTime;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vHose;\nvarying float vHosePhase;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vHose = uv;
          vHosePhase = 0.0;
          #ifdef USE_INSTANCING
            // Stretched along x by the instance, so its scale is the hose's length in metres.
            vHose.x *= length(instanceMatrix[0].xyz);
            vHosePhase = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
          #endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vHose;\nvarying float vHosePhase;')
        // The instance colour tints the coolant, not the rubber.
        .replace('#include <color_fragment>', 'vec3 uFluid = vec3(1.0);\n#ifdef USE_COLOR\nuFluid = vColor.rgb;\n#endif')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float cell = fract(vHose.x * ${(CABLE_WINDOWS / 6).toFixed(3)});
          float glass = smoothstep(0.32, 0.36, cell) * (1.0 - smoothstep(0.64, 0.68, cell));
          float wave = 0.5 + 0.5 * sin(vHose.x * 9.0 + uTime * ${(CABLE_FLOW_SPEED * 9).toFixed(1)} + vHosePhase);
          float bubble = pow(max(0.0, sin(vHose.x * 23.0 + uTime * ${(CABLE_FLOW_SPEED * 23).toFixed(1)} + vHose.y * 6.283 + vHosePhase)), 8.0);
          diffuseColor.rgb = mix(diffuseColor.rgb, uFluid * 0.25, glass);
          totalEmissiveRadiance += glass * uFluid * 0.5 * bubble + glass * uFluid * (${(CABLE_FLUID_GAIN * 0.35).toFixed(2)} + ${(CABLE_FLUID_GAIN * 0.65).toFixed(2)} * wave * wave);`);
    };
    return material;
  }

  // A faint breathing of the heap, offset by position like the flakes so neighbours do not sync.
  private heapMaterial(): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.15 });
    const time = this.glintTime;
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vPulse;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vPulse = 1.0;
          #ifdef USE_INSTANCING
            vPulse += ${HEAP_PULSE.toFixed(2)} * sin(uTime * ${HEAP_PULSE_SPEED.toFixed(2)} + instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 0.9);
          #endif`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vPulse;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb *= vPulse;');
    };
    return material;
  }

  private accentColor(e: RenderEntity, ruin: boolean, players: PlayerState[]): THREE.Color {
    if (e.owner === HUMANS) return this.c.set(EMBER);
    if (e.kind === 'mothership') return this.shipLight(players);
    if (ruin) return this.c.set(0x000000);
    return this.c.set(PLAYER_COLORS[players[e.owner]!.color] ?? NEUTRAL_COLOR).multiplyScalar(this.accentGain);
  }

  // Paint, not light: no accent gain, and a little darker than the lights so the lights still pop.
  private paintColor(e: RenderEntity, ruin: boolean, players: PlayerState[]): THREE.Color {
    if (ruin && e.owner !== HUMANS) return this.c.set(RUIN_PAINT);
    return paintColour(e.owner, players, this.c);
  }

  paintOf(owner: PlayerId, out: THREE.Color): THREE.Color {
    return paintColour(owner, this.players, out);
  }

  private pushCables(plugs: Map<EntityId, RenderEntity>, players: PlayerState[]): void {
    for (const p of players) {
      const from = plugs.get(p.mainframeId), to = plugs.get(p.socketId);
      if (!p.alive || !from || !to) continue;
      const a = centre(from), b = centre(to);
      const dx = b.x - a.x, dz = b.y - a.y, len = Math.hypot(dx, dz);
      this.q.setFromAxisAngle(this.up, Math.atan2(-dz, dx));
      for (const [side, slack] of CABLE_STRANDS) {
        this.p.set(a.x - (dz / len) * side, 0, a.y + (dx / len) * side);
        this.s.set(len, slack, slack);
        this.m.compose(this.p, this.q, this.s);
        this.cables.push(this.m, aiColour(PLAYER_COLORS[p.color] ?? NEUTRAL_COLOR, this.c));
      }
    }
  }

  // A pipeline segment is too small for a bank: it only marks the ground.
  private pushFooting(kind: Kind, x: number, y: number): void {
    const n = fp(kind);
    let f = this.footings.get(n);
    if (!f) {
      f = {
        bank: n > 1 ? new Batch(this.scene, bankGeometry(n), this.bankMaterial, CAPACITY, true) : null,
        // Under the bank, which is transparent too and would otherwise sort level with it.
        scar: new Batch(this.scene, scarGeometry(n), this.scarMaterial, CAPACITY, false).setRenderOrder(-1),
      };
      this.footings.set(n, f);
    }
    this.m.makeTranslation(x, 0, y);
    this.c.set(0xffffff);
    f.bank?.push(this.m, this.c);
    f.scar.push(this.m, this.c);
  }

  private pushBar(e: RenderEntity, x: number, y: number, height: number, radius: number): void {
    const width = Math.max(0.9, radius * 1.4);
    const ratio = Math.max(0, Math.min(1, e.hp / e.maxHp));
    this.p.set(x, height, y);
    this.s.set(width, 1, 1);
    this.m.compose(this.p, this.q.identity(), this.s);
    this.barBack.push(this.m, this.c.set(0x202020));
    this.p.set(x - width / 2 + (width * ratio) / 2, height, y + 0.03);
    this.s.set(Math.max(0.001, width * ratio), 1, 1);
    this.m.compose(this.p, this.q, this.s);
    this.barFront.push(this.m, this.c.setRGB(1 - ratio, ratio, 0.1));
  }
}

function paintColour(owner: PlayerId, players: PlayerState[], out: THREE.Color): THREE.Color {
  if (owner === HUMANS) return out.set(WAR_PAINT);
  return out.set(PLAYER_COLORS[players[owner]?.color ?? -1] ?? NEUTRAL_COLOR).multiplyScalar(TEAM_PAINT_SHADE);
}

function disposeModel(model: Model): void {
  const geometries = new Set<THREE.BufferGeometry>([model.body]);
  if (model.accent) geometries.add(model.accent);
  if (model.team) geometries.add(model.team);
  for (const p of model.parts) {
    if (p.body) geometries.add(p.body);
    if (p.accent) geometries.add(p.accent);
    if (p.team) geometries.add(p.team);
  }
  for (const g of geometries) g.dispose();
}
