export type PeerId = string;
export interface Transport {
  send(to: PeerId, data: Uint8Array): void;
  broadcast(data: Uint8Array): void;
  onMessage(cb: (from: PeerId, data: Uint8Array) => void): void;
  onPeerJoin(cb: (peer: PeerId) => void): void;
  onPeerLeave(cb: (peer: PeerId) => void): void;
  close(): void;
}
