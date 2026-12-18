import { SNAPSHOT_TAG } from './snapshotCodec';
import { BALANCE } from '../sim/balance';
import type { BotProfile, Command, Entity, EntityId, GameState, Order, PlayerId, PlayerState, RobotKind, SimEvent } from '../sim/types';

export type EntityView = Pick<Entity, 'id' | 'kind' | 'owner' | 'x' | 'y' | 'hp' | 'maxHp' | 'buildProgress' | 'amount' | 'loop'> & { queueLength: number; queueKind: RobotKind | null; queueProgress: number; orderType: Order['type'] | null };

export function queueHead(e: Pick<Entity, 'queue'>): Pick<EntityView, 'queueLength' | 'queueKind' | 'queueProgress'> {
  const head = e.queue[0];
  if (!head) return { queueLength: 0, queueKind: null, queueProgress: 0 };
  return { queueLength: e.queue.length, queueKind: head.kind, queueProgress: 1 - head.ticksLeft / BALANCE.kinds[head.kind].buildTicks };
}
export interface Snapshot {
  tick: number; phase: GameState['phase']; phaseEndsTick: number; waveNumber: number; nextWaveDirs: number[];
  players: PlayerState[]; entities: EntityView[]; unplugging: PlayerId[];
  events: SimEvent[]; stormActive: boolean;
  outcome: GameState['outcome'];
}
export interface DebugView {
  orders: [id: EntityId, targetId: EntityId, x: number, y: number][];      // targetId 0 for a move order
  field: { player: PlayerId; version: number; x0: number; y0: number; size: number; dirs: string } | null;
}
export const MAX_NAME = 16;
export interface LobbyPlayer { name: string; color: number; you: boolean; host: boolean; bot: BotProfile | null }
export type RefuseReason = 'full' | 'started';
export type ClientMsg =
  | { t: 'join'; name: string; color: number; token: string }
  | { t: 'profile'; name: string; color: number }
  | { t: 'intro' }
  | { t: 'start' }
  | { t: 'ready' }
  | { t: 'cmd'; cmd: Command }
  | { t: 'resync' }
  | { t: 'ctl'; speed?: number; paused?: boolean; step?: true }
  | { t: 'addBot'; profile: BotProfile }
  | { t: 'removeBot'; name: string }
  | { t: 'possess'; playerId: PlayerId | null }
  | { t: 'watch'; on: boolean };
export type HostMsg =
  | { t: 'lobby'; players: LobbyPlayer[] }
  | { t: 'refused'; reason: RefuseReason }
  | { t: 'intro' }
  | { t: 'go' }
  | { t: 'welcome'; playerId: PlayerId; seed: number; playerCount: number; debug: boolean }
  | { t: 'stats'; stepMs: number; bytesPerSecond: number; speed: number; paused: boolean }
  | { t: 'possessed'; playerId: PlayerId }
  | ({ t: 'debugView' } & DebugView);

const MESSAGE_TAG = 0;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function encode(msg: ClientMsg | HostMsg): Uint8Array {
  const body = enc.encode(JSON.stringify(msg));
  const out = new Uint8Array(body.length + 1);
  out[0] = MESSAGE_TAG;
  out.set(body, 1);
  return out;
}

export function decode<T extends ClientMsg | HostMsg>(data: Uint8Array): T | null {
  if (data[0] !== MESSAGE_TAG) return null;
  try {
    const value: unknown = JSON.parse(dec.decode(data.subarray(1)));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    return typeof (value as { t?: unknown }).t === 'string' ? (value as T) : null;
  } catch {
    return null;
  }
}

export function isSnapshot(data: Uint8Array): boolean {
  return data[0] === SNAPSHOT_TAG;
}

export function makeSnapshot(state: GameState, events: SimEvent[]): Snapshot {
  const entities: EntityView[] = [];
  for (const e of state.entities.values()) {
    entities.push({
      id: e.id, kind: e.kind, owner: e.owner, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp,
      buildProgress: e.buildProgress, amount: e.amount, loop: e.loop,
      ...queueHead(e), orderType: e.order?.type ?? null,
    });
  }
  return {
    tick: state.tick, phase: state.phase, phaseEndsTick: state.phaseEndsTick, waveNumber: state.waveNumber,
    nextWaveDirs: [...state.nextWaveDirs],
    players: state.players.map((p) => ({ ...p })), entities, unplugging: [...state.unplug.keys()],
    events: [...events], stormActive: state.stormActive, outcome: state.outcome ? { ...state.outcome } : null,
  };
}
