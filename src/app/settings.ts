import type { QualityLevel } from '../render/quality';
import type { KeyValueStore } from './profile';

export interface Settings { quality: QualityLevel | 'auto'; volume: number; tips: boolean }
export const DEFAULT_SETTINGS: Settings = { quality: 'auto', volume: 0.6, tips: true };

const SETTINGS_KEY = 'mainframe.settings';
const QUALITIES: readonly unknown[] = ['auto', 'low', 'medium', 'high'];

export function loadSettings(store: KeyValueStore): Settings {
  let stored: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(store.getItem(SETTINGS_KEY) ?? 'null');
    if (typeof value === 'object' && value !== null) stored = value as Record<string, unknown>;
  } catch {
    // unreadable store or corrupt JSON: use the defaults
  }
  const { quality, volume, tips } = stored;
  return {
    quality: QUALITIES.includes(quality) ? quality as Settings['quality'] : DEFAULT_SETTINGS.quality,
    volume: typeof volume === 'number' && volume >= 0 && volume <= 1 ? volume : DEFAULT_SETTINGS.volume,
    tips: typeof tips === 'boolean' ? tips : DEFAULT_SETTINGS.tips,
  };
}

export function saveSettings(store: KeyValueStore, settings: Settings): void {
  try {
    store.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // a full or denied store must not break the game
  }
}
