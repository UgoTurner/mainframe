import { applyCommand } from './commands';
import { combatSystem } from './systems/combat';
import { constructionSystem } from './systems/construction';
import { economySystem } from './systems/economy';
import { movementSystem } from './systems/movement';
import { unplugSystem } from './systems/unplug';
import { pipelineSystem } from './systems/pipeline';
import { stormSystem } from './systems/storm';
import { wavesSystem } from './systems/waves';
import type { Command, GameState, PlayerId } from './types';

export function step(state: GameState, commands: { playerId: PlayerId; cmd: Command }[] = []): void {
  if (state.outcome !== null) return;
  state.events = [];
  for (const c of commands) applyCommand(state, c.playerId, c.cmd);
  wavesSystem(state);
  stormSystem(state);
  economySystem(state);
  constructionSystem(state);
  combatSystem(state);
  movementSystem(state);
  if (state.humans) unplugSystem(state);
  pipelineSystem(state);
  state.tick++;
}
