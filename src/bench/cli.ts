import { BALANCE } from '../sim/balance';
import { parseOverride } from './overrides';
import { formatReport } from './report';
import { TARGETS, runBench } from './targets';

interface CliResult { text: string; json: string | null; jsonPath: string | null; exitCode: number }

const bad = (text: string): CliResult => ({ text, json: null, jsonPath: null, exitCode: 2 });

function parseSeeds(spec: string): number[] {
  const range = /^(\d+)-(\d+)$/.exec(spec);
  if (range) {
    const [a, b] = [Number(range[1]), Number(range[2])];
    if (a > b) throw new Error(`bad --seeds "${spec}"`);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }
  if (!/^\d+(,\d+)*$/.test(spec)) throw new Error(`bad --seeds "${spec}"`);
  return spec.split(',').map(Number);
}

export function main(argv: string[]): CliResult {
  let seeds = parseSeeds('1-8');
  let only: string[] | undefined;
  let jsonPath: string | null = null;
  const sets: string[] = [];
  try {
    for (let i = 0; i < argv.length; i++) {
      const flag = argv[i]!;
      if (!['--seeds', '--only', '--set', '--json'].includes(flag)) throw new Error(`unknown flag "${flag}"`);
      const value = argv[++i];
      if (value === undefined) throw new Error(`${flag} needs a value`);
      if (flag === '--seeds') seeds = parseSeeds(value);
      else if (flag === '--only') only = value.split(',');
      else if (flag === '--set') sets.push(value);
      else jsonPath = value;
    }
    const unknown = (only ?? []).filter(id => !TARGETS.some(t => t.id === id));
    if (unknown.length > 0) throw new Error(`unknown target ${unknown.join(', ')}`);
  } catch (e) {
    return bad((e as Error).message);
  }

  let overrides;
  try {
    overrides = sets.map(s => parseOverride(BALANCE, s));
  } catch (e) {
    return bad((e as Error).message);
  }
  overrides.forEach(o => o.apply());
  try {
    const { results, outcomes } = runBench({ seeds, only });
    const raw = Object.fromEntries(results);
    return {
      text: formatReport(results, outcomes),
      json: jsonPath === null ? null : JSON.stringify(raw),
      jsonPath,
      exitCode: outcomes.every(o => o.ok) ? 0 : 1,
    };
  } finally {
    // Reverse order, so a path set twice ends on its original value.
    overrides.reverse().forEach(o => o.restore());
  }
}
