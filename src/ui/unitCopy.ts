import type { EntityView } from '../net/protocol';
import { BALANCE } from '../sim/balance';
import type { HumanKind, RobotKind } from '../sim/types';

export type MobileKind = RobotKind | HumanKind;

export const UNIT_COPY: Record<MobileKind, { name: string; tagline: string }> = {
  worker: { name: 'Worker', tagline: 'Rust-eaten hauler, tireless' },
  soldier: { name: 'Warbot', tagline: 'Twin miniguns, zero mercy' },
  saboteur: { name: 'Wirestalker', tagline: 'Eight legs, one cut, lights out' },
  heavy: { name: 'Warbot Lord', tagline: 'Furnace on treads, unstoppable' },
  pipewelder: { name: 'Pipewelder', tagline: 'Lays the way out' },
  pillard: { name: 'Marauder', tagline: 'Desert scavenger, hungry' },
  tireur: { name: 'Deadeye', tagline: 'Scrap sniper, patient' },
  buggy: { name: 'Dune Reaver', tagline: 'Rattling buggy, reckless' },
  belier: { name: 'Siege Breaker', tagline: 'Rolling wall, relentless' },
};

// Short enough to fit the preview frame on one line each.
export const DEPOSIT_COPY = { name: 'Scrap Heap', tagline: 'Salvage for the taking' };
export const MAINFRAME_COPY = { name: 'Mainframe', tagline: 'Mother AI of the colony' };
export const RELAY_COPY = { name: 'Sacred Relay', tagline: 'Where the way out begins' };

export const depositLeft = (amount: number, start: number): string => `${Math.max(0, Math.floor(amount))} / ${Math.floor(start)}`;
// What the colony draws each second: the mainframe's own trickle plus every finished generator.
export function colonyPower(entities: EntityView[], owner: number): string {
  const generators = entities.filter((e) => e.kind === 'generator' && e.owner === owner && e.buildProgress >= 1).length;
  return `Énergie +${BALANCE.mainframeIncome + generators * BALANCE.generatorIncome} / s`;
}

// The preview shows one unit, one deposit or the mainframe: a group or another building has none.
export function previewTarget(selection: EntityView[]): EntityView | null {
  const only = selection.length === 1 ? selection[0]! : null;
  return only && (BALANCE.kinds[only.kind].speed > 0 || only.kind === 'deposit' || only.kind === 'mainframe' || only.kind === 'socket') ? only : null;
}
