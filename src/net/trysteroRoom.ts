import { joinRoom } from 'trystero';
import type { PeerId, Transport } from './transport';

// Subset of trystero's Room (v0.27): actions are objects, peer events carry a context.
export interface RoomLike {
  makeAction(name: string): {
    send(data: Uint8Array, options?: { target?: string }): unknown;
    onMessage(cb: (data: unknown, context: { peerId: string }) => unknown): unknown;
  };
  onPeerJoin(cb: (context: { peerId: string }) => unknown): unknown;
  onPeerLeave(cb: (context: { peerId: string }) => unknown): unknown;
  leave(): unknown;
}

const toBytes = (data: unknown): Uint8Array =>
  data instanceof Uint8Array ? data
    : data instanceof ArrayBuffer ? new Uint8Array(data)
      : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
        : new Uint8Array(0);

export function wrapRoom(room: RoomLike): Transport {
  const action = room.makeAction('m');
  const messages: Array<(from: PeerId, data: Uint8Array) => void> = [];
  const joins: Array<(peer: PeerId) => void> = [];
  const leaves: Array<(peer: PeerId) => void> = [];
  action.onMessage((data, { peerId }) => { const bytes = toBytes(data); for (const h of messages) h(peerId, bytes); });
  room.onPeerJoin(({ peerId }) => { for (const h of joins) h(peerId); });
  room.onPeerLeave(({ peerId }) => { for (const h of leaves) h(peerId); });
  // send() returns a promise that may reject once the peer is gone; a lost packet is acceptable here.
  const fire = (data: Uint8Array, target?: string): void => {
    void Promise.resolve(action.send(data.slice(), target === undefined ? undefined : { target })).catch(() => {});
  };
  return {
    send: (to, data) => fire(data, to),
    broadcast: (data) => fire(data),
    onMessage: (cb) => { messages.push(cb); },
    onPeerJoin: (cb) => { joins.push(cb); },
    onPeerLeave: (cb) => { leaves.push(cb); },
    close: () => { void Promise.resolve(room.leave()).catch(() => {}); },
  };
}

export function joinTrysteroRoom(code: string): Transport {
  return wrapRoom(joinRoom({ appId: 'mainframe-rts' }, code) as unknown as RoomLike);
}
