import * as THREE from 'three';
import { buildCues, cuesFor, spawnCues, type Cue, type CueContext } from '../app/cues';
import type { SoundBoard } from '../audio/sound';
import type { RenderEntity } from '../client/client';
import { PLAYER_COLORS } from '../client/palette';
import { EMBER, EntityLayer, centre } from '../render/entities';
import { ExhaustTrail } from '../render/exhaust';
import { FxLayer } from '../render/fx';
import { loadOverrides } from '../render/models/gltf';
import { GONE_S } from '../render/models/race';
import { accentGain, AUTO_START_LEVEL, QUALITY, QualityGovernor, type QualityLevel } from '../render/quality';
import { createScene } from '../render/scene';
import { RimLayer, StormLayer } from '../render/storm';
import { queueHead } from '../net/protocol';
import { BALANCE } from '../sim/balance';
import { isBuilding } from '../sim/state';
import type { EntityId, Kind, SimEvent } from '../sim/types';
import { createColony, COLONY_SEED, type Beat } from './colony';

export type Shot = Beat | 'liftoff' | 'over';

const ME = 0;
const FOV = 35;
// Frames longer than this (a background tab) would make the film jump.
const MAX_FRAME_MS = 100;
// Real seconds each beat lasts on screen; the game runs as fast as it takes to fit.
const SECONDS: Record<Exclude<Beat, 'done'>, number> = { harvest: 5, grow: 8, raid: 5.5, line: 9.5 };
// The welders roll out at this pace before the line's own progress sets the speed.
const LINE = { leadSeconds: 2.2, floorTps: 110, maxStepsPerFrame: 70 };
const LIFTOFF_SECONDS = GONE_S + 0.9;
// The last ticks of a frame are the only ones whose shots and deaths are shown: a frame can hold dozens.
const EVENT_TICKS = 3;
const BARREL_HEIGHT = 0.75, MID_HEIGHT = 0.5, DEATH_HEIGHT = 0.3, GROUND_FX_HEIGHT = 0.5;
// How fast the camera closes on its shot: share of the remaining way per second.
const GLIDE_RATE = 1.5;
const DEG = Math.PI / 180;

// Where the camera stands: around `target`, `distance` away, `pitch` above the ground, turned `yaw` from due south.
interface Rig { x: number; y: number; height: number; distance: number; pitch: number; yaw: number }

export interface Timelapse {
  // Plays dtMs of film and draws it; without `draw` the film only moves on, to jump ahead.
  frame(dtMs: number, draw?: boolean): void;
  shot(): Shot;
  // In-game days elapsed and how many times faster than a real game the film runs.
  clock(): { day: number; hour: number; speed: number };
  resize(): void;
  dispose(): void;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * Math.min(1, Math.max(0, t));
const ease = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };

export function createTimelapse(canvas: HTMLCanvasElement, opts: { color: number; quality: QualityLevel | 'auto'; board: SoundBoard | null }): Timelapse {
  const colony = createColony(opts.color);
  const { state } = colony;
  const map = state.map;
  const view = createScene(canvas, map, COLONY_SEED);
  const layer = new EntityLayer(view.scene);
  layer.setMap(map);
  let disposed = false;
  void loadOverrides(import.meta.env.BASE_URL).then((models) => {
    if (disposed) return;
    for (const [kind, model] of Object.entries(models)) layer.setModel(kind as Kind, model);
  });
  let level: QualityLevel = opts.quality === 'auto' ? AUTO_START_LEVEL : opts.quality;
  const governor = opts.quality === 'auto' ? new QualityGovernor(level) : null;
  const fx = new FxLayer(view.scene, QUALITY[level].particles);
  const applyQuality = (next: QualityLevel): void => {
    level = next;
    view.setQuality(level);
    layer.setAccentGain(accentGain(level));
    fx.setCapacity(QUALITY[level].particles);
    fx.setBloom(QUALITY[level].bloom);
  };
  applyQuality(level);
  const storm = new StormLayer(view.scene, map.size, fx);
  const rim = new RimLayer(view.scene, map.size, map.radius);
  const exhaust = new ExhaustTrail();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 600);

  // Axes of the film: `u` runs from the base to the Mothership.
  const reach = Math.hypot(colony.ship.x - colony.base.x, colony.ship.y - colony.base.y);
  const u = { x: (colony.ship.x - colony.base.x) / reach, y: (colony.ship.y - colony.base.y) / reach };
  const along = (from: { x: number; y: number }, d: number): { x: number; y: number } => ({ x: from.x + u.x * d, y: from.y + u.y * d });
  // The yaw that puts the Mothership's side of the base at the top of the screen.
  const facing = Math.atan2(-u.x, -u.y);

  let beat: Beat = colony.beat();
  let beatSeconds = 0;
  let liftoffSeconds = 0;
  let due = 0;
  let speed = 1;
  let rig: Rig | null = null;
  const head = { ...colony.relay };

  const goal = (): Rig => {
    const t = beat === 'done' ? liftoffSeconds / LIFTOFF_SECONDS : beatSeconds / SECONDS[beat];
    switch (beat) {
      case 'harvest': {
        const at = along(colony.base, 1);
        return { ...at, height: 1, distance: mix(24, 36, ease(t)), pitch: 36 * DEG, yaw: facing + mix(-0.75, -0.45, t) };
      }
      case 'grow': {
        const at = along(colony.base, 2);
        return { ...at, height: 0, distance: mix(52, 66, ease(t * 1.4)), pitch: 47 * DEG, yaw: facing + mix(-0.35, 0.3, t) };
      }
      case 'raid': {
        const at = along(colony.relay, 9);
        return { ...at, height: 1, distance: mix(40, 34, t), pitch: 31 * DEG, yaw: facing + mix(0.5, 0.75, t) };
      }
      case 'line': {
        // The camera rides ahead of the weld, then lets the Mothership into the picture.
        const arrive = ease((colony.lineProgress() - 0.72) / 0.28);
        const at = along(head, mix(7, 0, arrive));
        return { x: mix(at.x, colony.ship.x, arrive * 0.7), y: mix(at.y, colony.ship.y, arrive * 0.7), height: mix(0, 4, arrive), distance: mix(44, 70, ease(t * 1.2) * 0.5 + arrive * 0.5), pitch: mix(43, 38, arrive) * DEG, yaw: facing + mix(0.55, 0.2, t) };
      }
      case 'done': {
        const lift = layer.shipFlight()?.lift ?? 0;
        return { ...colony.ship, height: 6 + Math.min(16, lift * 0.3), distance: mix(70, 80, t), pitch: mix(36, 28, ease(t)) * DEG, yaw: facing + mix(0.2, 0.05, t) };
      }
    }
  };

  const place = (dtMs: number): void => {
    const g = goal();
    if (!rig) rig = g;
    else {
      const k = 1 - Math.exp((-GLIDE_RATE * dtMs) / 1000);
      for (const key of Object.keys(g) as (keyof Rig)[]) rig[key] += (g[key] - rig[key]) * k;
    }
    const flat = rig.distance * Math.cos(rig.pitch);
    camera.position.set(rig.x + flat * Math.sin(rig.yaw), rig.height + rig.distance * Math.sin(rig.pitch), rig.y + flat * Math.cos(rig.yaw));
    camera.lookAt(rig.x, rig.height, rig.y);
    camera.updateMatrixWorld();
  };

  // Mobile units are drawn between the last two ticks, so slow beats do not stutter.
  const before = new Map<EntityId, { x: number; y: number }>();
  const capture = (): void => {
    before.clear();
    for (const e of state.entities.values()) if (BALANCE.kinds[e.kind].speed > 0) before.set(e.id, { x: e.x, y: e.y });
  };
  let drawn = new Map<EntityId, { x: number; y: number }>();
  const entities = (alpha: number): RenderEntity[] => {
    const next = new Map<EntityId, { x: number; y: number }>();
    const list: RenderEntity[] = [];
    for (const e of state.entities.values()) {
      const from = before.get(e.id);
      const x = from ? from.x + (e.x - from.x) * alpha : e.x, y = from ? from.y + (e.y - from.y) * alpha : e.y;
      const last = drawn.get(e.id) ?? { x, y };
      next.set(e.id, { x, y });
      list.push({
        id: e.id, kind: e.kind, owner: e.owner, x, y, prevX: last.x, prevY: last.y, hp: e.hp, maxHp: e.maxHp,
        buildProgress: e.buildProgress, amount: e.amount, loop: e.loop, ...queueHead(e), orderType: e.order?.type ?? null,
      });
    }
    drawn = next;
    return list;
  };

  let shown = new Map<EntityId, RenderEntity>();
  const cueContext: CueContext = {
    entity: (id) => { const e = shown.get(id); return e && { kind: e.kind, owner: e.owner, ...centre(e) }; },
    visible: () => true,
    localPlayer: ME,
    base: () => colony.base,
  };
  const heightOf = (id: EntityId, ratio: number): number => {
    const e = shown.get(id);
    return e ? layer.heightOf(e.kind) * ratio : GROUND_FX_HEIGHT;
  };
  const play = (cue: Cue, height: number, toHeight = height): void => {
    if (cue.sound) opts.board?.cue(cue.sound, cue.at, performance.now());
    if (!cue.fx || !cue.at) return;
    fx.burst(cue.fx, cue.at.x, cue.at.y, height);
    if (cue.to) fx.tracer({ ...cue.at, height }, { ...cue.to, height: toHeight }, PLAYER_COLORS[state.players[cue.owner ?? -1]?.color ?? -1] ?? EMBER);
  };
  const playEvent = (e: SimEvent): void => {
    for (const cue of cuesFor(e, cueContext)) {
      if (e.type === 'shot') {
        const mid = heightOf(e.toId, MID_HEIGHT);
        play(cue, cue.fx === 'muzzle' ? heightOf(e.fromId, BARREL_HEIGHT) : mid, mid);
      } else {
        play(cue, e.type === 'death' ? layer.heightOf(e.kind) * DEATH_HEIGHT : GROUND_FX_HEIGHT);
      }
    }
    if (e.type === 'shot') {
      const to = shown.get(e.toId);
      if (to) layer.shot(e.fromId, centre(to));
    }
  };
  let unfinished = new Map<EntityId, number>();
  let robots: Set<EntityId> | null = null;

  // Runs the game for this frame and returns the events of its last ticks.
  const advance = (dtMs: number): SimEvent[] => {
    if (beat === 'done') return [];
    const events: SimEvent[][] = [];
    const tick = (): void => {
      capture();
      events.push(colony.step());
      if (events.length > EVENT_TICKS) events.shift();
    };
    const startTick = state.tick;
    if (beat === 'line') {
      const target = (beatSeconds - LINE.leadSeconds) / (SECONDS.line - LINE.leadSeconds);
      due += (dtMs / 1000) * LINE.floorTps;
      let steps = 0;
      for (; due >= 1 && colony.beat() === 'line'; due--, steps++) tick();
      for (; colony.lineProgress() < target && steps < LINE.maxStepsPerFrame && colony.beat() === 'line'; steps++) tick();
    } else {
      const span = beat === 'harvest' ? colony.ticks.grow : beat === 'grow' ? colony.ticks.raid - colony.ticks.grow : colony.ticks.lift - colony.ticks.raid;
      due += (dtMs / 1000) * (span / SECONDS[beat]);
      for (; due >= 1 && colony.beat() === beat; due--) tick();
    }
    const ran = state.tick - startTick;
    if (dtMs > 0 && ran > 0) speed += ((ran / (dtMs / 1000)) / BALANCE.tickRate - speed) * 0.1;
    return events.flat();
  };

  const frame = (dtRealMs: number, draw = true): void => {
    if (disposed) return;
    const dtMs = Math.min(MAX_FRAME_MS, dtRealMs);
    const now = performance.now();
    const next = draw ? governor?.frame(dtRealMs) : null;
    if (next) applyQuality(next);

    const events = advance(dtMs);
    const nextBeat = colony.beat();
    if (nextBeat !== beat) { beat = nextBeat; beatSeconds = 0; due = 0; } else beatSeconds += dtMs / 1000;
    if (beat === 'done' && draw) liftoffSeconds += dtMs / 1000;

    if (!draw) {
      // The ship's clock runs on drawn frames only: a jump stops at the upload.
      const h = colony.lineHead();
      head.x = h.x;
      head.y = h.y;
      rig = goal();
      return;
    }
    const list = entities(beat === 'done' ? 1 : Math.min(1, due));
    shown = new Map(list.map((e) => [e.id, e]));
    for (const e of events) playEvent(e);
    for (const cue of buildCues(unfinished, list, ME)) play(cue, GROUND_FX_HEIGHT);
    for (const cue of spawnCues(robots, list, ME)) play(cue, GROUND_FX_HEIGHT);
    robots = new Set(list.filter((e) => e.owner === ME && !isBuilding(e.kind)).map((e) => e.id));
    unfinished = new Map(list.filter((e) => e.owner === ME && isBuilding(e.kind) && e.buildProgress < 1).map((e) => [e.id, e.buildProgress]));

    const h = colony.lineHead(), k = 1 - Math.exp((-2.5 * dtMs) / 1000);
    head.x += (h.x - head.x) * k;
    head.y += (h.y - head.y) * k;
    place(dtMs);
    opts.board?.setListener(rig!.x, rig!.y);

    storm.update(state.stormActive ? state.players[ME]! : null, now);
    rim.update();
    layer.setUploader(state.outcome?.uploaded ? ME : null);
    layer.sync(list, dtMs, new Set(), ME, state.players);
    fx.ambient(list, [], dtMs);
    exhaust.update(fx, layer.shipFlight(), dtMs);
    fx.update(now);
    view.render(camera, { x: rig!.x, y: rig!.y });
  };

  return {
    frame,
    shot: () => (beat !== 'done' ? beat : liftoffSeconds >= LIFTOFF_SECONDS ? 'over' : 'liftoff'),
    clock: () => {
      const hours = (state.tick / BALANCE.tickRate / 60) * 24;
      return { day: 1 + Math.floor(hours / 24), hour: Math.floor(hours % 24), speed };
    },
    resize: () => view.resize(),
    dispose: () => {
      disposed = true;
      view.renderer.dispose();
      view.renderer.forceContextLoss();
    },
  };
}
