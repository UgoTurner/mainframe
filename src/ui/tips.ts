import type { KeyValueStore } from '../app/profile';
import type { EntityView, Snapshot } from '../net/protocol';
import { isBuilding } from '../sim/state';
import type { PlayerState } from '../sim/types';

export type TipId = 'select' | 'harvest' | 'build' | 'loop' | 'raid' | 'relay';

export const TIP_TEXT: Record<TipId, string> = {
  select: 'Click a Worker, or drag a box to select several.',
  harvest: 'Right-click a scrap pile to harvest materials.',
  build: 'Keys 1 to 5: pick a building, then click the ground to place it.',
  loop: 'Key 3: loop production. Right-click the ground: rally point.',
  raid: 'The Smog has lifted. Build Pipewelders at the mainframe and lay your pipeline to the Mothership.',
  relay: 'Click your Sacred Relay to see your line: linked segments and distance left to the Mothership.',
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
