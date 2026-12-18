import * as THREE from 'three';
import type { RenderEntity } from '../client/client';
import { RtsCamera } from '../render/camera';
import { EntityLayer } from '../render/entities';
import { loadOverrides } from '../render/models/gltf';
import { accentGain, AUTO_START_LEVEL } from '../render/quality';
import { createScene } from '../render/scene';
import { BALANCE } from '../sim/balance';
import { NEUTRAL, type GameMap, type Kind, type PlayerState } from '../sim/types';
import { safeStore } from './profile';
import { loadSettings } from './settings';

const MAP_SIZE = 60;
const GAP = 1.5;
const ROW_SPACING = 3;
const BUILDINGS_Z = 18;
const ZOOM_STEPS = -2;
const ROWS: Kind[][] = [
  ['mainframe', 'socket', 'deposit', 'generator', 'barricade', 'turret', 'factory', 'workshop'],
  ['worker', 'soldier', 'saboteur', 'heavy'],
  ['pillard', 'tireur', 'buggy', 'belier'],
];
// Length along x and width along z of the units larger than one cell.
const VEHICLE_SIZES: Partial<Record<Kind, [number, number]>> = { buggy: [2.6, 1.5], belier: [4, 2] };
const MOBILE: Kind[] = ['worker', 'soldier', 'saboteur', 'heavy', 'pillard', 'tireur', 'buggy', 'belier'];
const SHOT_EVERY_MS = 600;
const SHOT_REACH = 5;
const SWING = 2;
const STRESS_RADIUS = 3;
const STRESS_SPACING = 4;
// Deposit grid: a column per variant, a row per tier, each heap drawn full first so its peak is known.
const HEAP_SPACING = 2.5;
const HEAP_SHARES = [1, 0.5, 0.2];
const FPS_WINDOW_MS = 2000;
// Close-up for judging the models: an oblique camera whose distance follows the spread of the focused units.
const CLOSE = { reach: 1.4, min: 2.5, fov: 40 };
type AnimMode = 'idle' | 'move' | 'fire';

declare global {
  interface Window { __gallery?: { fps: number; frames: number } }
}

const PAN_KEYS: Record<string, [number, number]> = {
  arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0],
};

function player(id: number): PlayerState {
  return { id, name: '', alive: true, electricity: 0, materials: 0, mainframeId: 0, socketId: 0, baseX: 0, baseY: 0, color: id, research: 0, pipeLinked: 0, pipeTotal: 0, pipeGap: 0, pipeCut: false };
}

// N mobile units of every kind in turn, each circling on its own cell of a grid.
function stressLayout(n: number): RenderEntity[] {
  const perRow = Math.max(1, Math.floor((MAP_SIZE - 2 * STRESS_RADIUS) / STRESS_SPACING));
  return Array.from({ length: n }, (_, i) => {
    const x = STRESS_RADIUS + (i % perRow) * STRESS_SPACING, y = STRESS_RADIUS + Math.floor(i / perRow) * STRESS_SPACING;
    return {
      id: i + 1, kind: MOBILE[i % MOBILE.length]!, owner: i % 2, x, y, prevX: x, prevY: y,
      hp: 1, maxHp: 1, buildProgress: 1, amount: 0, loop: null, queueLength: 0, queueKind: null, queueProgress: 0, orderType: null,
    };
  });
}

function depositGrid(): RenderEntity[] {
  return HEAP_SHARES.flatMap((_, tier) => [0, 1, 2].map((variant) => {
    const x = MAP_SIZE / 2 + (variant - 1) * HEAP_SPACING, y = BUILDINGS_Z + tier * HEAP_SPACING;
    return {
      id: 3 * (tier + 1) + variant, kind: 'deposit' as Kind, owner: NEUTRAL, x, y, prevX: x, prevY: y,
      hp: 0, maxHp: 0, buildProgress: 1, amount: BALANCE.depositAmount, loop: null, queueLength: 0, queueKind: null, queueProgress: 0, orderType: null,
    };
  }));
}

// Lays each row out from left to right, centred on the map; buildings are placed by their top-left cell.
function layout(): RenderEntity[] {
  const entities: RenderEntity[] = [];
  let z = BUILDINGS_Z;
  for (const row of ROWS) {
    const cells = (k: Kind): number => Math.max(1, BALANCE.kinds[k].footprint);
    const widths = row.map((k) => VEHICLE_SIZES[k]?.[0] ?? cells(k));
    const depth = Math.max(...row.map((k) => VEHICLE_SIZES[k]?.[1] ?? cells(k)));
    const total = widths.reduce((a, b) => a + b, 0) + GAP * (row.length - 1);
    for (const owner of [0, 1]) {
      let x = (MAP_SIZE - total) / 2;
      row.forEach((kind, i) => {
        const n = BALANCE.kinds[kind].footprint;
        const w = widths[i]!;
        const cx = n > 0 ? x : x + w / 2, cy = n > 0 ? z : z + depth / 2;
        entities.push({
          id: entities.length + 1, kind, owner, x: cx, y: cy, prevX: cx, prevY: cy,
          hp: 1, maxHp: 1, buildProgress: 1, amount: kind === 'deposit' ? BALANCE.depositAmount : 0, loop: null, queueLength: 0, queueKind: null, queueProgress: 0, orderType: null,
        });
        x += w + GAP;
      });
      z += depth + (owner === 0 ? GAP : ROW_SPACING);
    }
  }
  return entities;
}

export function startGallery(canvas: HTMLCanvasElement): void {
  const map: GameMap = { size: MAP_SIZE, radius: MAP_SIZE / 2, blocked: new Uint8Array(MAP_SIZE * MAP_SIZE), bases: [], lineGap: 0, arms: new Uint8Array(MAP_SIZE * MAP_SIZE), hullGap: new Uint16Array(MAP_SIZE * MAP_SIZE) };
  const view = createScene(canvas, map, 1);
  const camera = new RtsCamera(map);
  const layer = new EntityLayer(view.scene);
  void loadOverrides(import.meta.env.BASE_URL).then((models) => {
    for (const [kind, model] of Object.entries(models)) layer.setModel(kind as Kind, model);
  });
  const { quality } = loadSettings(safeStore(() => localStorage));
  const level = quality === 'auto' ? AUTO_START_LEVEL : quality;
  view.setQuality(level);
  layer.setAccentGain(accentGain(level));
  const params = new URLSearchParams(location.search);
  const mode: AnimMode = params.get('anim') === 'move' ? 'move' : params.get('anim') === 'fire' ? 'fire' : 'idle';
  const stress = Number.parseInt(params.get('stress') ?? '', 10);
  const heaps = params.has('deposits');
  const entities = stress > 0 ? stressLayout(stress) : heaps ? depositGrid() : layout();
  const homes = new Map(entities.map((e) => [e.id, { x: e.x, y: e.y }]));
  const mobile = entities.filter((e) => BALANCE.kinds[e.kind].speed > 0);
  const close = params.has('close') && !(stress > 0);
  const closeKind = params.get('close');
  const unitRows = entities.filter((e) => (closeKind && closeKind in BALANCE.kinds ? e.kind === closeKind : BALANCE.kinds[e.kind].footprint === 0));
  const closeCamera = new THREE.PerspectiveCamera(CLOSE.fov, 1, 0.1, 200);
  const spanX = [Math.min(...unitRows.map((e) => e.x)), Math.max(...unitRows.map((e) => e.x))];
  const spanY = [Math.min(...unitRows.map((e) => e.y)), Math.max(...unitRows.map((e) => e.y))];
  const closeTarget = { x: (spanX[0]! + spanX[1]!) / 2, y: (spanY[0]! + spanY[1]!) / 2 };
  const closeDistance = Math.max(CLOSE.min, CLOSE.reach * Math.max(spanX[1]! - spanX[0]!, spanY[1]! - spanY[0]!));
  const fpsLabel = document.createElement('div');
  fpsLabel.style.cssText = 'position:fixed;top:8px;left:8px;padding:4px 8px;background:#000a;color:#fff;font:14px monospace;z-index:10';
  if (stress > 0) document.body.append(fpsLabel);
  const handle = { fps: 0, frames: 0 };
  window.__gallery = handle;
  const frameTimes: number[] = [];
  let elapsed = 0, lastShot = 0;
  const players = [player(0), player(1)];
  const last = entities[entities.length - 1]!;
  camera.focus(MAP_SIZE / 2, (BUILDINGS_Z + last.y) / 2);
  camera.update(0, { panX: 0, panY: 0, zoom: ZOOM_STEPS });
  window.addEventListener('resize', view.resize);

  const held = new Set<string>();
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    camera.update(0, { panX: 0, panY: 0, zoom: Math.sign(e.deltaY) });
  }, { passive: false });
  window.addEventListener('keydown', (e) => { if (PAN_KEYS[e.key.toLowerCase()]) held.add(e.key.toLowerCase()); });
  window.addEventListener('keyup', (e) => held.delete(e.key.toLowerCase()));

  let lastFrame = performance.now();
  const frame = (): void => {
    const now = performance.now();
    const dtMs = now - lastFrame;
    lastFrame = now;
    let panX = 0, panY = 0;
    for (const key of held) {
      const dir = PAN_KEYS[key]!;
      panX += dir[0];
      panY += dir[1];
    }
    camera.update(dtMs, { panX: Math.sign(panX), panY: Math.sign(panY), zoom: 0 });
    elapsed += dtMs;
    const t = elapsed / 1000;
    for (const e of mobile) {
      const home = homes.get(e.id)!, speed = BALANCE.kinds[e.kind].speed;
      e.prevX = e.x;
      e.prevY = e.y;
      if (stress > 0) {
        const a = (t * speed) / STRESS_RADIUS + e.id;
        e.x = home.x + Math.cos(a) * STRESS_RADIUS;
        e.y = home.y + Math.sin(a) * STRESS_RADIUS;
      } else if (mode === 'move') {
        e.x = home.x + SWING * Math.sin((t * speed) / SWING);
      }
    }
    if ((stress > 0 || mode === 'fire') && elapsed - lastShot >= SHOT_EVERY_MS) {
      lastShot = elapsed;
      for (const e of mobile) layer.shot(e.id, { x: e.x + SHOT_REACH, y: e.y });
    }
    layer.sync(entities, dtMs, new Set(), 0, players);
    if (heaps) for (const e of entities) e.amount = BALANCE.depositAmount * HEAP_SHARES[Math.floor(e.id / 3) - 1]!;
    frameTimes.push(now);
    while (frameTimes[0]! < now - FPS_WINDOW_MS) frameTimes.shift();
    handle.fps = frameTimes.length > 1 ? ((frameTimes.length - 1) * 1000) / (now - frameTimes[0]!) : 0;
    handle.frames++;
    if (stress > 0) fpsLabel.textContent = `${stress} units · ${handle.fps.toFixed(0)} fps`;
    if (close) {
      closeCamera.aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
      closeCamera.updateProjectionMatrix();
      closeCamera.position.set(closeTarget.x, closeDistance, closeTarget.y + closeDistance);
      closeCamera.lookAt(closeTarget.x, 0, closeTarget.y);
      closeCamera.updateMatrixWorld();
      view.render(closeCamera, closeTarget);
    } else {
      view.render(camera.camera, camera.target);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
