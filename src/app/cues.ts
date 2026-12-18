import type { FxName } from '../render/fx';
import { BALANCE } from '../sim/balance';
import { isBuilding } from '../sim/state';
import type { EntityId, Kind, PlayerId, SimEvent } from '../sim/types';

export type SoundName = 'shot' | 'cannon' | 'clang' | 'pop' | 'explosion' | 'collapse' | 'horn' | 'alarm' | 'powerDown' | 'wind' | 'built' | 'denied' | 'click' | 'victory' | 'defeat';
type Point = { x: number; y: number };
export interface Cue { fx?: FxName; sound?: SoundName; at: Point | null; to?: Point; owner?: PlayerId; kind?: Kind }
export interface CueContext {
  entity(id: EntityId): { kind: Kind; owner: PlayerId; x: number; y: number } | undefined;
  visible(x: number, y: number): boolean;
  localPlayer: PlayerId;
  base(playerId: PlayerId): Point | undefined;
}

// Pillards and beliers hit at contact: no tracer, a clang on the target.
const MELEE_RANGE = 2;
const BLASTS: readonly Kind[] = ['heavy', 'buggy', 'belier'];

const point = (e: Point): Point => ({ x: e.x, y: e.y });

function shotCues(fromId: EntityId, toId: EntityId, ctx: CueContext): Cue[] {
  const from = ctx.entity(fromId), to = ctx.entity(toId);
  if (!from || !to) return [];
  const seesFrom = ctx.visible(from.x, from.y), seesTo = ctx.visible(to.x, to.y);
  if (BALANCE.kinds[from.kind].range <= MELEE_RANGE) return seesTo ? [{ fx: 'sparks', sound: 'clang', at: point(to) }] : [];
  const cues: Cue[] = [];
  if (seesFrom) {
    const muzzle: Cue = { fx: 'muzzle', sound: from.kind === 'heavy' ? 'cannon' : 'shot', at: point(from), owner: from.owner, kind: from.kind };
    if (seesTo) muzzle.to = point(to);
    cues.push(muzzle);
  }
  if (seesTo) cues.push({ fx: 'impact', at: point(to) });
  return cues;
}

export function cuesFor(event: SimEvent, ctx: CueContext): Cue[] {
  switch (event.type) {
    case 'shot': return shotCues(event.fromId, event.toId, ctx);
    case 'death': {
      // The sim reports every death at the entity's centre.
      if (!ctx.visible(event.x, event.y)) return [];
      const at = { x: event.x, y: event.y };
      if (isBuilding(event.kind)) return [{ fx: 'collapse', sound: 'collapse', at }];
      if (BLASTS.includes(event.kind)) return [{ fx: 'explosion', sound: 'explosion', at }];
      return [{ fx: 'scrap', sound: 'pop', at }];
    }
    case 'waveStart':
    case 'finalStart':
    case 'overrun': return [{ sound: 'horn', at: null }];
    case 'eliminated': {
      if (event.playerId === ctx.localPlayer) return [{ sound: 'powerDown', at: null }];
      const base = ctx.base(event.playerId);
      return base && ctx.visible(base.x, base.y) ? [{ fx: 'collapse', sound: 'powerDown', at: point(base) }] : [];
    }
    case 'stormWarning':
    case 'stormLifted': return [{ sound: 'wind', at: null }];
    case 'denied': return event.playerId === ctx.localPlayer ? [{ sound: 'denied', at: null }] : [];
    case 'pipelineCut': return event.playerId === ctx.localPlayer ? [{ sound: 'alarm', at: null }] : [];
    default: return [];
  }
}

export function buildCues(before: ReadonlyMap<EntityId, number>, entities: { id: EntityId; kind: Kind; owner: PlayerId; x: number; y: number; buildProgress: number }[], localPlayer: PlayerId): Cue[] {
  const cues: Cue[] = [];
  for (const e of entities) {
    const was = before.get(e.id);
    if (e.owner !== localPlayer || was === undefined || was >= 1 || e.buildProgress < 1) continue;
    const half = BALANCE.kinds[e.kind].footprint / 2;
    cues.push({ fx: 'sparks', sound: 'built', at: { x: e.x + half, y: e.y + half } });
  }
  return cues;
}

// `known` is null on the first frame: the starting robots were not produced.
export function spawnCues(known: ReadonlySet<EntityId> | null, entities: { id: EntityId; kind: Kind; owner: PlayerId; x: number; y: number }[], localPlayer: PlayerId): Cue[] {
  if (!known) return [];
  return entities.filter((e) => e.owner === localPlayer && !isBuilding(e.kind) && !known.has(e.id)).map((e) => ({ fx: 'spawn', at: point(e) }));
}
