import type { KeyValueStore } from '../app/profile';
import type { EntityView, Snapshot } from '../net/protocol';
import { isBuilding } from '../sim/state';
import type { PlayerState } from '../sim/types';

export type TipId = 'select' | 'harvest' | 'build' | 'loop' | 'raid' | 'relay';

export const TIP_TEXT: Record<TipId, string> = {
  select: 'Cliquez sur un Worker, ou tracez un cadre pour en sélectionner plusieurs.',
  harvest: 'Clic droit sur un tas de ferraille pour en extraire des matériaux.',
  build: 'Touches 1 à 5 : choisissez une structure, puis cliquez au sol pour la déployer.',
  loop: 'Touche 3 : production en boucle. Clic droit au sol : point de ralliement.',
  raid: 'Le Smog s’est levé. Assemblez des Pipewelders au mainframe et soudez votre pipeline jusqu’au Mothership pour lancer l’upload.',
  relay: 'Cliquez sur votre Sacred Relay pour inspecter la ligne : segments connectés et distance restante jusqu’au Mothership.',
};

const TIPS_KEY = 'mainframe.tips';
const ORDER = Object.keys(TIP_TEXT) as TipId[];

export function tipHolds(id: TipId, snap: Snapshot, player: PlayerState, selection: EntityView[]): boolean {
  const workerSelected = selection.some((e) => e.kind === 'worker');
  const own = (e: EntityView): boolean => e.owner === player.id;
  switch (id) {
    case 'select': return selection.length === 0 && snap.stormActive;
    case 'harvest': return workerSelected && !snap.entities.some((e) => own(e) && e.kind === 'worker' && e.orderType === 'harvest');
    case 'build': return workerSelected && !snap.entities.some((e) => own(e) && isBuilding(e.kind) && e.kind !== 'mainframe' && e.kind !== 'socket');
    case 'loop': return selection.some((e) => e.kind === 'factory' && e.buildProgress >= 1 && e.loop === null);
    case 'raid': return !snap.stormActive;
    case 'relay': return !snap.stormActive && player.pipeTotal > 0 && !selection.some((e) => e.kind === 'socket');
  }
}

export function nextTip(snap: Snapshot, player: PlayerState, selection: EntityView[], done: ReadonlySet<TipId>): TipId | null {
  return ORDER.find((id) => !done.has(id) && tipHolds(id, snap, player, selection)) ?? null;
}

export function loadDoneTips(store: KeyValueStore): Set<TipId> {
  try {
    const value: unknown = JSON.parse(store.getItem(TIPS_KEY) ?? '[]');
    return new Set(Array.isArray(value) ? value.filter((id): id is TipId => ORDER.includes(id as TipId)) : []);
  } catch {
    return new Set();
  }
}

export function saveDoneTips(store: KeyValueStore, done: ReadonlySet<TipId>): void {
  try {
    store.setItem(TIPS_KEY, JSON.stringify([...done]));
  } catch {
    // a full or denied store must not break the game
  }
}
