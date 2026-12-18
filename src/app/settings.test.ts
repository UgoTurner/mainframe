import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from './settings';

const KEY = 'mainframe.settings';
const mem = (init: Record<string, string> = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

test('settings fall back to the defaults field by field', () => {
  expect(loadSettings(mem())).toEqual(DEFAULT_SETTINGS);
  expect(loadSettings(mem({ [KEY]: '{oops' }))).toEqual(DEFAULT_SETTINGS);
  expect(loadSettings(mem({ [KEY]: JSON.stringify({ quality: 'ultra', volume: 7, tips: 'no' }) }))).toEqual(DEFAULT_SETTINGS);
  expect(loadSettings(mem({ [KEY]: JSON.stringify({ quality: 'low', volume: 0, tips: false }) }))).toEqual({ quality: 'low', volume: 0, tips: false });
  const store = mem(); saveSettings(store, { quality: 'high', volume: 0.25, tips: false }); expect(loadSettings(store)).toEqual({ quality: 'high', volume: 0.25, tips: false });
});

test('a store that refuses to read or write does not throw', () => {
  const broken = { getItem: (): string | null => { throw new Error('denied'); }, setItem: (): void => { throw new Error('quota'); } };
  expect(loadSettings(broken)).toEqual(DEFAULT_SETTINGS); expect(() => saveSettings(broken, DEFAULT_SETTINGS)).not.toThrow();
});
