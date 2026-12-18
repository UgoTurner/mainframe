import type { PeerId, Transport } from './transport';

export interface Hub { host: Transport; connect(peer: PeerId): Transport }

interface Endpoint {
  id: PeerId;
  closed: boolean;
  messages: Array<(from: PeerId, data: Uint8Array) => void>;
  joins: Array<(peer: PeerId) => void>;
  leaves: Array<(peer: PeerId) => void>;
}

const newEndpoint = (id: PeerId): Endpoint => ({ id, closed: false, messages: [], joins: [], leaves: [] });

export function createHub(): Hub {
  const hostEp = newEndpoint('host');
  const clients = new Map<PeerId, Endpoint>();

  const deliver = (from: Endpoint, to: Endpoint, data: Uint8Array): void => {
    if (from.closed) return;
    const copy = data.slice();
    queueMicrotask(() => { if (!to.closed) for (const h of to.messages) h(from.id, copy); });
  };
  const notify = (to: Endpoint, kind: 'joins' | 'leaves', peer: PeerId): void => {
    queueMicrotask(() => { if (!to.closed) for (const h of to[kind]) h(peer); });
  };
  const api = (ep: Endpoint, targets: (to: PeerId) => Endpoint[], close: () => void): Transport => ({
    send: (to, data) => { for (const t of targets(to)) deliver(ep, t, data); },
    broadcast: (data) => { for (const t of targets('*')) deliver(ep, t, data); },
    onMessage: (cb) => { ep.messages.push(cb); },
    onPeerJoin: (cb) => { ep.joins.push(cb); },
    onPeerLeave: (cb) => { ep.leaves.push(cb); },
    close,
  });

  const host = api(
    hostEp,
    (to) => (to === '*' ? [...clients.values()] : clients.has(to) ? [clients.get(to)!] : []),
    () => {
      if (hostEp.closed) return;
      for (const c of clients.values()) notify(c, 'leaves', 'host');
      hostEp.closed = true;
    },
  );

  return {
    host,
    connect(peer) {
      const ep = newEndpoint(peer);
      clients.set(peer, ep);
      notify(hostEp, 'joins', peer);
      notify(ep, 'joins', 'host');
      return api(
        ep,
        (to) => (to === '*' || to === 'host' ? [hostEp] : []),
        () => {
          if (ep.closed) return;
          ep.closed = true;
          clients.delete(peer);
          notify(hostEp, 'leaves', peer);
        },
      );
    },
  };
}
