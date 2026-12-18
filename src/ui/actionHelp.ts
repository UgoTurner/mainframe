import { BALANCE } from '../sim/balance';
import type { Action } from './hud';

const K = BALANCE.kinds;
const R = BALANCE.research;
const percent = (factor: number): number => Math.round(Math.abs(1 - factor) * 100);

// What each button does, for a player who has never built one. Numbers come from the balance so they never drift.
const HELP: Record<Action['kind'] | 'loop' | 'demolish', string> = {
  generator: `Turns scrap into power: +${BALANCE.generatorIncome} electricity per second for the colony. Up to ${BALANCE.generatorCap}.`,
  barricade: `A cheap scrap wall (${K.barricade.hp} HP) that blocks the enemy's path and holds them under fire. Never next to a pipeline.`,
  turret: `Shoots enemy robots within ${K.turret.range} m on its own. Place turrets round your mainframe: if it falls, you are out.`,
  factory: 'Builds combat robots: Warbots, and Warbot Lords once you own a Workshop.',
  workshop: 'Researches upgrades for turrets and robots, and unlocks the Warbot Lord at the Factory.',
  worker: 'Harvests scrap heaps, builds and repairs, the mainframe included. Right-click a heap to send it harvesting.',
  soldier: `Twin miniguns that hit within ${K.soldier.range} m. The backbone of your defence.`,
  saboteur: 'Retired from the race.',
  heavy: `A furnace on treads: ${K.heavy.hp} HP and ${K.heavy.damage} damage a shot. Needs a Workshop.`,
  pipeline: `One pipe segment (${K.pipeline.cost.materials} scrap), built by Pipewelders. It must touch your Sacred Relay or your line; drag to lay a row. Reach the Mothership to escape.`,
  pipewelder: 'The only robot that lays and repairs pipeline. Unlocked once the Smog lifts. Click your Sacred Relay, the glowing pad by your mainframe, to see how far the line has come.',
  turretRange: `Turrets reach ${percent(R.turretRange.factor)}% further.`,
  turretRate: `Turrets fire ${Math.round(1 / R.turretRate.factor)} times as fast.`,
  armor: `Your robots take ${percent(R.armor.factor)}% less damage.`,
  demolish: `Takes the selected barricades down at once and gives back ${Math.floor(K.barricade.cost.materials * BALANCE.demolishRefund)} scrap each. Key Delete works too.`,
  loop: 'Keeps the Factory building that robot while you can pay for it. Right-click the ground to set where they gather.',
};

export function actionHelp(action: Pick<Action, 'command' | 'kind'>): string {
  return HELP[action.command === 'toggleLoop' ? 'loop' : action.command === 'demolish' ? 'demolish' : action.kind];
}
