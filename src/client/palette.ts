export const PLAYER_COLORS: readonly number[] = [0x2f6fe0, 0xd03030, 0x30a040, 0xe0a020, 0x9040c0, 0x20b0b0, 0xe06090, 0x806040, 0xc8e64a, 0xf0f0f0];
export const HUMAN_COLOR = 0xa0442a;
export const NEUTRAL_COLOR = 0x6a6a6a;

export function css(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}
