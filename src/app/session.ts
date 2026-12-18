import { Client, type Profile } from '../client/client';
import { createHostLink, inlineWorker, type WorkerLike } from '../host/link';
import { joinBroadcastRoom } from '../net/broadcastRoom';
import { impair, type Impairment } from '../net/impair';
import type { Transport } from '../net/transport';
import { joinTrysteroRoom } from '../net/trysteroRoom';

export type SessionKind = 'solo' | 'host' | 'guest';
export interface SessionOptions { kind: SessionKind; code: string | null; profile: Profile; debug: boolean; seed: number; net: 'trystero' | 'local' }
export interface Session { kind: SessionKind; code: string | null; client: Client; impairment: Impairment; close(): void }

const LOCAL_PEER = 'local';

function createWorker(): WorkerLike {
  try {
    return new Worker(new URL('../host/worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
  } catch {
    return inlineWorker();
  }
}

function joinRoom(code: string | null, net: SessionOptions['net']): Transport {
  if (code === null) throw new Error('A room session needs a code');
  return net === 'local' ? joinBroadcastRoom(code) : joinTrysteroRoom(code);
}

export function openSession(options: SessionOptions): Session {
  const { kind, code, profile, debug, seed, net } = options;
  const impairment: Impairment = { delayMs: 0, lossRate: 0 };

  if (kind === 'guest') {
    const client = new Client(joinRoom(code, net), profile);
    return { kind, code, client, impairment, close: () => client.close() };
  }

  const network = kind === 'host' ? joinRoom(code, net) : null;
  const link = createHostLink(createWorker(), { seed, debug, localPeer: LOCAL_PEER }, network);
  const client = new Client(impair(link, impairment), profile);
  link.onError((e) => {
    console.error('The host worker failed', e);
    client.hostFailed();
  });
  if (kind === 'solo') {
    let startRequested = false;
    client.onChange(() => {
      if (client.stage === 'lobby' && !startRequested) {
        startRequested = true;
        client.requestStart();
      }
    });
  }
  return {
    kind, code, client, impairment,
    close: () => { client.close(); link.close(); },
  };
}
