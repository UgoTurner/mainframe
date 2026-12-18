import type { MatchResult } from './match';
import type { TargetOutcome } from './targets';

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length === 0 ? NaN : s[Math.floor(s.length / 2)]!;
};

const clock = (tick: number): string => {
  if (Number.isNaN(tick)) return '-';
  const sec = Math.round(tick / 20);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

export function formatReport(results: ReadonlyMap<string, MatchResult[]>, outcomes: TargetOutcome[]): string {
  const lines = outcomes.map(o =>
    `${o.ok ? 'OK  ' : 'FAIL'} ${o.id.padEnd(26)} ${o.origin.padEnd(6)} ${`${o.hits}/${o.runs}`.padStart(5)}  band ${o.min}-${o.max}`);
  lines.push('');
  for (const [id, runs] of results) {
    const finished = runs.filter(r => r.finished).length;
    const slowest = Math.max(0, ...runs.map(r => r.maxStepMs));
    let line = `${id.padEnd(16)} median end ${clock(median(runs.map(r => r.endTick))).padStart(5)}  finished ${finished}/${runs.length}  slowest step ${slowest.toFixed(1)} ms`;
    if (id === 'solo-defender') {
      const stock = runs.flatMap(r => r.players[0]!.samples.filter(s => s.tick === 12000).map(s => s.electricity + s.materials));
      line += `  unspent@10:00 ${Math.round(median(stock))}`;
    }
    lines.push(line);
  }
  return lines.join('\n');
}
