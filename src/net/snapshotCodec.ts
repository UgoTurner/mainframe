import { BALANCE } from '../sim/balance';
import type { DenyReason, GameState, Kind, PlayerState, RobotKind, SimEvent } from '../sim/types';
import { ByteReader, ByteWriter } from './bytes';
import type { EntityView, Snapshot } from './protocol';

export const SNAPSHOT_TAG = 1;

const FULL = 0, DELTA = 1;
const KINDS: readonly Kind[] = ['generator', 'barricade', 'turret', 'factory', 'worker', 'soldier', 'pillard', 'tireur', 'mainframe', 'socket', 'deposit', 'workshop', 'saboteur', 'heavy', 'buggy', 'belier', 'pipeline', 'pipewelder', 'mothership'];
const PHASES: readonly GameState['phase'][] = ['build', 'wave', 'final'];
const LOOPS: readonly (RobotKind | null)[] = [null, 'worker', 'soldier', 'saboteur', 'heavy', 'pipewelder'];
const ORDER_TYPES: readonly EntityView['orderType'][] = [null, 'move', 'attack', 'harvest', 'build', 'unplug'];
const DENY_REASONS: readonly DenyReason[] = ['cost', 'zone', 'blocked', 'cap', 'storm', 'locked', 'link'];
const EVENT_TYPES: readonly SimEvent['type'][] = ['shot', 'death', 'waveStart', 'unplugStart', 'unplugStop', 'eliminated', 'stormWarning', 'stormLifted', 'denied', 'finalStart', 'overrun', 'pipelineCut', 'uploaded'];

const clampU16 = (v: number) => Math.min(0xffff, Math.max(0, v));
const qPos = (v: number) => clampU16(Math.round(v * 100));
const qUp = (v: number) => clampU16(Math.ceil(v));
const qProgress = (v: number) => (v >= 1 ? 255 : Math.min(254, Math.max(0, Math.round(v * 255))));
const qRes = (v: number) => Math.max(0, Math.floor(v));

function indexOf<T>(list: readonly T[], v: T): number {
  const i = list.indexOf(v);
  if (i < 0) throw new Error(`cannot encode ${String(v)}`);
  return i;
}

function at<T>(list: readonly T[], i: number): T {
  if (i >= list.length) throw new Error(`unknown code ${i}`);
  return list[i]!;
}

interface Quantised { kind: number; owner: number; x: number; y: number; hp: number; progress: number; amount: number; loop: number; queueLength: number; queueKind: number; queueProgress: number; orderType: number }

function quantise(e: EntityView): Quantised {
  return {
    kind: indexOf(KINDS, e.kind), owner: e.owner, x: qPos(e.x), y: qPos(e.y), hp: qUp(e.hp),
    progress: qProgress(e.buildProgress), amount: qUp(e.amount), loop: indexOf(LOOPS, e.loop),
    queueLength: e.queueLength, queueKind: indexOf(LOOPS, e.queueKind), queueProgress: qProgress(e.queueProgress), orderType: indexOf(ORDER_TYPES, e.orderType),
  };
}

const staticSame = (a: Quantised, b: Quantised) =>
  a.kind === b.kind && a.owner === b.owner && a.progress === b.progress && a.amount === b.amount && a.loop === b.loop && a.queueLength === b.queueLength && a.queueKind === b.queueKind && a.queueProgress === b.queueProgress;

function writeHeader(w: ByteWriter, snap: Snapshot): void {
  w.varuint(snap.tick).u8(indexOf(PHASES, snap.phase)).varuint(snap.phaseEndsTick).varuint(snap.waveNumber);
  w.u8(snap.nextWaveDirs.length); for (const d of snap.nextWaveDirs) w.f32(d);
  w.u8(snap.stormActive ? 1 : 0);
}

function writeTail(w: ByteWriter, snap: Snapshot): void {
  w.u8(snap.unplugging.length); for (const p of snap.unplugging) w.u8(p);
  if (snap.outcome === null) w.u8(0);
  else if (snap.outcome.winner === null) w.u8(1);
  else w.u8(snap.outcome.uploaded ? 3 : 2).u8(snap.outcome.winner);
}

function writePipe(w: ByteWriter, p: PlayerState): void {
  w.varuint(p.pipeLinked).varuint(p.pipeTotal).varuint(p.pipeGap).u8(p.pipeCut ? 1 : 0);
}

const readPipe = (r: ByteReader) => ({ pipeLinked: r.varuint(), pipeTotal: r.varuint(), pipeGap: r.varuint(), pipeCut: r.u8() === 1 });

function writeFullEntity(w: ByteWriter, id: number, q: Quantised): void {
  w.varuint(id).u8(q.kind).u8(q.owner).u16(q.x).u16(q.y).u16(q.hp).u8(q.progress).u16(q.amount).u8(q.loop).varuint(q.queueLength);
  if (q.queueLength > 0) w.u8(q.queueKind).u8(q.queueProgress);
  w.u8(q.orderType);
}

function writeEvent(w: ByteWriter, e: SimEvent): void {
  w.u8(indexOf(EVENT_TYPES, e.type));
  switch (e.type) {
    case 'shot': w.varuint(e.fromId).varuint(e.toId); break;
    case 'death': w.varuint(e.id).u8(indexOf(KINDS, e.kind)).u16(qPos(e.x)).u16(qPos(e.y)); break;
    case 'waveStart': w.varuint(e.n); break;
    case 'unplugStart': case 'unplugStop': case 'eliminated': case 'pipelineCut': case 'uploaded': w.u8(e.playerId); break;
    case 'denied': w.u8(e.playerId).u8(indexOf(DENY_REASONS, e.reason)); break;
    case 'stormWarning': case 'stormLifted': case 'finalStart': case 'overrun': break;
  }
}

export class SnapshotEncoder {
  private seq = 0;
  private prev = new Map<number, Quantised>();

  encodeDelta(snap: Snapshot): Uint8Array {
    this.seq++;
    const w = new ByteWriter().u8(SNAPSHOT_TAG).u8(DELTA).varuint(this.seq);
    writeHeader(w, snap);
    w.u8(snap.players.length);
    for (const p of snap.players) writePipe(w.u8(p.alive ? 1 : 0).varuint(qRes(p.electricity)).varuint(qRes(p.materials)).u8(p.research), p);
    writeTail(w, snap);

    const next = new Map<number, Quantised>();
    const full: number[] = [], short: number[] = [];
    for (const e of snap.entities) {
      const q = quantise(e); next.set(e.id, q);
      const old = this.prev.get(e.id);
      if (!old || !staticSame(old, q)) full.push(e.id);
      else if (old.x !== q.x || old.y !== q.y || old.hp !== q.hp || old.orderType !== q.orderType) short.push(e.id);
    }
    const removed = [...this.prev.keys()].filter(id => !next.has(id));

    w.varuint(full.length); for (const id of full) writeFullEntity(w, id, next.get(id)!);
    w.varuint(short.length);
    for (const id of short) { const q = next.get(id)!; w.varuint(id).u16(q.x).u16(q.y).u16(q.hp).u8(q.orderType); }
    w.varuint(removed.length); for (const id of removed) w.varuint(id);
    w.varuint(snap.events.length); for (const e of snap.events) writeEvent(w, e);
    this.prev = next;
    return w.finish();
  }

  encodeFull(snap: Snapshot): Uint8Array {
    const w = new ByteWriter().u8(SNAPSHOT_TAG).u8(FULL).varuint(this.seq);
    writeHeader(w, snap);
    w.u8(snap.players.length);
    for (const p of snap.players) {
      w.u8(p.id).str(p.name).u8(p.alive ? 1 : 0).varuint(qRes(p.electricity)).varuint(qRes(p.materials))
        .varuint(p.mainframeId).varuint(p.socketId).f32(p.baseX).f32(p.baseY).u8(p.color).u8(p.research);
      writePipe(w, p);
    }
    writeTail(w, snap);
    w.varuint(snap.entities.length); for (const e of snap.entities) writeFullEntity(w, e.id, quantise(e));
    return w.finish();
  }
}

function readFullEntity(r: ByteReader): EntityView {
  const id = r.varuint(), kind = at(KINDS, r.u8()), owner = r.u8(), x = r.u16() / 100, y = r.u16() / 100, hp = r.u16();
  const progress = r.u8(), amount = r.u16(), loop = at(LOOPS, r.u8()), queueLength = r.varuint();
  const queueKind = queueLength > 0 ? at(LOOPS, r.u8()) : null, queueProgress = queueLength > 0 ? r.u8() / 255 : 0;
  const orderType = at(ORDER_TYPES, r.u8());
  return { id, kind, owner, x, y, hp, maxHp: BALANCE.kinds[kind].hp, buildProgress: progress / 255, amount, loop, queueLength, queueKind, queueProgress, orderType };
}

function readEvent(r: ByteReader): SimEvent {
  const type = at(EVENT_TYPES, r.u8());
  switch (type) {
    case 'shot': return { type, fromId: r.varuint(), toId: r.varuint() };
    case 'death': return { type, id: r.varuint(), kind: at(KINDS, r.u8()), x: r.u16() / 100, y: r.u16() / 100 };
    case 'waveStart': return { type, n: r.varuint() };
    case 'unplugStart': case 'unplugStop': case 'eliminated': case 'pipelineCut': case 'uploaded': return { type, playerId: r.u8() };
    case 'denied': return { type, playerId: r.u8(), reason: at(DENY_REASONS, r.u8()) };
    case 'stormWarning': case 'stormLifted': case 'finalStart': case 'overrun': return { type };
  }
}

export class SnapshotDecoder {
  private lastSeq: number | null = null;
  private players: PlayerState[] = [];
  private world = new Map<number, EntityView>();

  apply(data: Uint8Array): Snapshot | 'gap' | 'stale' {
    const r = new ByteReader(data);
    if (r.u8() !== SNAPSHOT_TAG) throw new Error('not a snapshot');
    const type = r.u8(), seq = r.varuint();
    if (type === DELTA) {
      if (this.lastSeq === null) return 'gap';
      if (seq <= this.lastSeq) return 'stale';
      if (seq !== this.lastSeq + 1) return 'gap';
    } else if (type !== FULL) throw new Error(`unknown snapshot type ${type}`);

    // Records are replaced, never mutated, so snapshots returned earlier stay intact.
    const tick = r.varuint(), phase = at(PHASES, r.u8()), phaseEndsTick = r.varuint(), waveNumber = r.varuint();
    const nextWaveDirs = Array.from({ length: r.u8() }, () => r.f32());
    const stormActive = r.u8() === 1;
    const playerCount = r.u8();
    let players: PlayerState[];
    if (type === FULL) {
      players = Array.from({ length: playerCount }, () => ({
        id: r.u8(), name: r.str(), alive: r.u8() === 1, electricity: r.varuint(), materials: r.varuint(),
        mainframeId: r.varuint(), socketId: r.varuint(), baseX: r.f32(), baseY: r.f32(), color: r.u8(), research: r.u8(), ...readPipe(r),
      }));
    } else {
      if (playerCount !== this.players.length) throw new Error('player count changed in a delta');
      players = this.players.map(p => ({ ...p, alive: r.u8() === 1, electricity: r.varuint(), materials: r.varuint(), research: r.u8(), ...readPipe(r) }));
    }
    const unplugging = Array.from({ length: r.u8() }, () => r.u8());
    const outcomeCode = r.u8();
    const outcome = outcomeCode === 0 ? null : { winner: outcomeCode === 1 ? null : r.u8(), uploaded: outcomeCode === 3 };

    const world = type === FULL ? new Map<number, EntityView>() : new Map(this.world);
    const events: SimEvent[] = [];
    for (let n = r.varuint(); n > 0; n--) { const e = readFullEntity(r); world.set(e.id, e); }
    if (type === DELTA) {
      for (let n = r.varuint(); n > 0; n--) {
        const id = r.varuint(), x = r.u16() / 100, y = r.u16() / 100, hp = r.u16(), orderType = at(ORDER_TYPES, r.u8());
        const old = world.get(id);
        if (!old) throw new Error(`short record for unknown entity ${id}`);
        world.set(id, { ...old, x, y, hp, orderType });
      }
      for (let n = r.varuint(); n > 0; n--) world.delete(r.varuint());
      for (let n = r.varuint(); n > 0; n--) events.push(readEvent(r));
    }

    this.lastSeq = seq; this.players = players; this.world = world;
    return {
      tick, phase, phaseEndsTick, waveNumber, nextWaveDirs, players: players.map(p => ({ ...p })),
      entities: [...world.values()], unplugging, events, stormActive, outcome,
    };
  }
}
