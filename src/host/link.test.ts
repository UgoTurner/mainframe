import { expect, test } from 'vitest';
import { Client } from '../client/client';
import { createHub } from '../net/hub';
import { createHostLink, inlineWorker } from './link';

const settle = () => new Promise(r => setTimeout(r, 20));
const options = { seed: 1, debug: false, localPeer: 'local' };

test('the local client and a remote guest play through the host link', async () => {
  const hub = createHub(); const link = createHostLink(inlineWorker(), options, hub.host);
  const a = new Client(link, { name: 'Ugo', color: 0, token: 'ta' }); const b = new Client(hub.connect('b'), { name: 'Léa', color: 1, token: 'tb' }); await settle();
  expect(a.lobby.map(p => p.name)).toEqual(['Ugo', 'Léa']); a.requestStart(); await settle();
  expect([a.stage, b.stage]).toEqual(['playing', 'playing']); expect(b.latest).not.toBeNull();
  link.close(); await settle(); expect(b.stage).toBe('hostLost');
});
test.each([['during the game', true], ['before the lobby, as when the module fails to load', false]])('a worker error %s ends the game for everyone', async (_, started) => {
  const hub = createHub(); const worker = inlineWorker(); const link = createHostLink(worker, options, hub.host); const errors: unknown[] = [];
  const a = new Client(link, { name: 'Ugo', color: 0, token: 'ta' }); const b = new Client(hub.connect('b'), { name: 'Léa', color: 1, token: 'tb' });
  link.onError((e) => { errors.push(e); a.hostFailed(); });
  if (started) { await settle(); a.requestStart(); await settle(); }
  worker.onerror!({ message: 'boom' }); await settle();
  expect(errors).toEqual([{ message: 'boom' }]); expect([a.stage, a.hostError]).toEqual(['hostLost', true]);
  if (started) expect(b.stage).toBe('hostLost');
});
test('without a network the link runs a solo game on its own clock', async () => {
  const link = createHostLink(inlineWorker(), options, null); const a = new Client(link, { name: 'Ugo', color: 0, token: 'ta' }); await settle();
  a.requestStart(); await settle(); expect(a.stage).toBe('playing'); a.ready(); await new Promise(r => setTimeout(r, 250)); expect(a.latest!.tick).toBeGreaterThan(0);
  const tick = a.latest!.tick; link.close(); await new Promise(r => setTimeout(r, 150)); expect(a.latest!.tick).toBe(tick);
});
