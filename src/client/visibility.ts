import type { EntityView } from '../net/protocol';
import { BALANCE } from '../sim/balance';
import { inBaseZone } from '../sim/zone';
import type { PlayerState } from '../sim/types';

type Seen = Pick<EntityView, 'owner' | 'kind' | 'x' | 'y'>;
export interface Viewpoint { x: number; y: number; radius: number }
export interface Sight { all: boolean; storm: boolean; viewer: PlayerState | null; points: Viewpoint[] }


const centre = (e: Seen): { x: number; y: number } => {
  const half = BALANCE.kinds[e.kind].footprint / 2;
  return { x: e.x + half, y: e.y + half };
};

export function sightOf(stormActive: boolean, viewer: PlayerState | null, entities: Seen[], seeThrough: boolean): Sight {
  // The race is played in the open: once the fog lifts, everyone sees everything.
  const all = seeThrough || !viewer || !viewer.alive || !stormActive;
  return { all, storm: stormActive, viewer, points: [] };
}

export function isVisible(sight: Sight, e: Seen): boolean {
  if (sight.all || e.kind === 'mothership') return true;
  if (e.owner === sight.viewer!.id) return true;
  const c = centre(e);
  return pointVisible(sight, c.x, c.y);
}

export function pointVisible(sight: Sight, x: number, y: number): boolean {
  if (sight.all) return true;
  if (sight.storm) return inBaseZone(sight.viewer!, x, y);
  return sight.points.some((p) => (x - p.x) ** 2 + (y - p.y) ** 2 <= p.radius ** 2);
}
