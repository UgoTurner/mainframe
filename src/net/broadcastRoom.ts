import type { PeerId, Transport } from './transport';

type Wire =
  | { t: 'hello'; from: PeerId; reply: boolean }
  | { t: 'bye'; from: PeerId }
  | { t: 'data'; from: PeerId; to: PeerId | '*'; data: Uint8Array };

const randomId = (): PeerId => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);

export function joinBroadcastRoom(code: string): Transport {
  const id = randomId();
  const channel = new BroadcastChannel(`mainframe-${code}`);
  const peers = new Set<PeerId>();
  const messages: Array<(from: PeerId, data: Uint8Array) => void> = [];
  const joins: Array<(peer: PeerId) => void> = [];
  const leaves: Array<(peer: PeerId) => void> = [];
  let closed = false;

  const post = (m: Wire): void => { if (!closed) channel.postMessage(m); };
  const addPeer = (peer: PeerId): void => {
    if (peers.has(peer)) return;
    peers.add(peer);
    for (const h of joins) h(peer);
  };

  channel.onmessage = (ev: MessageEvent<Wire>) => {
    const m = ev.data;
    if (closed || m.from === id) return;
    if (m.t === 'hello') {
      addPeer(m.from);
      if (!m.reply) post({ t: 'hello', from: id, reply: true });
    } else if (m.t === 'bye') {
      if (peers.delete(m.from)) for (const h of leaves) h(m.from);
    } else if (m.to === '*' || m.to === id) {
      const copy = new Uint8Array(m.data);
      for (const h of messages) h(m.from, copy);
    }
  };

  const close = (): void => {
    if (closed) return;
    post({ t: 'bye', from: id });
    closed = true;
    channel.close();
  };
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', close);
  }
  post({ t: 'hello', from: id, reply: false });

  return {
    send: (to, data) => post({ t: 'data', from: id, to, data: data.slice() }),
    broadcast: (data) => post({ t: 'data', from: id, to: '*', data: data.slice() }),
    onMessage: (cb) => { messages.push(cb); },
    onPeerJoin: (cb) => { joins.push(cb); },
    onPeerLeave: (cb) => { leaves.push(cb); },
    close,
  };
}
