import type { PeerId, Transport } from './transport';

export interface Impairment { delayMs: number; lossRate: number }

export function impair(inner: Transport, settings: Impairment, random: () => number = Math.random): Transport {
  let closed = false;
  const pass = (fn: () => void): void => {
    if (closed) return;
    if (random() < settings.lossRate) return;
    if (settings.delayMs === 0) fn(); else setTimeout(() => { if (!closed) fn(); }, settings.delayMs);
  };
  return {
    send: (to, data) => pass(() => inner.send(to, data)),
    broadcast: (data) => pass(() => inner.broadcast(data)),
    onMessage: (cb) => inner.onMessage((from: PeerId, data) => pass(() => cb(from, data))),
    onPeerJoin: (cb) => inner.onPeerJoin(cb),
    onPeerLeave: (cb) => inner.onPeerLeave(cb),
    close: () => { closed = true; inner.close(); },
  };
}
