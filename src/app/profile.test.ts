import { expect, test } from 'vitest';
import { loadProfile, makeRoomCode, replayLink, roomLink, safeStore, saveProfile } from './profile';

test('room codes are six unambiguous characters', () => {
  let i = 0; expect(makeRoomCode(() => (i++ % 10) / 10)).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
});
test('the invitation link keeps the debug and net flags and sets the room', () => {
  expect(roomLink('https://x.test/jeu/?debug&net=local&seed=4&solo', 'ABC234')).toBe('https://x.test/jeu/?debug=&net=local&room=ABC234');
  expect(roomLink('https://x.test/?room=OLD234', 'ABC234')).toBe('https://x.test/?room=ABC234');
  expect(replayLink('https://x.test/jeu/?debug&net=local&seed=4&solo', 9)).toBe('https://x.test/jeu/?debug=&net=local&solo=&seed=9');
  expect(replayLink('https://x.test/?solo&seed=4', 9)).toBe('https://x.test/?solo=');
});
test('a stored profile is validated and completed', () => {
  const data = new Map<string, string>(); const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); } };
  const p = loadProfile(store, () => 0.5); expect([p.name, p.color]).toEqual(['Player', 0]); expect(p.token).toMatch(/^[a-z0-9]{16}$/);
  saveProfile(store, { ...p, name: 'Ugo', color: 12 }); const q = loadProfile(store, () => 0.9); expect([q.name, q.color, q.token]).toEqual(['Ugo', 0, p.token]);
  data.set('mainframe.profile', '{oops'); expect(loadProfile(store, () => 0.5).name).toBe('Player');
  const tabStore = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };
  saveProfile(store, { ...p, name: 'Ugo', color: 3 });
  const tabA = tabStore(), tabB = tabStore();
  const a = loadProfile(store, () => 0.1, tabA), b = loadProfile(store, () => 0.7, tabB);
  expect([a.name, b.name]).toEqual(['Ugo', 'Ugo']); expect(a.token).not.toBe(b.token);
  expect(loadProfile(store, () => 0.9, tabA).token).toBe(a.token);
});
test('a storage the browser refuses falls back without throwing', () => {
  const denied = safeStore(() => { throw new Error('SecurityError'); });
  denied.setItem('k', 'v'); expect(denied.getItem('k')).toBe('v');
  expect(loadProfile(denied, () => 0.5, safeStore(() => { throw new Error('SecurityError'); })).name).toBe('Player');
  const broken = safeStore(() => ({ getItem: (): string | null => { throw new Error('denied'); }, setItem: (): void => { throw new Error('quota'); } }));
  expect(() => broken.setItem('k', 'v')).not.toThrow(); expect(broken.getItem('k')).toBeNull();
});
