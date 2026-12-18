import { expect, test } from 'vitest';
import { spawnEntity } from '../sim/state';
import { step } from '../sim/step';
import { all, newGame, players, run } from '../sim/testkit';
import { HUMANS, NEUTRAL, type GameState, type SimEvent } from '../sim/types';
import { makeSnapshot, type Snapshot } from './protocol';
import { SNAPSHOT_TAG, SnapshotDecoder, SnapshotEncoder } from './snapshotCodec';

function expectSame(a: Snapshot, b: Snapshot): void {
  expect(a.tick).toBe(b.tick); expect(a.phase).toBe(b.phase); expect(a.phaseEndsTick).toBe(b.phaseEndsTick);
  expect(a.waveNumber).toBe(b.waveNumber); expect(a.stormActive).toBe(b.stormActive);
  expect(a.unplugging).toEqual(b.unplugging); expect(a.outcome).toEqual(b.outcome);
  expect(a.nextWaveDirs).toHaveLength(b.nextWaveDirs.length);
  a.nextWaveDirs.forEach((d, i) => expect(Math.abs(d - b.nextWaveDirs[i]!)).toBeLessThanOrEqual(0.001));
  const floored = (s: Snapshot) => s.players.map(p => ({ ...p, electricity: Math.floor(p.electricity), materials: Math.floor(p.materials) }));
  expect(floored(a)).toEqual(floored(b));
  const byId = (s: Snapshot) => new Map(s.entities.map(e => [e.id, e]));
  const ea = byId(a), eb = byId(b);
  expect([...ea.keys()].sort((x, y) => x - y)).toEqual([...eb.keys()].sort((x, y) => x - y));
  for (const [id, x] of ea) {
    const y = eb.get(id)!;
    expect({ kind: x.kind, owner: x.owner, maxHp: x.maxHp, loop: x.loop, queueLength: x.queueLength, queueKind: x.queueKind, orderType: x.orderType })
      .toEqual({ kind: y.kind, owner: y.owner, maxHp: y.maxHp, loop: y.loop, queueLength: y.queueLength, queueKind: y.queueKind, orderType: y.orderType });
    expect(Math.abs(x.x - y.x)).toBeLessThanOrEqual(0.01); expect(Math.abs(x.y - y.y)).toBeLessThanOrEqual(0.01);
    expect(Math.abs(x.hp - y.hp)).toBeLessThanOrEqual(1); expect(Math.abs(x.amount - y.amount)).toBeLessThanOrEqual(1);
    expect(Math.abs(x.buildProgress - y.buildProgress)).toBeLessThanOrEqual(0.005);
    expect(Math.abs(x.queueProgress - y.queueProgress)).toBeLessThanOrEqual(0.005);
  }
}

const snapOf = (s: GameState, events: SimEvent[] = []) => makeSnapshot(s, events);

test('a full snapshot then deltas reproduce the host state and deliver each event once', () => {
  const s = newGame({ debug: true, players: players(2) }); const enc = new SnapshotEncoder(), dec = new SnapshotDecoder();
  expectSame(dec.apply(enc.encodeFull(snapOf(s))) as Snapshot, snapOf(s));
  s.players[0]!.research = 5;
  step(s, [{ playerId: 0, cmd: { type: 'debug', action: { type: 'startWave', n: 2 } } }]);
  let pending: SimEvent[] = [...s.events]; const sent: SimEvent[] = [], got: SimEvent[] = [];
  for (let i = 0; i < 400; i++) {
    step(s); pending.push(...s.events); if (s.tick % 2 !== 0) continue;
    const snap = snapOf(s, pending); sent.push(...pending); pending = [];
    const out = dec.apply(enc.encodeDelta(snap)) as Snapshot; expectSame(out, snap); got.push(...out.events);
  }
  expect(got.map(e => e.type)).toEqual(sent.map(e => e.type)); expect(got.filter(e => e.type === 'shot')).toEqual(sent.filter(e => e.type === 'shot'));
  expect(got.some(e => e.type === 'waveStart')).toBe(true);
});
test('the final wave events survive a round trip', () => {
  const s = newGame(); const enc = new SnapshotEncoder(), dec = new SnapshotDecoder(); dec.apply(enc.encodeFull(snapOf(s)));
  const events: SimEvent[] = [{ type: 'finalStart' }, { type: 'overrun' }];
  expect((dec.apply(enc.encodeDelta(snapOf(s, events))) as Snapshot).events).toEqual(events);
});
test('a quiet map costs almost nothing and a full map stays within budget', () => {
  const s = newGame({ players: players(10) }); const enc = new SnapshotEncoder(); enc.encodeDelta(snapOf(s));
  expect(enc.encodeDelta(snapOf(s)).length).toBeLessThan(200);
  for (let i = 0; i < 700; i++) spawnEntity(s, i % 2 ? 'pillard' : 'soldier', i % 2 ? HUMANS : i % 10, 100 + (i % 50), 100 + Math.floor(i / 50));
  enc.encodeDelta(snapOf(s)); for (const e of s.entities.values()) if (e.kind === 'pillard' || e.kind === 'soldier') e.x += 0.25;
  expect(enc.encodeDelta(snapOf(s)).length).toBeLessThan(7500);
});
// Review Focus 2
test('a missed delta is reported, a repeated one ignored, and a full snapshot recovers', () => {
  const s = newGame(); const enc = new SnapshotEncoder(), dec = new SnapshotDecoder();
  expect(dec.apply(enc.encodeDelta(snapOf(s)))).toBe('gap');
  dec.apply(enc.encodeFull(snapOf(s))); run(s, 2); const d = enc.encodeDelta(snapOf(s)); expect(d[0]).toBe(SNAPSHOT_TAG);
  expect(dec.apply(d)).not.toBe('gap'); expect(dec.apply(d)).toBe('stale');
  run(s, 2); enc.encodeDelta(snapOf(s)); run(s, 2); expect(dec.apply(enc.encodeDelta(snapOf(s)))).toBe('gap');
  expectSame(dec.apply(enc.encodeFull(snapOf(s))) as Snapshot, snapOf(s));
});

test('the new kinds survive the codec', () => {
  const s = newGame(); const kinds = ['workshop', 'saboteur', 'heavy', 'buggy', 'belier', 'pipeline', 'pipewelder'] as const;
  kinds.forEach((k, i) => spawnEntity(s, k, k === 'buggy' || k === 'belier' ? HUMANS : 0, 60 + 4 * i, 50));
  if (!all(s, 'mothership').length) spawnEntity(s, 'mothership', NEUTRAL, 40, 20);
  const out = new SnapshotDecoder().apply(new SnapshotEncoder().encodeFull(snapOf(s))) as Snapshot;
  for (const k of [...kinds, 'mothership' as const]) expect(out.entities.filter(e => e.kind === k)).toHaveLength(1);
});

// Review Focus 3
test('pipe figures, race events and an upload outcome survive full and delta snapshots', () => {
  const s = newGame({ players: players(2) }); const enc = new SnapshotEncoder(), dec = new SnapshotDecoder();
  dec.apply(enc.encodeFull(snapOf(s)));
  Object.assign(s.players[1]!, { pipeLinked: 12, pipeTotal: 15, pipeGap: 40, pipeCut: true });
  s.outcome = { winner: 1, uploaded: true };
  const events: SimEvent[] = [{ type: 'pipelineCut', playerId: 1 }, { type: 'uploaded', playerId: 1 }];
  const delta = dec.apply(enc.encodeDelta(snapOf(s, events))) as Snapshot;
  expectSame(delta, snapOf(s)); expect(delta.events).toEqual(events);
  expectSame(new SnapshotDecoder().apply(enc.encodeFull(snapOf(s))) as Snapshot, snapOf(s));
});
