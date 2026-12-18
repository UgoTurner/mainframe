import { expect, test } from 'vitest';
import { botCommands } from '../bots/bot';
import type { Bot } from '../bots/bot';
import { step } from '../sim/step';
import { all, newGame } from '../sim/testkit';
import { runMatch } from './match';
import { BENCH, createBenchBot } from './players';
import type { BenchPlayer } from './players';

const first: [BenchPlayer, boolean][] = [
  ['passive', false], ['novice', false], ['defender', true], ['handsOff', true], ['turtle', true], ['aggressor', true],
];
test.each(first)('%s at tick 0 gives orders: %s', (player, speaks) => {
  const cmds = createBenchBot(player).think(newGame(), 0);
  expect(cmds.length > 0).toBe(speaks);
});

const play = (bot: Bot, ticks: number, onThink?: (tick: number, n: number) => void) => {
  const s = newGame(); s.invincibleSocket = true;
  const bots = new Map([[0, bot]]);
  for (let i = 0; i < ticks; i++) {
    const cmds = botCommands(s, bots);
    if (s.tick % 20 === 0) onThink?.(s.tick, cmds.length);
    step(s, cmds);
  }
  return s;
};

test('novice thinks only on its grid and gives at most one order', () => {
  const orders = new Map<number, number>();
  play(createBenchBot('novice'), 2000, (t, n) => orders.set(t, n));
  for (const [tick, n] of orders) {
    if (tick < BENCH.novice.startTick || tick % BENCH.novice.everyTicks !== 0) expect(n).toBe(0);
    else expect(n).toBeLessThanOrEqual(1);
  }
});

test('handsOff sets its factory loop once at tick 6000, then goes silent', () => {
  const bot = createBenchBot('handsOff');
  const s = play(bot, BENCH.handsOffAfterTick);
  const factory = all(s, 'factory', 0).find(f => f.buildProgress >= 1)!;
  expect(factory).toBeDefined();
  expect(bot.think(s, 0)).toEqual([{ type: 'setLoop', buildingId: factory.id, kind: 'soldier' }]);
  s.tick += 20;
  expect(bot.think(s, 0)).toEqual([]);
});

test('the turtle builds a turret wall', () => {
  const r = runMatch({ players: ['turtle'], seed: 1, maxTicks: 14000 });
  expect(r.players[0]!.samples.at(-1)!.turrets).toBeGreaterThan(6);
});
