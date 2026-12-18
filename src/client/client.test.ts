import { expect, test, vi } from 'vitest';
import { createHub } from '../net/hub';
import { impair } from '../net/impair';
import { createLoopbackPair } from '../net/loopback';
import { Host } from '../host/host';
import { decode, encode, type ClientMsg, type EntityView, type Snapshot } from '../net/protocol';
import { SNAPSHOT_TAG } from '../net/snapshotCodec';
import type { Transport } from '../net/transport';
import type { SimEvent } from '../sim/types';
import { Client } from './client';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function room(debug = false) {
  const hub = createHub(); const host = new Host(hub.host, { seed: 1, debug, localPeer: 'local' });
  const join = (peer: string, t: Transport = hub.connect(peer)) => new Client(t, { name: peer, color: 0, token: `t-${peer}` });
  return { hub, host, join };
}

test('positions are interpolated between the last two snapshots', () => {
  const c = new Client(createLoopbackPair().client, { name: 'x', color: 0, token: 't' }); const e = { id: 1, kind: 'worker', x: 0, y: 0 } as EntityView;
  c.receiveSnapshotForTest({ tick: 10, entities: [e] } as Snapshot, 1000);
  c.receiveSnapshotForTest({ tick: 12, entities: [{ ...e, x: 2 }, { ...e, id: 2, x: 5 }] } as Snapshot, 1100);
  const out = c.entitiesAt(1150); expect(out.find(r => r.id === 1)!.x).toBeCloseTo(1); expect(out.find(r => r.id === 2)!.x).toBe(5);
});
test('each event is delivered once', async () => {
  const { host, join } = room(true); const client = join('local'); const seen: SimEvent[] = []; client.onEvent(e => seen.push(e));
  await flush(); client.requestStart(); await flush(); client.ready(); await flush();
  client.send({ type: 'debug', action: { type: 'startWave', n: 1 } }); await flush(); host.advance(200); await flush();
  expect(seen.filter(e => e.type === 'waveStart')).toHaveLength(1);
});
test('two clients meet in the lobby, start, and see the same world', async () => {
  const { host, join } = room(); const a = join('local'), b = join('b'); const stages: string[] = []; b.onChange(() => stages.push(b.stage)); await flush();
  expect(b.stage).toBe('lobby'); expect(b.lobby.map(p => p.name)).toEqual(['local', 'b']);
  const films: string[] = []; a.onIntro(() => films.push('a')); b.onIntro(() => films.push('b'));
  b.requestIntro(); await flush(); expect(films).toEqual([]); a.requestIntro(); await flush(); expect(films).toEqual(['b']);
  b.requestStart(); await flush(); expect(b.stage).toBe('lobby'); a.requestStart(); await flush();
  expect([a.stage, b.stage, a.playerId, b.playerId]).toEqual(['playing', 'playing', 0, 1]);
  expect(b.map!.size).toBe(a.map!.size); expect(b.map!.bases).toHaveLength(2); expect(stages).toContain('playing');
  host.advance(100); a.ready(); await flush(); expect([b.started, host.state!.tick]).toEqual([false, 0]);
  b.ready(); await flush(); expect([a.started, b.started]).toEqual([true, true]);
  host.advance(100); await flush(); expect(b.latest!.tick).toBe(2); expect(b.bytesReceived).toBeGreaterThan(0);
});
// Review Focus 2
test('a lost snapshot triggers a resync and the client catches up, even when the resync is lost', async () => {
  let clock = 0; vi.spyOn(performance, 'now').mockImplementation(() => clock);
  const { hub, host, join } = room(); const rolls: number[] = []; const a = join('local');
  const b = join('b', impair(hub.connect('b'), { delayMs: 0, lossRate: 0.5 }, () => rolls.shift() ?? 1));
  await flush(); a.requestStart(); await flush(); a.ready(); b.ready(); await flush(); host.advance(100); await flush();
  rolls.push(0); host.advance(100); await flush(); host.advance(100); await flush();
  expect(b.latest!.tick).toBe(host.state!.tick);
  rolls.push(0); host.advance(100); await flush(); rolls.push(1, 0); host.advance(100); await flush(); // a delta lost, then the resync lost
  host.advance(100); await flush(); expect(b.latest!.tick).toBeLessThan(host.state!.tick);
  clock += 1000; host.advance(100); await flush(); expect(b.latest!.tick).toBe(host.state!.tick);
  vi.restoreAllMocks();
});
test('the client reports a refusal and a lost host', async () => {
  const { hub, join } = room(); const a = join('local'); await flush(); a.requestStart(); await flush();
  const late = join('late'); await flush(); expect([late.stage, late.refusedReason]).toEqual(['refused', 'started']);
  hub.host.close(); await flush(); expect(a.stage).toBe('hostLost');
});
test('a guest whose link to the host drops rejoins when the host peer comes back', async () => {
  const { hub, host, join } = room(); const a = join('local'); const inner = hub.connect('b'); let down = false;
  const joins: ((p: string) => void)[] = [], leaves: ((p: string) => void)[] = [];
  const t: Transport = {
    ...inner, send: (to, d) => { if (!down) inner.send(to, d); }, onMessage: cb => inner.onMessage((f, d) => { if (!down) cb(f, d); }),
    onPeerJoin: cb => { inner.onPeerJoin(cb); joins.push(cb); }, onPeerLeave: cb => { leaves.push(cb); },
  };
  const b = join('b', t); await flush(); a.requestStart(); await flush(); a.ready(); b.ready(); await flush(); host.advance(100); await flush();
  down = true; for (const h of leaves) h('host'); host.advance(200); await flush(); expect(b.stage).toBe('hostLost');
  down = false; for (const h of joins) h('host'); await flush(); expect([b.stage, b.started]).toEqual(['playing', true]);
  host.advance(100); await flush(); expect(b.latest!.tick).toBe(host.state!.tick);
});
test('a guest finds the host among other guests and ignores everything else', () => {
  let deliver: (from: string, d: Uint8Array) => void = () => {}; let peerJoined: (p: string) => void = () => {}; const sent: [string | null, ClientMsg][] = [];
  const t: Transport = {
    send: (to, d) => { sent.push([to, decode<ClientMsg>(d)!]); }, broadcast: d => { sent.push([null, decode<ClientMsg>(d)!]); },
    onMessage: cb => { deliver = cb; }, onPeerJoin: cb => { peerJoined = cb; }, onPeerLeave: () => {}, close: () => {},
  };
  const c = new Client(t, { name: 'x', color: 0, token: 't' }); expect(sent[0]).toEqual([null, { t: 'join', name: 'x', color: 0, token: 't' }]);
  peerJoined('p9'); expect(sent[1]![0]).toBe('p9'); expect(sent[1]![1].t).toBe('join');
  deliver('guest', encode({ t: 'join', name: 'y', color: 1, token: 'u' })); deliver('guest', new Uint8Array([9, 9])); expect(c.stage).toBe('connecting');
  deliver('h', encode({ t: 'lobby', players: [] })); expect(c.stage).toBe('lobby');
  expect(() => deliver('h', new Uint8Array([SNAPSHOT_TAG, 255, 255]))).not.toThrow(); expect(sent[sent.length - 1]).toEqual(['h', { t: 'resync' }]);
  deliver('guest', encode({ t: 'welcome', playerId: 3, seed: 1, playerCount: 4, debug: false })); expect(c.stage).toBe('lobby');
  c.requestStart(); expect(sent[sent.length - 1]).toEqual(['h', { t: 'start' }]);
});
test('possessing another player changes what the client sees and commands, a new welcome gives the seat back', () => {
  let deliver: (from: string, d: Uint8Array) => void = () => {};
  const t: Transport = { send: () => {}, broadcast: () => {}, onMessage: cb => { deliver = cb; }, onPeerJoin: () => {}, onPeerLeave: () => {}, close: () => {} };
  const c = new Client(t, { name: 'x', color: 0, token: 't' }); let changes = 0;
  deliver('h', encode({ t: 'welcome', playerId: 1, seed: 1, playerCount: 2, debug: true })); expect([c.seatId, c.playerId]).toEqual([1, 1]);
  c.onChange(() => changes++); deliver('h', encode({ t: 'possessed', playerId: 0 }));
  expect([c.seatId, c.playerId, changes]).toEqual([1, 0, 1]);
  deliver('h', encode({ t: 'welcome', playerId: 1, seed: 1, playerCount: 2, debug: true })); expect(c.playerId).toBe(1);
});
