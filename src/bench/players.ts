import { createBot } from '../bots/bot';
import type { Bot } from '../bots/bot';
import { manageBase } from '../bots/economy';
import type { Plan } from '../bots/economy';
import type { Command } from '../sim/types';

export type BenchPlayer = 'passive' | 'novice' | 'defender' | 'handsOff' | 'turtle' | 'aggressor';

export const BENCH = { novice: { everyTicks: 200, startTick: 600 }, handsOffAfterTick: 6000 } as const;

// The defender's goals, then a turret wall.
export const TURTLE_PLAN: Plan = {
  goals: [['generator', 1], ['turret', 2], ['generator', 2], ['factory', 1], ['turret', 4], ['generator', 4], ['workshop', 1], ['turret', 6], ['generator', 6], ['turret', 14]],
  workers: 5,
  army: { soldier: 19, heavy: 6 },
  research: ['turretRate', 'turretRange', 'armor'],
};

export function createBenchBot(player: BenchPlayer): Bot {
  switch (player) {
    case 'passive':
    case 'defender':
    case 'aggressor':
      return createBot(player);
    case 'novice': {
      const defender = createBot('defender');
      return {
        profile: 'defender',
        think: (state, id) => {
          if (state.tick < BENCH.novice.startTick || state.tick % BENCH.novice.everyTicks !== 0) return [];
          return defender.think(state, id).slice(0, 1);
        },
      };
    }
    case 'handsOff': {
      const defender = createBot('defender');
      return {
        profile: 'defender',
        think: (state, id) => {
          if (state.tick < BENCH.handsOffAfterTick) return defender.think(state, id);
          if (state.tick > BENCH.handsOffAfterTick) return [];
          const cmds: Command[] = [];
          for (const e of state.entities.values()) {
            if (e.owner === id && e.kind === 'factory' && e.buildProgress >= 1) cmds.push({ type: 'setLoop', buildingId: e.id, kind: 'soldier' });
          }
          return cmds;
        },
      };
    }
    case 'turtle':
      return { profile: 'defender', think: (state, id) => manageBase(state, id, TURTLE_PLAN) };
  }
}
