import { expect, test, vi } from 'vitest';
import { newGame } from '../sim/testkit';
import { decode, encode, isSnapshot, makeSnapshot, type ClientMsg, type HostMsg } from './protocol';
import { SnapshotEncoder } from './snapshotCodec';
import { createLoopbackPair } from './loopback';
import { createHub } from './hub';
import { impair } from './impair';

test('messages survive an encode/decode round trip, and anything else decodes to null', () => {
  const msgs: (ClientMsg | HostMsg)[] = [
    { t: 'cmd', cmd: { type: 'move', ids: [1, 2], x: 3.5, y: 4 } },
    { t: 'join', name: 'Léa', color: 3, token: 'abc' },
    { t: 'lobby', players: [{ name: 'Ugo', color: 0, you: true, host: true, bot: null }] },
    { t: 'stats', stepMs: 0.5, bytesPerSecond: 1200, speed: 2, paused: false },
  ];
  for (const m of msgs) { expect(decode(encode(m))).toEqual(m); expect(isSnapshot(encode(m))).toBe(false); }
  const text = (s: string) => new Uint8Array([0, ...new TextEncoder().encode(s)]);
  for (const bad of [new Uint8Array([]), new Uint8Array([9, 9]), text('{'), text('[1]'), text('{"t":3}'), text('null')]) expect(decode(bad)).toBeNull();
  expect(isSnapshot(new SnapshotEncoder().encodeFull(makeSnapshot(newGame(), [])))).toBe(true);
});
test('a snapshot carries what the client needs', () => {
  const s = newGame(); const snap = makeSnapshot(s, [{ type: 'waveStart', n: 1 }]);
  expect(snap.entities).toHaveLength(s.entities.size); expect(snap.players[0]!.materials).toBe(100); expect(snap.events).toHaveLength(1);
});
test('loopback delivers both ways, asynchronously, with copied bytes', async () => {
  const { host, client } = createLoopbackPair(); const got: string[] = [];
  host.onMessage((from, d) => got.push(`h:${from}:${d[0]}`)); client.onMessage((from, d) => got.push(`c:${from}:${d[0]}`));
  const buf = new Uint8Array([7]); client.send('host', buf); buf[0] = 9; host.broadcast(new Uint8Array([8]));
  expect(got).toEqual([]); await Promise.resolve(); await Promise.resolve();
  expect(got.sort()).toEqual(['c:host:8', 'h:local:7']);
});

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const b1 = (n: number) => new Uint8Array([n]);

test('the hub is a star, and it announces arrivals and departures', async () => {
  const hub = createHub(); const log: string[] = [];
  hub.host.onMessage((from, d) => log.push(`host<${from}:${d[0]}`)); hub.host.onPeerJoin(p => log.push(`join:${p}`)); hub.host.onPeerLeave(p => log.push(`leave:${p}`));
  const a = hub.connect('a'), b = hub.connect('b');
  a.onMessage((from, d) => log.push(`a<${from}:${d[0]}`)); b.onMessage((from, d) => log.push(`b<${from}:${d[0]}`)); b.onPeerLeave(p => log.push(`b-leave:${p}`));
  a.broadcast(b1(1)); hub.host.send('b', b1(2)); hub.host.broadcast(b1(3)); await flush();
  expect([...log].sort()).toEqual(['a<host:3', 'b<host:2', 'b<host:3', 'host<a:1', 'join:a', 'join:b']);
  log.length = 0; a.close(); a.broadcast(b1(4)); hub.host.send('a', b1(5)); await flush(); expect(log).toEqual(['leave:a']);
  hub.host.close(); await flush(); expect(log).toContain('b-leave:host');
});
test('impairment delays and drops both ways and is transparent at zero', async () => {
  vi.useFakeTimers(); const hub = createHub(); const settings = { delayMs: 0, lossRate: 0 }; let roll = 1;
  const c = impair(hub.connect('c'), settings, () => roll); const got: number[] = [], atHost: number[] = [];
  c.onMessage((_f, d) => got.push(d[0]!)); hub.host.onMessage((_f, d) => atHost.push(d[0]!));
  hub.host.send('c', b1(1)); await vi.advanceTimersByTimeAsync(0); expect(got).toEqual([1]);
  settings.delayMs = 200; hub.host.send('c', b1(2)); c.broadcast(b1(3)); await vi.advanceTimersByTimeAsync(199); expect([got, atHost]).toEqual([[1], []]);
  await vi.advanceTimersByTimeAsync(2); expect([got, atHost]).toEqual([[1, 2], [3]]);
  settings.lossRate = 0.5; roll = 0.4; hub.host.send('c', b1(4)); c.broadcast(b1(5)); await vi.advanceTimersByTimeAsync(500); expect([got, atHost]).toEqual([[1, 2], [3]]);
  settings.lossRate = 0; hub.host.send('c', b1(6)); c.broadcast(b1(7)); await vi.advanceTimersByTimeAsync(0); c.close(); await vi.advanceTimersByTimeAsync(300); expect([got, atHost]).toEqual([[1, 2], [3]]);
  vi.useRealTimers();
});
