import { createHub } from './hub';
import type { Transport } from './transport';

export function createLoopbackPair(): { host: Transport; client: Transport } {
  const hub = createHub();
  return { host: hub.host, client: hub.connect('local') };
}
