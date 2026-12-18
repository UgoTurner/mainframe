import { expect, test } from 'vitest';
import { joinBroadcastRoom } from './broadcastRoom';
import { wrapRoom, type RoomLike } from './trysteroRoom';

const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

test('tabs on the same channel find each other, exchange bytes and notice departures', async () => {
  const a = joinBroadcastRoom('T1'), b = joinBroadcastRoom('T1'), other = joinBroadcastRoom('T2'); const log: string[] = []; let aId = '', bId = '';
  a.onPeerJoin(p => { bId = p; log.push('a:join'); }); b.onPeerJoin(p => { aId = p; log.push('b:join'); }); other.onPeerJoin(() => log.push('other:join'));
  a.onMessage((from, d) => log.push(`a<${from === bId}:${d[0]}`)); b.onMessage((from, d) => log.push(`b<${from === aId}:${d[0]}`)); a.onPeerLeave(p => log.push(`a:leave:${p === bId}`));
  await wait(50); b.broadcast(new Uint8Array([1])); await wait(50); a.send(bId, new Uint8Array([2])); a.send('nobody', new Uint8Array([3])); await wait(50); b.close(); await wait(50);
  expect(log.filter(l => l.endsWith('join')).sort()).toEqual(['a:join', 'b:join']);
  expect(log.filter(l => !l.endsWith('join'))).toEqual(['a<true:1', 'b<true:2', 'a:leave:true']);
  a.close(); other.close();
});
test('the trystero adapter maps a room onto a Transport', () => {
  const sent: unknown[] = []; let receive: (d: unknown, ctx: { peerId: string }) => void = () => {}; let joined = (_: { peerId: string }) => {}, left = (_: { peerId: string }) => {}; let closed = false;
  const room: RoomLike = {
    makeAction: () => ({ send: (_d, options) => { sent.push(options?.target); }, onMessage: cb => { receive = cb; } }),
    onPeerJoin: cb => { joined = cb; }, onPeerLeave: cb => { left = cb; }, leave: () => { closed = true; },
  };
  const t = wrapRoom(room); const log: string[] = [];
  t.onMessage((from, d) => log.push(`${from}:${d instanceof Uint8Array}:${d[0]}`)); t.onPeerJoin(p => log.push(`+${p}`)); t.onPeerJoin(p => log.push(`++${p}`)); t.onPeerLeave(p => log.push(`-${p}`));
  joined({ peerId: 'p1' }); receive(new Uint8Array([5]).buffer, { peerId: 'p1' }); receive(new Uint8Array([6]), { peerId: 'p1' }); left({ peerId: 'p1' });
  t.send('p1', new Uint8Array([1])); t.broadcast(new Uint8Array([2])); t.close();
  expect(log).toEqual(['+p1', '++p1', 'p1:true:5', 'p1:true:6', '-p1']); expect(sent).toEqual(['p1', undefined]); expect(closed).toBe(true);
});
