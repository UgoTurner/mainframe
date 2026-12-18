import { describe, expect, it, vi } from 'vitest';
import { guarded } from './guard';

describe('guarded', () => {
  it('runs a healthy fn normally', () => {
    const fn = vi.fn(), report = vi.fn();
    guarded('ok', fn, report)();
    expect(fn).toHaveBeenCalledOnce();
    expect(report).not.toHaveBeenCalled();
  });

  it.each([[1, 1], [50, 1], [99, 1], [100, 2], [250, 2]])('%i throws are reported %i time(s) and never rethrown', (throws, reports) => {
    const report = vi.fn();
    const run = guarded('boom', () => { throw new Error('x'); }, report);
    for (let i = 0; i < throws; i++) expect(run).not.toThrow();
    expect(report).toHaveBeenCalledTimes(reports);
    expect(report).toHaveBeenCalledWith('boom', expect.any(Error));
  });
});
