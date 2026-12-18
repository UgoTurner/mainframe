import { BALANCE } from '../sim/balance';
import { createGame } from '../sim/state';
import { step } from '../sim/step';
import type { BotProfile, Command, GameState, PlayerId, SimEvent } from '../sim/types';
import { botCommands, createBot, type Bot } from '../bots/bot';
import { decode, encode, makeSnapshot, MAX_NAME, type ClientMsg, type HostMsg, type Snapshot } from '../net/protocol';
import { makeDebugView } from './debugView';
import { SnapshotEncoder } from '../net/snapshotCodec';
import type { PeerId, Transport } from '../net/transport';

const STEP_MS = 1000 / BALANCE.tickRate;
const SPEEDS = [0.5, 1, 2, 4];
const STATS_PERIOD_MS = 1000;
const MAX_FAILED_STEPS = 20;
const DEBUG_VIEW_PERIOD = 10;
// A tab in the background never reports ready: the others do not wait for it forever.
const READY_TIMEOUT_MS = 10_000;
const BOT_PROFILES: readonly BotProfile[] = ['passive', 'defender', 'aggressor'];

export interface HostOptions { seed: number; debug: boolean; localPeer: PeerId }

// A peer's deltas diff against the last snapshot given to its encoder, so every full snapshot it gets is that same one.
interface Stream { encoder: SnapshotEncoder; last: Snapshot }
// A bot seat has no token and no peer. `possessed` is the other seat this member's peer commands, if any.
interface Member {
  token: string | null; peer: PeerId | null; name: string; color: number; stream: Stream | null;
  bot: BotProfile | null; possessed: PlayerId | null;
  // Its scene is built and drawn.
  ready: boolean;
  // Debug overlays: the flow field this member already holds, as [player, version].
  watching: boolean; fieldSent: [PlayerId, number] | null;
}

export class Host {
  state: GameState | null = null;
  speed = 1;
  paused = false;
  lastStepMs = 0;
  private members: Member[] = [];
  private accumulatorMs = 0;
  private queue: { playerId: PlayerId; cmd: Command }[] = [];
  private bots = new Map<PlayerId, Bot>();
  private botsAdded = 0;
  private failedSteps = 0;
  private pendingEvents: SimEvent[] = [];
  private outcomeSent = false;
  // The sim holds at tick 0 until every connected member is ready, so that all start together.
  private waiting = false;
  private waitedMs = 0;
  private statsElapsedMs = 0;
  private bytesSent = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly transport: Transport, private readonly options: HostOptions) {
    transport.onMessage((from, data) => {
      const msg = decode<ClientMsg>(data);
      if (msg) this.onMessage(from, msg);
    });
    transport.onPeerLeave((peer) => this.onPeerLeave(peer));
  }

  advance(elapsedMs: number): void {
    const state = this.state;
    if (!state) return;
    this.countStats(elapsedMs);
    if (this.waiting) {
      this.waitedMs += elapsedMs;
      if (this.waitedMs >= READY_TIMEOUT_MS) this.go();
      return;
    }
    if (this.paused || state.outcome) return;
    this.accumulatorMs += elapsedMs * this.speed;
    const due = Math.floor(this.accumulatorMs / STEP_MS);
    const steps = Math.min(due, BALANCE.maxStepsPerAdvance);
    this.accumulatorMs = due > steps ? 0 : this.accumulatorMs - steps * STEP_MS;
    for (let i = 0; i < steps && !state.outcome; i++) {
      this.guardedStep(state);
      if (state.tick % 2 === 0) this.sendDeltas(state);
    }
    if (state.outcome && !this.outcomeSent) this.sendDeltas(state);
  }

  stepOnce(): void {
    const state = this.state;
    if (!state || state.outcome) return;
    this.runStep(state);
    this.sendDeltas(state);
  }

  start(): void {
    if (this.timer) return;
    let last = performance.now();
    this.timer = setInterval(() => {
      const now = performance.now();
      this.advance(now - last);
      last = now;
    }, STEP_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // A throw in the sim must not end the match for everyone: drop the step's commands and carry on.
  private guardedStep(state: GameState): void {
    const tick = state.tick;
    try {
      this.runStep(state);
      this.failedSteps = 0;
    } catch (error) {
      console.error(`step failed at tick ${tick}, its commands are dropped`, error);
      // step() bumps the tick last, so a throw leaves the clock behind; waves and timers key on it.
      if (state.tick === tick) state.tick++;
      if (++this.failedSteps >= MAX_FAILED_STEPS) throw error;
    }
  }

  private runStep(state: GameState): void {
    const t0 = performance.now();
    const commands = [...this.queue, ...botCommands(state, this.bots, (id) => this.isPossessed(id))];
    this.queue = [];
    step(state, commands);
    this.pendingEvents.push(...state.events);
    this.lastStepMs = performance.now() - t0;
  }

  private sendDeltas(state: GameState): void {
    const snap = makeSnapshot(state, this.pendingEvents);
    this.pendingEvents = [];
    if (state.outcome) this.outcomeSent = true;
    for (const m of this.members) {
      if (m.peer === null || !m.stream) continue;
      m.stream.last = snap;
      this.sendBytes(m.peer, m.stream.encoder.encodeDelta(snap));
      if (m.watching && state.tick % DEBUG_VIEW_PERIOD === 0) this.sendDebugView(m, state);
    }
  }

  private sendDebugView(m: Member, state: GameState): void {
    const player = m.possessed ?? this.members.indexOf(m);
    const sentVersion = m.fieldSent && m.fieldSent[0] === player ? m.fieldSent[1] : -1;
    const view = makeDebugView(state, player, sentVersion);
    if (view.field) m.fieldSent = [player, view.field.version];
    this.sendMsg(m.peer!, { t: 'debugView', ...view });
  }

  private countStats(elapsedMs: number): void {
    if (!this.options.debug) return;
    this.statsElapsedMs += elapsedMs;
    if (this.statsElapsedMs < STATS_PERIOD_MS) return;
    this.statsElapsedMs %= STATS_PERIOD_MS;
    const bytesPerSecond = this.bytesSent;
    this.bytesSent = 0;
    this.sendMsg(this.options.localPeer, { t: 'stats', stepMs: this.lastStepMs, bytesPerSecond, speed: this.speed, paused: this.paused });
  }

  private sendBytes(peer: PeerId, data: Uint8Array): void {
    this.bytesSent += data.length;
    this.transport.send(peer, data);
  }

  private sendMsg(peer: PeerId, msg: HostMsg): void {
    this.sendBytes(peer, encode(msg));
  }

  private onPeerLeave(peer: PeerId): void {
    const m = this.memberOf(peer);
    if (!m) return;
    if (this.state) {
      m.peer = null;
      m.stream = null;
      m.possessed = null;
      this.goIfReady();
    } else {
      this.members.splice(this.members.indexOf(m), 1);
      this.sendLobby();
    }
  }

  private onMessage(from: PeerId, msg: ClientMsg): void {
    if (msg.t === 'join') {
      this.onJoin(from, msg);
      return;
    }
    const m = this.memberOf(from);
    if (!m) return;
    const state = this.state;
    switch (msg.t) {
      case 'profile':
        if (state) return;
        m.name = this.cleanName(msg.name, this.members.indexOf(m));
        if (this.isFreeColor(msg.color, m)) m.color = msg.color;
        this.sendLobby();
        break;
      case 'intro':
        // The host's page already plays the film: the others are told to play it too.
        if (state || from !== this.options.localPeer) return;
        for (const other of this.members) if (other.peer !== null && other !== m) this.sendMsg(other.peer, { t: 'intro' });
        break;
      case 'start':
        if (!state && from === this.options.localPeer) this.startGame();
        break;
      case 'ready':
        m.ready = true;
        this.goIfReady();
        break;
      case 'cmd':
        if (state) this.queue.push({ playerId: m.possessed ?? this.members.indexOf(m), cmd: msg.cmd });
        break;
      case 'addBot':
        if (!state && from === this.options.localPeer && this.options.debug) this.addBot(msg.profile);
        break;
      case 'removeBot':
        if (!state && from === this.options.localPeer && this.options.debug) this.removeBot(msg.name);
        break;
      case 'possess':
        if (state && this.options.debug) this.possess(m, msg.playerId);
        break;
      case 'watch':
        if (state && this.options.debug && typeof msg.on === 'boolean') {
          m.watching = msg.on;
          m.fieldSent = null;
        }
        break;
      case 'resync':
        if (state && m.stream) this.sendBytes(from, m.stream.encoder.encodeFull(m.stream.last));
        break;
      case 'ctl':
        if (from === this.options.localPeer && this.options.debug) this.control(msg);
        break;
    }
  }

  private onJoin(from: PeerId, msg: Extract<ClientMsg, { t: 'join' }>): void {
    const known = this.members.find((m) => m.bot === null && m.token === msg.token);
    if (this.state) {
      if (!known) {
        this.sendMsg(from, { t: 'refused', reason: 'started' });
        return;
      }
      known.peer = from;
      this.welcome(known, this.state);
      return;
    }
    if (known) {
      known.peer = from;
    } else {
      if (this.members.length >= BALANCE.maxPlayers) {
        this.sendMsg(from, { t: 'refused', reason: 'full' });
        return;
      }
      const color = this.isFreeColor(msg.color, null) ? msg.color : this.lowestFreeColor();
      this.members.push({ token: msg.token, peer: from, name: this.cleanName(msg.name, this.members.length), color, stream: null, bot: null, possessed: null, ready: false, watching: false, fieldSent: null });
    }
    this.sendLobby();
  }

  private addBot(profile: unknown): void {
    if (!BOT_PROFILES.includes(profile as BotProfile) || this.members.length >= BALANCE.maxPlayers) return;
    this.botsAdded++;
    this.members.push({
      token: null, peer: null, name: `Bot ${this.botsAdded}`, color: this.lowestFreeColor(), stream: null,
      bot: profile as BotProfile, possessed: null, ready: false, watching: false, fieldSent: null,
    });
    this.sendLobby();
  }

  private removeBot(name: unknown): void {
    const index = this.members.findIndex((m) => m.bot !== null && m.name === name);
    if (index === -1) return;
    this.members.splice(index, 1);
    this.sendLobby();
  }

  private possess(m: Member, playerId: unknown): void {
    const seat = this.members.indexOf(m);
    const valid = Number.isInteger(playerId) && (playerId as number) >= 0 && (playerId as number) < this.members.length;
    m.possessed = valid && playerId !== seat ? (playerId as PlayerId) : null;
    if (m.peer !== null) this.sendMsg(m.peer, { t: 'possessed', playerId: m.possessed ?? seat });
  }

  private isPossessed(playerId: PlayerId): boolean {
    return this.members.some((m) => m.possessed === playerId);
  }

  private control(msg: Extract<ClientMsg, { t: 'ctl' }>): void {
    if (msg.speed !== undefined && SPEEDS.includes(msg.speed)) this.speed = msg.speed;
    if (typeof msg.paused === 'boolean') this.paused = msg.paused;
    if (msg.step === true) this.stepOnce();
  }

  private startGame(): void {
    const state = createGame({
      seed: this.options.seed, debug: this.options.debug,
      players: this.members.map((m) => ({ name: m.name, color: m.color })),
    });
    this.state = state;
    this.waiting = true;
    this.waitedMs = 0;
    this.bytesSent = 0;
    this.members.forEach((m, i) => { if (m.bot) this.bots.set(i, createBot(m.bot)); });
    for (const m of this.members) this.welcome(m, state);
  }

  private welcome(m: Member, state: GameState): void {
    const peer = m.peer;
    if (peer === null) return;
    m.possessed = null;
    m.watching = false;
    const snap = makeSnapshot(state, []);
    const encoder = new SnapshotEncoder();
    // Sets the delta baseline to the snapshot sent in full; these bytes are never sent.
    encoder.encodeDelta(snap);
    m.stream = { encoder, last: snap };
    this.sendMsg(peer, {
      t: 'welcome', playerId: this.members.indexOf(m), seed: this.options.seed,
      playerCount: this.members.length, debug: this.options.debug,
    });
    this.sendBytes(peer, encoder.encodeFull(snap));
    m.ready = false;
    if (!this.waiting) this.sendMsg(peer, { t: 'go' });
  }

  private goIfReady(): void {
    if (this.waiting && this.members.every((m) => m.peer === null || m.ready)) this.go();
  }

  private go(): void {
    this.waiting = false;
    for (const m of this.members) if (m.peer !== null) this.sendMsg(m.peer, { t: 'go' });
  }

  private sendLobby(): void {
    for (const receiver of this.members) {
      if (receiver.peer === null) continue;
      this.sendMsg(receiver.peer, {
        t: 'lobby',
        players: this.members.map((m) => ({ name: m.name, color: m.color, you: m === receiver, host: m.peer === this.options.localPeer, bot: m.bot })),
      });
    }
  }

  private memberOf(peer: PeerId): Member | undefined {
    return this.members.find((m) => m.peer === peer);
  }

  private cleanName(name: unknown, index: number): string {
    const clean = typeof name === 'string' ? name.trim().slice(0, MAX_NAME).trim() : '';
    return clean || `Player ${index + 1}`;
  }

  private isFreeColor(color: unknown, self: Member | null): color is number {
    return Number.isInteger(color) && (color as number) >= 0 && (color as number) < BALANCE.maxPlayers
      && !this.members.some((m) => m !== self && m.color === color);
  }

  private lowestFreeColor(): number {
    let color = 0;
    while (this.members.some((m) => m.color === color)) color++;
    return color;
  }
}
