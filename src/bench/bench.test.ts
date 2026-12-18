import { expect, test } from 'vitest';
import { runBench } from './targets';

test('the spec targets a quick run can check still hold', () => {
  const { outcomes } = runBench({ seeds: [1, 2], only: ['passive-falls-in-wave-2', 'correct-reaches-wave-7'] });
  expect(outcomes.filter(o => !o.ok)).toEqual([]);
}, 30000);
