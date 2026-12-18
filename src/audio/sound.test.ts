import { expect, test, vi } from 'vitest';
import type { SoundName } from '../app/cues';
import { createWebAudioOut, SoundBoard } from './sound';

const recorder = () => { const played: [SoundName, number, number][] = []; return { played, out: { play: (n: SoundName, g: number, p: number) => { played.push([n, g, p]); } } }; };
test('a sound fades with distance and pans with its side', () => {
  const r = recorder(); const b = new SoundBoard(r.out); b.volume = 0.5; b.setListener(100, 100);
  b.cue('explosion', { x: 100, y: 100 }, 0); b.cue('collapse', { x: 130, y: 100 }, 0); b.cue('horn', null, 0); b.cue('cannon', { x: 100, y: 170 }, 0);
  expect(r.played).toEqual([['explosion', 0.5, 0], ['collapse', 0.25, 0.75], ['horn', 0.5, 0]]);
});
test('fifty shots in one tick play once, and a muted board plays nothing', () => {
  const r = recorder(); const b = new SoundBoard(r.out); b.volume = 1; b.setListener(0, 0);
  for (let i = 0; i < 50; i++) b.cue('shot', { x: 1, y: 1 }, 1000); b.cue('shot', { x: 1, y: 1 }, 1030); b.cue('shot', { x: 1, y: 1 }, 1061);
  expect(r.played).toHaveLength(2);
  b.volume = 0; b.cue('horn', null, 5000); expect(r.played).toHaveLength(2);
});
test('without an audio context, playing is a silent no-op', () => {
  expect(typeof AudioContext).toBe('undefined'); const out = createWebAudioOut();
  expect(() => { out.play('shot', 1, 0); out.play('horn', 1, 0); }).not.toThrow();
});
test('a suspended context schedules nothing, and the master goes through a limiter', () => {
  const created: string[] = [];
  const node = (kind: string): unknown => new Proxy({ kind }, {
    get: (target, key) => key === 'kind' ? target.kind : key === 'connect' ? (next: unknown) => { created.push(`${target.kind}>${(next as { kind: string }).kind}`); return next; }
      : typeof key === 'string' && /^(start|stop)$/.test(key) ? () => undefined
      : { value: 0, setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined, exponentialRampToValueAtTime: () => undefined },
  });
  class FakeContext {
    state = 'suspended'; currentTime = 0; sampleRate = 8; destination = node('destination');
    resume = async (): Promise<void> => undefined;
    createBuffer = () => ({ getChannelData: () => new Float32Array(16) });
    createGain = () => node('gain'); createStereoPanner = () => node('panner'); createDynamicsCompressor = () => node('limiter');
    createOscillator = () => { created.push('oscillator'); return node('oscillator'); };
    createBufferSource = () => node('source'); createBiquadFilter = () => node('filter');
  }
  vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined });
  let ctx: FakeContext | null = null;
  vi.stubGlobal('AudioContext', class extends FakeContext { constructor() { super(); ctx = this; } });
  try {
    const out = createWebAudioOut(); out.play('horn', 1, 0);
    expect(created).toEqual(['gain>limiter', 'limiter>destination']);
    ctx!.state = 'running'; out.play('horn', 1, 0);
    expect(created.filter((c) => c === 'oscillator')).toHaveLength(2);
  } finally { vi.unstubAllGlobals(); }
});
