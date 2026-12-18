import { BALANCE } from '../sim/balance';
import type { BotProfile, Command, GameState, PlayerId } from '../sim/types';
import { manageBase } from './economy';
import type { Plan } from './economy';
import { layPipeline } from './pipeline';
import { cutLine, raid } from './raid';
import type { RaidMemory } from './raid';

export const BOT_THINK_TICKS = 20;

// `raid` is the aggressor's memory of the base it is raiding.
export interface Bot { readonly profile: BotProfile; readonly raid?: RaidMemory; think(state: GameState, playerId: PlayerId): Command[] }

const DEFENDER_PLAN: Plan = {
  goals: [['generator', 1], ['turret', 2], ['generator', 2], ['factory', 1], ['turret', 4], ['generator', 4], ['workshop', 1], ['turret', 6], ['generator', 6]],
  workers: 5,
  army: { soldier: 6, heavy: 2 },
  research: ['turretRate', 'turretRange', 'armor'],
};

const AGGRESSOR_PLAN: Plan = {
  goals: [['generator', 1], ['turret', 2], ['factory', 1], ['generator', 3], ['workshop', 1], ['generator', 5], ['turret', 6]],
  workers: 5,
  army: { soldier: 8, heavy: 4 },
  research: ['armor', 'turretRate', 'turretRange'],
};

function spentBy(cmds: Command[]): { materials: number; electricity: number } {
  const spent = { materials: 0, electricity: 0 };
  for (const c of cmds) {
    const kind = c.type === 'build' || c.type === 'produce' ? c.kind : null;
    if (!kind) continue;
    spent.materials += BALANCE.kinds[kind].cost.materials;
    spent.electricity += BALANCE.kinds[kind].cost.electricity;
  }
  return spent;
}

const withPipeline = (state: GameState, playerId: PlayerId, cmds: Command[]): Command[] => [...cmds, ...layPipeline(state, playerId, spentBy(cmds))];

export function createBot(profile: BotProfile): Bot {
  if (profile === 'passive') return { profile, think: () => [] };
  if (profile === 'aggressor') {
    const memory: RaidMemory = { targetId: null, stage: 'home', gatherSince: 0 };
    return {
      profile, raid: memory,
      think: (state, playerId) => withPipeline(state, playerId, [...manageBase(state, playerId, AGGRESSOR_PLAN), ...raid(state, playerId, memory), ...cutLine(state, playerId, memory)]),
    };
  }
  return { profile, think: (state, playerId) => withPipeline(state, playerId, manageBase(state, playerId, DEFENDER_PLAN)) };
}

export function botCommands(
  state: GameState, bots: ReadonlyMap<PlayerId, Bot>, skip?: (id: PlayerId) => boolean,
): { playerId: PlayerId; cmd: Command }[] {
  if (state.tick % BOT_THINK_TICKS !== 0) return [];
  const out: { playerId: PlayerId; cmd: Command }[] = [];
  for (const [playerId, bot] of bots) {
    if (!state.players[playerId]?.alive || skip?.(playerId)) continue;
    for (const cmd of bot.think(state, playerId)) out.push({ playerId, cmd });
  }
  return out;
}
