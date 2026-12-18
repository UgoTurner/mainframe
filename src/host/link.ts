import type { PeerId, Transport } from '../net/transport';
import { Host, type HostOptions } from './host';

export type ToWorker = { k: 'init'; options: HostOptions } | { k: 'msg'; from: PeerId; data: Uint8Array } | { k: 'join' | 'leave'; peer: PeerId };
export type FromWorker = { k: 'send'; to: PeerId; data: Uint8Array };
export interface WorkerLike {
  postMessage(m: ToWorker): void;
  onmessage: ((e: { data: FromWorker }) => void) | null;
  // Also fired when a module worker fails to load.
  onerror: ((e: unknown) => void) | null;
  terminate(): void;
}
export interface HostLink extends Transport { onError(cb: (e: unknown) => void): void }
export interface WorkerScope { postMessage(m: FromWorker): void; onmessage: ((e: { data: ToWorker }) => void) | null }

export function runHostIn(scope: WorkerScope): { stop(): void } {
  const messages: Array<(from: PeerId, data: Uint8Array) => void> = [];
  const joins: Array<(peer: PeerId) => void> = [];
  const leaves: Array<(peer: PeerId) => void> = [];
  const transport: Transport = {
    send: (to, data) => scope.postMessage({ k: 'send', to, data }),
    // The host always addresses peers one by one.
    broadcast: () => {},
    onMessage: (cb) => { messages.push(cb); },
    onPeerJoin: (cb) => { joins.push(cb); },
    onPeerLeave: (cb) => { leaves.push(cb); },
    close: () => {},
  };
  let host: Host | null = null;
  scope.onmessage = ({ data: m }) => {
    if (m.k === 'init') {
      if (host) return;
      host = new Host(transport, m.options);
      host.start();
    } else if (m.k === 'msg') for (const h of messages) h(m.from, m.data);
    else for (const h of m.k === 'join' ? joins : leaves) h(m.peer);
  };
  return { stop: () => host?.stop() };
}

export function inlineWorker(): WorkerLike {
  let closed = false;
  let stopHost: (() => void) | null = null;
  const scope: WorkerScope = {
    postMessage: (m) => { queueMicrotask(() => { if (!closed) worker.onmessage?.({ data: m }); }); },
    onmessage: null,
  };
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => { queueMicrotask(() => { if (!closed) scope.onmessage?.({ data: m }); }); },
    terminate: () => { closed = true; stopHost?.(); },
  };
  stopHost = runHostIn(scope).stop;
  return worker;
}

export function createHostLink(worker: WorkerLike, options: HostOptions, network: Transport | null): HostLink {
  const messages: Array<(from: PeerId, data: Uint8Array) => void> = [];
  const errors: Array<(e: unknown) => void> = [];
  const joins: Array<(peer: PeerId) => void> = [];
  const leaves: Array<(peer: PeerId) => void> = [];
  let closed = false;

  worker.onmessage = ({ data }) => {
    if (closed) return;
    if (data.to === options.localPeer) for (const h of messages) h('host', data.data);
    else network?.send(data.to, data.data);
  };
  worker.onerror = (e) => {
    if (closed) return;
    for (const h of errors) h(e);
    close();
  };
  worker.postMessage({ k: 'init', options });
  if (network) {
    network.onMessage((from, data) => worker.postMessage({ k: 'msg', from, data }));
    network.onPeerJoin((peer) => worker.postMessage({ k: 'join', peer }));
    network.onPeerLeave((peer) => worker.postMessage({ k: 'leave', peer }));
  }
  // Asynchronous so that handlers registered right after construction still fire.
  queueMicrotask(() => { if (!closed) for (const h of joins) h('host'); });

  const toWorker = (data: Uint8Array): void => {
    if (!closed) worker.postMessage({ k: 'msg', from: options.localPeer, data });
  };
  function close(): void {
    if (closed) return;
    closed = true;
    worker.terminate();
    network?.close();
    for (const h of leaves) h('host');
  }
  return {
    send: (_to, data) => toWorker(data),
    broadcast: toWorker,
    onMessage: (cb) => { messages.push(cb); },
    onPeerJoin: (cb) => { joins.push(cb); },
    onPeerLeave: (cb) => { leaves.push(cb); },
    onError: (cb) => { errors.push(cb); },
    close,
  };
}
