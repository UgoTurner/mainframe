import type { Profile } from '../client/client';
import { PLAYER_COLORS } from '../client/palette';

export interface KeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void }

const PROFILE_KEY = 'mainframe.profile';
const TOKEN_KEY = 'mainframe.token';
const DEFAULT_NAME = 'Player';
export const MAX_NAME_LENGTH = 16;
const TOKEN_LENGTH = 16;
const TOKEN_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 6;
const KEPT_PARAMS = ['debug', 'net'];

function memoryStore(): KeyValueStore {
  const data = new Map<string, string>();
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
}

// A browser that refuses storage throws on merely reading the `localStorage` global, then on every call.
export function safeStore(open: () => KeyValueStore): KeyValueStore {
  let store: KeyValueStore;
  try {
    store = open();
  } catch {
    return memoryStore();
  }
  return {
    getItem: (key) => { try { return store.getItem(key); } catch { return null; } },
    setItem: (key, value) => { try { store.setItem(key, value); } catch { /* full or denied store: keep playing */ } },
  };
}

const pick = (chars: string, length: number, random: () => number): string => {
  let out = '';
  for (let i = 0; i < length; i++) out += chars[Math.floor(random() * chars.length) % chars.length];
  return out;
};

const parse = (raw: string | null): Record<string, unknown> => {
  if (raw === null) return {};
  try {
    const value: unknown = JSON.parse(raw);
    return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
};

// The token identifies a seat in a game, so each tab needs its own: give a per-tab store (sessionStorage) as tokenStore.
export function loadProfile(store: KeyValueStore, random: () => number, tokenStore: KeyValueStore = store): Profile {
  const stored = parse(store.getItem(PROFILE_KEY));
  const name = typeof stored.name === 'string' && stored.name.trim() !== '' ? stored.name.trim().slice(0, MAX_NAME_LENGTH) : DEFAULT_NAME;
  const color = Number.isInteger(stored.color) && (stored.color as number) >= 0 && (stored.color as number) < PLAYER_COLORS.length ? stored.color as number : 0;
  const storedToken = tokenStore.getItem(TOKEN_KEY);
  const validToken = storedToken !== null && new RegExp(`^[a-z0-9]{${TOKEN_LENGTH}}$`).test(storedToken);
  const token = validToken ? storedToken : pick(TOKEN_CHARS, TOKEN_LENGTH, random);
  if (!validToken) tokenStore.setItem(TOKEN_KEY, token);
  return { name, color, token };
}

export function saveProfile(store: KeyValueStore, profile: Profile, tokenStore: KeyValueStore = store): void {
  store.setItem(PROFILE_KEY, JSON.stringify({ name: profile.name, color: profile.color }));
  tokenStore.setItem(TOKEN_KEY, profile.token);
}

export function makeRoomCode(random: () => number): string {
  return pick(ROOM_CHARS, ROOM_CODE_LENGTH, random);
}

function linkWith(currentUrl: string, extra: Record<string, string>): string {
  const url = new URL(currentUrl);
  const params = new URLSearchParams();
  for (const key of KEPT_PARAMS) {
    const value = url.searchParams.get(key);
    if (value !== null) params.set(key, value);
  }
  for (const [key, value] of Object.entries(extra)) params.set(key, value);
  const query = params.toString();
  return `${url.origin}${url.pathname}${query === '' ? '' : `?${query}`}`;
}

export function roomLink(currentUrl: string, code: string): string {
  return linkWith(currentUrl, { room: code });
}

export function homeLink(currentUrl: string): string {
  return linkWith(currentUrl, {});
}

// The seed is only honoured in debug, so it is only written there.
export function replayLink(currentUrl: string, seed: number): string {
  const debug = new URL(currentUrl).searchParams.has('debug');
  return linkWith(currentUrl, debug ? { solo: '', seed: String(seed) } : { solo: '' });
}
