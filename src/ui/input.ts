import * as THREE from 'three';
import type { Client } from '../client/client';
import type { EntityView } from '../net/protocol';
import type { RtsCamera } from '../render/camera';
import type { EntityLayer } from '../render/entities';
import { BALANCE, pipeCellCost } from '../sim/balance';
import { inDisc } from '../sim/pipeline';
import { canPlaceView } from '../sim/placement';
import { isRobot } from '../sim/state';
import type { BuildingKind, EntityId, GameMap, Kind, PlayerId, PlayerState, ResearchKind, RobotKind } from '../sim/types';
import type { Action } from './hud';

const DRAG_THRESHOLD_PX = 5;

export function rightRelease(start: { x: number; y: number }, end: { x: number; y: number }): 'click' | 'drag' {
  return Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y)) >= DRAG_THRESHOLD_PX ? 'drag' : 'click';
}
const EDGE_PX = 8;
const UNIT_PICK_RADIUS = 0.8;
const PAN_KEYS: Record<string, [number, number]> = {
  arrowup: [0, -1], z: [0, -1], w: [0, -1],
  arrowdown: [0, 1], s: [0, 1],
  arrowleft: [-1, 0], q: [-1, 0], a: [-1, 0],
  arrowright: [1, 0], d: [1, 0],
};

export interface InputDeps {
  canvas: HTMLCanvasElement;
  overlay: HTMLElement;
  camera: RtsCamera;
  layer: EntityLayer;
  client: Client;
  map: GameMap;
  localPlayer(): PlayerId;
  selected: Set<EntityId>;
  entities(): EntityView[];
  actions(): Action[];
  visible(e: EntityView): boolean;
  onGroundOrder(x: number, y: number): void;
  onTargetOrder(target: EntityView): void;
}

function isTyping(target: EventTarget | null): boolean {
  const node = (target instanceof HTMLElement ? target : null) ?? (document.activeElement as HTMLElement | null);
  return !!node && (node.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(node.tagName));
}

const footprint = (kind: BuildingKind): number => BALANCE.kinds[kind].footprint;
const isRobotView = (e: EntityView): boolean => isRobot(e.kind);

// Someone else's mobile unit: a single click selects it to show its preview, never to command it.
// Side-connected cells of a pipeline drag: across first, then along.
export function lineCells(from: { x: number; y: number }, to: { x: number; y: number }, max = 64): { x: number; y: number }[] {
  const cells = [{ x: from.x, y: from.y }];
  let { x, y } = from;
  while (cells.length < max && (x !== to.x || y !== to.y)) {
    if (x !== to.x) x += Math.sign(to.x - x); else y += Math.sign(to.y - y);
    cells.push({ x, y });
  }
  return cells;
}

export interface PipeCell { x: number; y: number; ok: boolean }

// What a pipeline drag would lay, in the order to send it: each cell must touch the line the ones before it extend.
export function pipeRow(
  map: GameMap, entities: EntityView[], me: PlayerState, players: readonly PlayerState[],
  from: { x: number; y: number }, to: { x: number; y: number },
): PipeCell[] {
  const mine = new Set(entities.filter((e) => e.kind === 'pipeline' && e.owner === me.id).map((e) => `${e.x},${e.y}`));
  const cells = lineCells(from, to).filter((c) => !mine.has(`${c.x},${c.y}`));
  const plan = (row: { x: number; y: number }[]): PipeCell[] => {
    const placed = [...entities];
    let paid = Math.floor(me.materials / pipeCellCost(map.lineGap));
    return row.map((c) => {
      const ok = paid > 0 && inDisc(map, c.x, c.y) && canPlaceView(map, placed, me, 'pipeline', c.x, c.y, players) === 'ok';
      if (ok) { paid--; placed.push({ id: -1, kind: 'pipeline', owner: me.id, x: c.x, y: c.y, buildProgress: 0 } as EntityView); }
      return { ...c, ok };
    });
  };
  const forward = plan(cells);
  if (forward[0]?.ok !== false) return forward;
  // Dragged from the far end toward the line: lay it from the line outward.
  const back = plan([...cells].reverse());
  return back[0]?.ok ? back : forward;
}

export function inspectable(e: EntityView, localPlayer: PlayerId): boolean {
  return BALANCE.kinds[e.kind].speed > 0 && e.owner !== localPlayer;
}

export class InputController {
  private placing: BuildingKind | null = null;
  private pipeStart: { x: number; y: number } | null = null;
  private readonly lastRobot = new Map<EntityId, Exclude<RobotKind, 'worker'>>();
  private spawning: { kind: Kind; owner: PlayerId } | null = null;
  private readonly held = new Set<string>();
  private mouse: { x: number; y: number } | null = null;
  private dragStart: { x: number; y: number } | null = null;
  private rightStart: { x: number; y: number } | null = null;
  private panning = false;
  private endedPan = false;
  private readonly box: HTMLElement;
  private readonly v = new THREE.Vector3();

  constructor(private readonly d: InputDeps) {
    this.box = document.createElement('div');
    this.box.className = 'hud-drag';
    this.box.hidden = true;
    d.overlay.append(this.box);

    const c = d.canvas;
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    // On Windows the menu opens on mouseup, so a pan released over the HUD would pop it.
    window.addEventListener('contextmenu', (e) => {
      if (this.endedPan) e.preventDefault();
      this.endedPan = false;
    });
    c.addEventListener('mousedown', (e) => this.onMouseDown(e));
    window.addEventListener('mouseup', (e) => this.onMouseUp(e));
    window.addEventListener('mousemove', (e) => this.onMouseMove(e));
    document.documentElement.addEventListener('mouseleave', () => { this.mouse = null; });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      d.camera.update(0, { panX: 0, panY: 0, zoom: Math.sign(e.deltaY) });
    }, { passive: false });
    window.addEventListener('keydown', (e) => this.onKeyDown(e));
    window.addEventListener('keyup', (e) => this.held.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => {
      this.held.clear();
      this.rightStart = null;
      this.panning = false;
    });
  }

  perform(action: Action): void {
    if (!action.enabled || this.eliminated()) return;
    const building = this.selection().find((e) => e.kind === 'mainframe' || e.kind === 'factory' || e.kind === 'workshop');
    if (action.command === 'place') { this.placing = action.kind as BuildingKind; this.spawning = null; return; }
    if (action.command === 'demolish') { this.demolish(); return; }
    if (!building) return;
    const buildingId = building.id;
    if (action.command === 'research') this.d.client.send({ type: 'research', buildingId, tech: action.kind as ResearchKind });
    else if (action.command === 'produce') {
      const kind = action.kind as RobotKind;
      this.d.client.send({ type: 'produce', buildingId, kind });
      if (building.kind === 'factory' && kind !== 'worker') {
        this.lastRobot.set(buildingId, kind);
        if (building.loop) this.d.client.send({ type: 'setLoop', buildingId, kind });
      }
    } else this.d.client.send({ type: 'setLoop', buildingId, kind: action.active ? null : this.lastRobot.get(buildingId) ?? 'soldier' });
  }

  private demolish(): void {
    const ids = this.selection().filter((e) => e.kind === 'barricade').map((e) => e.id);
    if (ids.length > 0) this.d.client.send({ type: 'demolish', ids });
  }

  getSelection(): EntityId[] {
    return [...this.d.selected];
  }

  getCursor(): { x: number; y: number } | null {
    return this.mouse ? this.ground(this.mouse.x, this.mouse.y) : null;
  }

  armSpawn(kind: Kind, owner: PlayerId): void {
    this.placing = null;
    this.spawning = { kind, owner };
  }

  cancel(): void {
    this.placing = null;
    this.pipeStart = null;
    this.spawning = null;
  }

  update(dtMs: number): void {
    let panX = 0, panY = 0;
    for (const key of this.held) {
      const dir = PAN_KEYS[key];
      if (dir) { panX += dir[0]; panY += dir[1]; }
    }
    if (this.mouse && !this.dragStart && !this.panning) {
      if (this.mouse.x <= EDGE_PX) panX -= 1;
      if (this.mouse.x >= window.innerWidth - EDGE_PX) panX += 1;
      if (this.mouse.y <= EDGE_PX) panY -= 1;
      if (this.mouse.y >= window.innerHeight - EDGE_PX) panY += 1;
    }
    this.d.camera.update(dtMs, { panX: Math.sign(panX), panY: Math.sign(panY), zoom: 0 });
    this.updateGhost();
  }

  private eliminated(): boolean {
    return this.d.client.latest?.players[this.d.localPlayer()]?.alive === false;
  }

  private selection(): EntityView[] {
    return this.d.entities().filter((e) => this.d.selected.has(e.id));
  }

  // Pipewelders lay pipeline, workers everything else.
  private ownBuilders(kind: BuildingKind): EntityView[] {
    const builder = kind === 'pipeline' ? 'pipewelder' : 'worker';
    return this.selection().filter((e) => e.kind === builder && e.owner === this.d.localPlayer());
  }

  private ground(clientX: number, clientY: number, clampToMap = true): { x: number; y: number } | null {
    const r = this.d.canvas.getBoundingClientRect();
    return this.d.camera.groundPoint(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1, clampToMap);
  }

  private ghostCell(kind: BuildingKind, p: { x: number; y: number }): { x: number; y: number } {
    const n = footprint(kind);
    return { x: Math.round(p.x - n / 2), y: Math.round(p.y - n / 2) };
  }

  private updateGhost(): void {
    if (this.placing && (this.ownBuilders(this.placing).length === 0 || this.eliminated())) { this.placing = null; this.pipeStart = null; }
    const p = this.placing && this.mouse ? this.ground(this.mouse.x, this.mouse.y) : null;
    const me = this.d.client.latest?.players[this.d.localPlayer()];
    if (!this.placing || !p || !me) {
      this.d.layer.setGhost(null, 0, 0, false);
      this.d.layer.setPipeGhosts([]);
      return;
    }
    const cell = this.ghostCell(this.placing, p);
    // A pipeline drag shows the whole row it would lay.
    const row = this.pipeStart ? this.pipeRowTo(cell) : [];
    this.d.layer.setPipeGhosts(row);
    if (row.length > 0) { this.d.layer.setGhost(null, 0, 0, false); return; }
    const ok = canPlaceView(this.d.map, this.d.entities(), me, this.placing, cell.x, cell.y, this.d.client.latest?.players ?? []) === 'ok';
    this.d.layer.setGhost(this.placing, cell.x, cell.y, ok);
  }

  private pipeRowTo(end: { x: number; y: number }): PipeCell[] {
    const me = this.d.client.latest?.players[this.d.localPlayer()];
    if (!me || !this.pipeStart) return [];
    return pipeRow(this.d.map, this.d.entities(), me, this.d.client.latest?.players ?? [], this.pipeStart, end);
  }

  private entityAt(p: { x: number; y: number }): EntityView | null {
    let best: EntityView | null = null, bestD = UNIT_PICK_RADIUS;
    for (const e of this.d.entities()) {
      if (!this.d.visible(e)) continue;
      const n = BALANCE.kinds[e.kind].footprint;
      if (n > 0) {
        if (!best && p.x >= e.x && p.x < e.x + n && p.y >= e.y && p.y < e.y + n) best = e;
        continue;
      }
      const dist = Math.hypot(e.x - p.x, e.y - p.y);
      if (dist < bestD) { best = e; bestD = dist; }
    }
    return best;
  }

  private onMouseDown(e: MouseEvent): void {
    this.mouse = { x: e.clientX, y: e.clientY };
    if (e.button === 0) {
      if (this.spawning) this.spawn(e);
      else if (this.placing) this.place(e);
      else this.dragStart = { x: e.clientX, y: e.clientY };
    } else if (e.button === 2) {
      this.rightStart = { x: e.clientX, y: e.clientY };
    }
  }

  private onMouseMove(e: MouseEvent): void {
    const prev = this.mouse;
    this.mouse = { x: e.clientX, y: e.clientY };
    // A mouseup lost outside the window must not leave the view panning with no button held.
    if (this.rightStart && !(e.buttons & 2)) {
      this.rightStart = null;
      this.panning = false;
    }
    if (this.rightStart && (this.panning || rightRelease(this.rightStart, this.mouse) === 'drag')) {
      this.panning = true;
      if (prev) this.panBetween(prev, this.mouse);
    }
    if (!this.dragStart) return;
    const x = Math.min(e.clientX, this.dragStart.x), y = Math.min(e.clientY, this.dragStart.y);
    const w = Math.abs(e.clientX - this.dragStart.x), h = Math.abs(e.clientY - this.dragStart.y);
    this.box.hidden = Math.max(w, h) < DRAG_THRESHOLD_PX;
    Object.assign(this.box.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
  }

  // Moves the camera so the ground grabbed under the previous cursor position follows the cursor.
  private panBetween(from: { x: number; y: number }, to: { x: number; y: number }): void {
    const a = this.ground(from.x, from.y, false), b = this.ground(to.x, to.y, false);
    if (a && b) this.d.camera.panBy(a.x - b.x, a.y - b.y);
  }

  private onMouseUp(e: MouseEvent): void {
    if (e.button === 2 && this.rightStart) {
      if (!this.panning) {
        if (this.spawning) this.spawning = null;
        else if (this.placing) { this.placing = null; this.pipeStart = null; }
        else this.order(e);
      }
      this.endedPan = this.panning;
      this.rightStart = null;
      this.panning = false;
      return;
    }
    if (e.button === 0 && this.pipeStart) { this.layPipe(e); return; }
    if (e.button !== 0 || !this.dragStart) return;
    const start = this.dragStart;
    this.dragStart = null;
    this.box.hidden = true;
    if (Math.max(Math.abs(e.clientX - start.x), Math.abs(e.clientY - start.y)) >= DRAG_THRESHOLD_PX) this.selectBox(start, e);
    else this.selectAt(e);
  }

  private selectAt(e: MouseEvent): void {
    const p = this.ground(e.clientX, e.clientY);
    const hit = p ? this.entityAt(p) : null;
    this.d.selected.clear();
    if (this.eliminated()) return;
    if (hit && (hit.owner === this.d.localPlayer() || hit.kind === 'deposit' || inspectable(hit, this.d.localPlayer()))) this.d.selected.add(hit.id);
  }

  private selectBox(a: { x: number; y: number }, b: MouseEvent): void {
    const r = this.d.canvas.getBoundingClientRect();
    const left = Math.min(a.x, b.clientX), right = Math.max(a.x, b.clientX);
    const top = Math.min(a.y, b.clientY), bottom = Math.max(a.y, b.clientY);
    this.d.selected.clear();
    if (this.eliminated()) return;
    const inBox = (x: number, y: number): boolean => {
      this.v.set(x, 0, y).project(this.d.camera.camera);
      const sx = r.left + ((this.v.x + 1) / 2) * r.width, sy = r.top + ((1 - this.v.y) / 2) * r.height;
      return sx >= left && sx <= right && sy >= top && sy <= bottom;
    };
    const own = this.d.entities().filter((e) => e.owner === this.d.localPlayer());
    for (const e of own) if (isRobotView(e) && inBox(e.x, e.y)) this.d.selected.add(e.id);
    // No robot caught: the box picks barricades instead, so a misplaced wall comes down in one order.
    if (this.d.selected.size > 0) return;
    for (const e of own) if (e.kind === 'barricade' && inBox(e.x + 0.5, e.y + 0.5)) this.d.selected.add(e.id);
  }

  private spawn(e: MouseEvent): void {
    const p = this.ground(e.clientX, e.clientY);
    const arm = this.spawning!;
    if (p) this.d.client.send({ type: 'debug', action: { type: 'spawn', kind: arm.kind, owner: arm.owner, x: p.x, y: p.y } });
    if (!e.shiftKey) this.spawning = null;
  }

  private layPipe(e: MouseEvent): void {
    const p = this.ground(e.clientX, e.clientY);
    const ids = this.ownBuilders('pipeline').map((w) => w.id);
    if (p && ids.length && !this.eliminated()) {
      const row = this.pipeRowTo(this.ghostCell('pipeline', p));
      // With nothing to lay, the first cell still goes out so the server says why.
      const send = row.some((c) => c.ok) ? row.filter((c) => c.ok) : row.slice(0, 1);
      for (const c of send) this.d.client.send({ type: 'build', ids, kind: 'pipeline', x: c.x, y: c.y });
    }
    this.pipeStart = null;
    if (!e.shiftKey) this.placing = null;
  }

  private place(e: MouseEvent): void {
    const kind = this.placing!;
    const p = this.ground(e.clientX, e.clientY);
    if (kind === 'pipeline') {
      // The row is sent on release, so a drag lays a whole line in one gesture.
      if (p) this.pipeStart = this.ghostCell(kind, p);
      return;
    }
    const ids = this.ownBuilders(kind).map((w) => w.id);
    if (p && ids.length && !this.eliminated()) {
      const cell = this.ghostCell(kind, p);
      this.d.client.send({ type: 'build', ids, kind, x: cell.x, y: cell.y });
    }
    if (!e.shiftKey) this.placing = null;
  }

  private order(e: MouseEvent): void {
    const p = this.ground(e.clientX, e.clientY);
    if (!p || this.eliminated()) return;
    const selection = this.selection().filter((s) => s.owner === this.d.localPlayer());
    const ids = selection.filter(isRobotView).map((s) => s.id);
    if (ids.length) {
      const hit = this.entityAt(p);
      this.d.client.send(hit ? { type: 'target', ids, targetId: hit.id, x: p.x, y: p.y } : { type: 'move', ids, x: p.x, y: p.y });
      if (hit) this.d.onTargetOrder(hit);
      else this.d.onGroundOrder(p.x, p.y);
      return;
    }
    const only = selection.length === 1 ? selection[0]! : null;
    if (only && (only.kind === 'mainframe' || only.kind === 'factory')) {
      this.d.client.send({ type: 'setRally', buildingId: only.id, x: p.x, y: p.y });
      this.d.onGroundOrder(p.x, p.y);
    }
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (isTyping(e.target)) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') { this.cancel(); return; }
    if ((key === 'delete' || key === 'backspace') && !this.eliminated()) { this.demolish(); return; }
    // By physical key so AZERTY layouts need no Shift for the digits.
    const digit = /^(?:Digit|Numpad)([1-5])$/.exec(e.code)?.[1];
    const action = digit ? this.d.actions().find((a) => a.key === digit) : undefined;
    if (action) { this.perform(action); return; }
    if (PAN_KEYS[key]) { this.held.add(key); e.preventDefault(); }
  }
}
