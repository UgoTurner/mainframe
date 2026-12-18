import { expect, test } from 'vitest';
import { BALANCE } from '../sim/balance';
import { main } from './cli';

const ONE = ['--only', 'passive-falls-in-wave-2', '--seeds', '1'];

test('plays only the named target and exits 0 or 1', () => {
  const r = main(ONE);
  expect([0, 1]).toContain(r.exitCode);
  expect(r.text).toContain('passive-falls-in-wave-2');
  expect(r.text).not.toContain('novice-reaches-wave-5');
  expect(r.text).toContain('solo-passive');
  expect(r.text).not.toContain('solo-novice');
});

test('a bad --set exits 2, plays nothing and leaves BALANCE untouched', () => {
  const hp = BALANCE.kinds.pillard.hp;
  const r = main([...ONE, '--set', 'kinds.pillard.hp=1', '--set', 'nope=1']);
  expect(r.exitCode).toBe(2);
  expect(r.text).toContain('nope');
  expect(BALANCE.kinds.pillard.hp).toBe(hp);
});

test('a valid --set is undone after the run', () => {
  const hp = BALANCE.kinds.pillard.hp;
  main([...ONE, '--set', 'kinds.pillard.hp=1']);
  expect(BALANCE.kinds.pillard.hp).toBe(hp);
});

test.each([[['--bogus']], [['--only', 'unknown']], [['--seeds', 'x']], [['--seeds']]])('%j exits 2', argv => {
  expect(main(argv).exitCode).toBe(2);
});

test('--seeds 2-4 plays seeds 2, 3, 4', () => {
  const r = main(['--only', 'passive-falls-in-wave-2', '--seeds', '2-4', '--json', 'out.json']);
  expect(r.text).toContain('/3 ');
  expect(r.jsonPath).toBe('out.json');
  const parsed = JSON.parse(r.json!);
  expect(parsed['solo-passive'].map((m: any) => m.spec.seed)).toEqual([2, 3, 4]);
});
