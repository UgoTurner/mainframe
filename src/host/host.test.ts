import { expect, test, vi } from 'vitest';
import { createHub } from '../net/hub';
import { decode, encode, isSnapshot, type ClientMsg, type HostMsg, type LobbyPlayer, type Snapshot } from '../net/protocol';
import { SnapshotDecoder } from '../net/snapshotCodec';
import { Host } from './host';

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
function room(debug = false) {
  const hub = createHub(); const host = new Host(hub.host, { seed: 1, debug, localPeer: 'local' });
  const peer = (id: string) => {
    const t = hub.connect(id); const got: HostMsg[] = []; const snaps: Uint8Array[] = [];
    t.onMessage((_from, d) => { if (isSnapshot(d)) snaps.push(d); else got.push(decode<HostMsg>(d)!); });
    return { t, got, snaps, say: (m: ClientMsg) => t.send('host', encode(m)), last: () => got[got.length - 1]! };
  };
  return { host, peer };
}
const join = (name: string, color = 0, token = `t-${name}`): ClientMsg => ({ t: 'join', name, color, token });
const GO = { t: 'go' };
const WELCOME_B = { t: 'welcome', playerId: 1, seed: 1, playerCount: 2, debug: false };
async function started(debug = false) {
  const r = room(debug); const a = r.peer('local'), b = r.peer('b'); a.say(join('Ugo')); b.say(join('Léa')); await flush(); a.say({ t: 'start' }); await flush(); a.say({ t: 'ready' }); b.say({ t: 'ready' }); await flush();
  return { ...r, a, b };
}
const lobbyOf = (p: { last(): HostMsg }) => (p.last() as { players: LobbyPlayer[] }).players;
const botWorkers = (host: Host) => [...host.state!.entities.values()].filter(e => e.kind === 'worker' && e.owner === 2);
async function withBot() {
  const r = room(true); const a = r.peer('local'), b = r.peer('b'); a.say(join('Ugo')); b.say(join('Léa')); await flush();
  a.say({ t: 'addBot', profile: 'defender' }); await flush(); a.say({ t: 'start' }); await flush(); a.say({ t: 'ready' }); b.say({ t: 'ready' }); await flush(); return { ...r, a, b };
}

test('the lobby lists players, keeps colours unique and follows arrivals and departures', async () => {
  const { peer } = room(); const a = peer('local'), b = peer('b'); a.say(join('Ugo')); b.say(join('Léa')); await flush();
  expect(b.last()).toEqual({ t: 'lobby', players: [{ name: 'Ugo', color: 0, you: false, host: true, bot: null }, { name: 'Léa', color: 1, you: true, host: false, bot: null }] });
  b.say({ t: 'profile', name: '  Léa la terrible et plus  ', color: 0 }); await flush();
  expect((a.last() as { players: LobbyPlayer[] }).players[1]).toMatchObject({ name: 'Léa la terrible', color: 1 });
  b.t.close(); await flush(); expect(a.last()).toEqual({ t: 'lobby', players: [{ name: 'Ugo', color: 0, you: true, host: true, bot: null }] });
});
test('only the host starts the game, and everyone is welcomed with a full snapshot', async () => {
  const { host, peer } = room(); const a = peer('local'), b = peer('b'); a.say(join('Ugo')); b.say(join('Léa', 3)); await flush();
  b.say({ t: 'start' }); await flush(); expect(host.state).toBeNull();
  a.say({ t: 'start' }); await flush(); expect(b.last()).toEqual(WELCOME_B);
  expect(host.state!.players.map(p => [p.name, p.color])).toEqual([['Ugo', 0], ['Léa', 3]]);
  expect(new SnapshotDecoder().apply(b.snaps[0]!)).toMatchObject({ tick: 0 });
  host.advance(100); a.say({ t: 'ready' }); await flush(); host.advance(100); expect([host.state!.tick, b.last()]).toEqual([0, WELCOME_B]);
  b.say({ t: 'ready' }); await flush(); expect([a.last(), b.last()]).toEqual([GO, GO]);
  host.advance(100); await flush(); expect([a.snaps.length, b.snaps.length]).toEqual([2, 2]);
});
test('the start does not wait for a player who left or who stays silent too long', async () => {
  const left = room(); const a = left.peer('local'), b = left.peer('b'); a.say(join('Ugo')); b.say(join('Léa')); await flush();
  a.say({ t: 'start' }); await flush(); a.say({ t: 'ready' }); b.t.close(); await flush(); expect(a.last()).toEqual(GO);
  const slow = room(); const c = slow.peer('local'), d = slow.peer('d'); c.say(join('Ugo')); d.say(join('Léa')); await flush();
  c.say({ t: 'start' }); await flush(); slow.host.advance(9_000); expect(slow.host.state!.tick).toBe(0);
  slow.host.advance(1_000); await flush(); expect(d.last()).toEqual(GO); slow.host.advance(100); expect(slow.host.state!.tick).toBe(2);
});
// Review Focus 3
test('a full room and a running game refuse newcomers', async () => {
  const { peer } = room(); const ps = Array.from({ length: 11 }, (_, i) => peer(i === 0 ? 'local' : `p${i}`)); ps.forEach((p, i) => p.say(join(`J${i}`))); await flush();
  expect(ps[10]!.last()).toEqual({ t: 'refused', reason: 'full' }); expect((ps[0]!.last() as { players: LobbyPlayer[] }).players.map(p => p.color)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  ps[0]!.say({ t: 'start' }); await flush(); const late = peer('late'); late.say(join('Tard')); await flush();
  expect(late.last()).toEqual({ t: 'refused', reason: 'started' });
});
// Review Focus 1
test('a player who reconnects with the same token gets their base back', async () => {
  const { host, peer, b } = await started(); host.advance(500); b.t.close(); await flush(); host.advance(500);
  const b2 = peer('b2'); b2.say(join('Léa', 0, 't-Léa')); await flush(); expect(b2.got).toEqual([WELCOME_B, GO]);
  const snap = new SnapshotDecoder().apply(b2.snaps[0]!) as Snapshot; expect(snap.tick).toBe(host.state!.tick);
  const w = snap.entities.find(e => e.kind === 'worker' && e.owner === 1)!;
  b2.say({ t: 'cmd', cmd: { type: 'move', ids: [w.id], x: w.x + 5, y: w.y } }); await flush(); host.advance(1000);
  expect(Math.hypot(host.state!.entities.get(w.id)!.x - w.x, host.state!.entities.get(w.id)!.y - w.y)).toBeGreaterThan(1);
});
test('resync, debug controls and stats', async () => {
  const { host, a, b } = await started(true);
  b.say({ t: 'ctl', speed: 4 }); await flush(); expect(host.speed).toBe(1);
  a.say({ t: 'ctl', speed: 4 }); await flush(); host.advance(50); expect(host.state!.tick).toBe(4);
  a.say({ t: 'ctl', paused: true }); await flush(); host.advance(500); expect(host.state!.tick).toBe(4);
  a.say({ t: 'ctl', step: true }); await flush(); expect(host.state!.tick).toBe(5);
  const before = b.snaps.length; b.say({ t: 'resync' }); await flush(); expect(b.snaps.length).toBe(before + 1);
  expect(new SnapshotDecoder().apply(b.snaps[b.snaps.length - 1]!)).toMatchObject({ tick: 5 });
  a.say({ t: 'ctl', paused: false, speed: 1 }); await flush(); for (let i = 0; i < 25; i++) host.advance(50); await flush();
  const stats = a.got.filter(m => m.t === 'stats').pop() as Extract<HostMsg, { t: 'stats' }>;
  expect(stats.bytesPerSecond).toBeGreaterThan(0); expect(b.got.some(m => m.t === 'stats')).toBe(false);
});
test('a long stall is not replayed', async () => {
  const { host } = await started(); host.advance(60_000); expect(host.state!.tick).toBe(20); host.advance(50); expect(host.state!.tick).toBe(21);
});

test('the host fills a debug lobby with bots, and they play', async () => {
  const { host, peer } = room(true); const a = peer('local'), b = peer('b'); a.say(join('Ugo')); b.say(join('Léa')); await flush();
  b.say({ t: 'addBot', profile: 'defender' }); await flush(); expect(lobbyOf(a)).toHaveLength(2);
  a.say({ t: 'addBot', profile: 'defender' }); a.say({ t: 'addBot', profile: 'passive' }); await flush();
  expect(lobbyOf(b).map(p => [p.name, p.bot, p.color])).toEqual([['Ugo', null, 0], ['Léa', null, 1], ['Bot 1', 'defender', 2], ['Bot 2', 'passive', 3]]);
  a.say({ t: 'removeBot', name: 'Léa' }); a.say({ t: 'removeBot', name: 'Bot 2' }); await flush(); expect(lobbyOf(a).map(p => p.name)).toEqual(['Ugo', 'Léa', 'Bot 1']);
  a.say({ t: 'start' }); await flush(); a.say({ t: 'ready' }); b.say({ t: 'ready' }); await flush(); expect(host.state!.players).toHaveLength(3);
  for (let i = 0; i < 40; i++) host.advance(50); expect(botWorkers(host).some(w => w.order !== null)).toBe(true);
});
test('bots are refused outside debug rooms, and a full room takes no more', async () => {
  const plain = room(false); const a = plain.peer('local'); a.say(join('Ugo')); a.say({ t: 'addBot', profile: 'passive' }); await flush(); expect(lobbyOf(a)).toHaveLength(1);
  const dbg = room(true); const h = dbg.peer('local'); h.say(join('Ugo')); for (let i = 0; i < 12; i++) h.say({ t: 'addBot', profile: 'passive' }); await flush(); expect(lobbyOf(h)).toHaveLength(10);
});
// Review Focus 4
test('a player takes control of a bot, which stops thinking until released or until the player reconnects', async () => {
  const { host, peer, a, b } = await withBot(); const idle = () => { for (const w of botWorkers(host)) { w.order = null; w.path = null; } };
  a.say({ t: 'possess', playerId: 2 }); await flush(); expect(a.last()).toEqual({ t: 'possessed', playerId: 2 });
  idle(); for (let i = 0; i < 40; i++) host.advance(50); expect(botWorkers(host).every(w => w.order === null)).toBe(true);
  const w = botWorkers(host)[0]!; a.say({ t: 'cmd', cmd: { type: 'move', ids: [w.id], x: w.x + 4, y: w.y } }); await flush(); host.advance(50); expect(w.order?.type).toBe('move');
  a.say({ t: 'possess', playerId: null }); await flush(); expect(a.last()).toEqual({ t: 'possessed', playerId: 0 });
  idle(); for (let i = 0; i < 40; i++) host.advance(50); expect(botWorkers(host).some(x => x.order !== null)).toBe(true);
  b.say({ t: 'possess', playerId: 2 }); await flush(); b.t.close(); await flush();
  const b2 = peer('b2'); b2.say(join('Léa', 0, 't-Léa')); await flush(); expect(b2.got[0]).toMatchObject({ t: 'welcome', playerId: 1 });
  idle(); for (let i = 0; i < 40; i++) host.advance(50); expect(botWorkers(host).some(x => x.order !== null)).toBe(true);
  const plain = await started(false); plain.a.say({ t: 'possess', playerId: 1 }); await flush(); expect(plain.a.got.some(m => m.t === 'possessed')).toBe(false);
});
test('a watching debug member gets a debugView every 10 ticks, the field only once; a plain host never sends one', async () => {
  const { host, a } = await started(true); a.say({ t: 'watch', on: true }); await flush();
  for (let i = 0; i < 20; i++) host.advance(50); await flush();
  const views = a.got.filter(m => m.t === 'debugView') as Extract<HostMsg, { t: 'debugView' }>[];
  expect(views).toHaveLength(2); expect(views[0]!.field).not.toBeNull(); expect(views[1]!.field).toBeNull();
  const plain = await started(false); plain.a.say({ t: 'watch', on: true }); await flush();
  for (let i = 0; i < 20; i++) plain.host.advance(50); await flush(); expect(plain.a.got.some(m => m.t === 'debugView')).toBe(false);
});

test('a step that throws does not end the match', async () => {
  const { host } = await started(); const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const get = host.state!.entities.get; let thrown = false;
  host.state!.entities.get = function (this: Map<number, unknown>, id: number) { if (!thrown) { thrown = true; throw new Error('boom'); } return get.call(this, id); } as typeof get;
  expect(() => host.advance(100)).not.toThrow(); expect(thrown).toBe(true); expect(host.state!.tick).toBe(2);
  host.advance(100); expect(host.state!.tick).toBe(4); errors.mockRestore();
});
test('a malformed command from a guest does not stop the game', async () => {
  const { host, b } = await started(); const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const m of [{ t: 'cmd' }, { t: 'cmd', cmd: null }, { t: 'cmd', cmd: { type: 'move', ids: 7 } }]) b.say(m as unknown as ClientMsg);
  b.t.send('host', new Uint8Array([1])); b.t.send('host', new TextEncoder().encode('not json')); await flush();
  expect(() => host.advance(1000)).not.toThrow(); expect(host.state!.tick).toBe(20); errors.mockRestore();
});
