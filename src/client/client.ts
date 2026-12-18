import { generateMap } from '../sim/map';
import type { BotProfile, Command, GameMap, PlayerId, SimEvent } from '../sim/types';
import { decode, encode, isSnapshot, type ClientMsg, type DebugView, type EntityView, type HostMsg, type LobbyPlayer, type RefuseReason, type Snapshot } from '../net/protocol';
import { SnapshotDecoder } from '../net/snapshotCodec';
import type { PeerId, Transport } from '../net/transport';

export interface RenderEntity extends EntityView { prevX: number; prevY: number }
export interface Profile { name: string; color: number; token: string }
export type ClientStage = 'connecting' | 'lobby' | 'playing' | 'refused' | 'hostLost';

const RENDER_DELAY_MS = 100;
const RESYNC_RETRY_MS = 1000;

export class Client {
  stage: ClientStage = 'connecting';
  refusedReason: RefuseReason | null = null;
  lobby: LobbyPlayer[] = [];
  seatId: PlayerId | null = null;
  // The player this client sees and commands: its seat, or the one it possesses.
  playerId: PlayerId | null = null;
  map: GameMap | null = null;
  debug = false;
  seed = 0;
  latest: Snapshot | null = null;
  stats: Extract<HostMsg, { t: 'stats' }> | null = null;
  bytesReceived = 0;
  debugView: DebugView | null = null;
  hostError = false;
  // The host has let the game run: every player is past its loading screen.
  started = false;
  private hostPeer: PeerId | null = null;
  private decoder = new SnapshotDecoder();
  private resyncSentAt: number | null = null;
  private previous: Snapshot | null = null;
  private latestAt = 0;
  private previousAt = 0;
  private listeners: ((e: SimEvent) => void)[] = [];
  private changeListeners: (() => void)[] = [];
  private introListeners: (() => void)[] = [];
  private readonly profile: Profile;

  constructor(private readonly transport: Transport, profile: Profile) {
    this.profile = { ...profile };
    transport.onMessage((from, data) => this.onMessage(from, data));
    transport.onPeerJoin((peer) => {
      // A dropped WebRTC link comes back under the same peer id; the host recognises the token and welcomes us again.
      if (this.hostPeer === null || (peer === this.hostPeer && this.stage === 'hostLost')) transport.send(peer, this.joinMessage());
    });
    transport.onPeerLeave((peer) => {
      if (peer === this.hostPeer && !this.latest?.outcome) this.setStage('hostLost');
    });
    transport.broadcast(this.joinMessage());
  }

  hostFailed(): void {
    this.hostError = true;
    if (!this.latest?.outcome) this.setStage('hostLost');
  }

  onChange(cb: () => void): void {
    this.changeListeners.push(cb);
  }

  setProfile(name: string, color: number): void {
    this.profile.name = name;
    this.profile.color = color;
    this.post({ t: 'profile', name, color });
  }

  // The host is about to start: every other player watches the opening film with it.
  requestIntro(): void {
    this.post({ t: 'intro' });
  }

  onIntro(cb: () => void): void {
    this.introListeners.push(cb);
  }

  requestStart(): void {
    this.post({ t: 'start' });
  }

  // Call once the scene is drawn: the host starts the game when every player has.
  ready(): void {
    this.post({ t: 'ready' });
  }

  send(cmd: Command): void {
    this.post({ t: 'cmd', cmd });
  }

  control(ctl: { speed?: number; paused?: boolean; step?: true }): void {
    this.post({ t: 'ctl', ...ctl });
  }

  addBot(profile: BotProfile): void {
    this.post({ t: 'addBot', profile });
  }

  removeBot(name: string): void {
    this.post({ t: 'removeBot', name });
  }

  possess(playerId: PlayerId | null): void {
    this.post({ t: 'possess', playerId });
  }

  watch(on: boolean): void {
    if (!on) this.debugView = null;
    this.post({ t: 'watch', on });
  }

  onEvent(cb: (e: SimEvent) => void): void {
    this.listeners.push(cb);
  }

  receiveSnapshotForTest(snap: Snapshot, arrivalMs: number): void {
    this.receive(snap, arrivalMs);
  }

  entitiesAt(nowMs: number): RenderEntity[] {
    const cur = this.latest;
    if (!cur) return [];
    const prev = this.previous;
    const span = this.latestAt - this.previousAt;
    const alpha = prev && span > 0 ? Math.min(1, Math.max(0, (nowMs - RENDER_DELAY_MS - this.previousAt) / span)) : 1;
    const before = new Map(prev?.entities.map((e) => [e.id, e]));
    return cur.entities.map((e) => {
      const p = before.get(e.id);
      if (!p) return { ...e, prevX: e.x, prevY: e.y };
      return { ...e, x: p.x + (e.x - p.x) * alpha, y: p.y + (e.y - p.y) * alpha, prevX: p.x, prevY: p.y };
    });
  }

  close(): void {
    this.transport.close();
  }

  private joinMessage(): Uint8Array {
    const { name, color, token } = this.profile;
    return encode({ t: 'join', name, color, token });
  }

  private post(msg: ClientMsg): void {
    if (this.hostPeer !== null) this.transport.send(this.hostPeer, encode(msg));
  }

  private setStage(stage: ClientStage): void {
    this.stage = stage;
    this.emitChange();
  }

  private emitChange(): void {
    for (const cb of this.changeListeners) cb();
  }

  private onMessage(from: PeerId, data: Uint8Array): void {
    this.bytesReceived += data.length;
    if (this.hostPeer !== null && from !== this.hostPeer) return;
    if (isSnapshot(data)) {
      if (this.hostPeer !== null) this.onSnapshot(data);
      return;
    }
    const msg = decode<HostMsg>(data);
    if (!msg) return;
    if (this.hostPeer === null) {
      if (msg.t !== 'lobby' && msg.t !== 'welcome' && msg.t !== 'refused') return;
      this.hostPeer = from;
    }
    switch (msg.t) {
      case 'lobby':
        this.lobby = msg.players;
        this.stage = 'lobby';
        this.emitChange();
        break;
      case 'refused':
        this.refusedReason = msg.reason;
        this.setStage('refused');
        break;
      case 'welcome':
        this.seatId = msg.playerId;
        this.playerId = msg.playerId;
        this.seed = msg.seed;
        this.debug = msg.debug;
        this.map = generateMap(msg.seed, msg.playerCount);
        this.decoder = new SnapshotDecoder();
        this.resyncSentAt = null;
        this.started = false;
        this.setStage('playing');
        break;
      case 'intro':
        for (const cb of this.introListeners) cb();
        break;
      case 'go':
        this.started = true;
        this.emitChange();
        break;
      case 'stats':
        this.stats = msg;
        break;
      case 'debugView':
        // The host sends the field once per version: keep the last one in between.
        this.debugView = { orders: msg.orders, field: msg.field ?? this.debugView?.field ?? null };
        break;
      case 'possessed':
        this.playerId = msg.playerId;
        this.emitChange();
        break;
    }
  }

  private onSnapshot(data: Uint8Array): void {
    let result: ReturnType<SnapshotDecoder['apply']>;
    try {
      result = this.decoder.apply(data);
    } catch {
      result = 'gap';
    }
    if (result === 'stale') return;
    const now = performance.now();
    if (result === 'gap') {
      // Re-armed after a while: the resync or the full snapshot answering it may have been lost too.
      if (this.resyncSentAt === null || now - this.resyncSentAt >= RESYNC_RETRY_MS) {
        this.resyncSentAt = now;
        this.post({ t: 'resync' });
      }
      return;
    }
    this.resyncSentAt = null;
    this.receive(result, now);
  }

  private receive(snap: Snapshot, arrivalMs: number): void {
    this.previous = this.latest;
    this.previousAt = this.latestAt;
    this.latest = snap;
    this.latestAt = arrivalMs;
    for (const e of snap.events ?? []) for (const cb of this.listeners) cb(e);
  }
}
