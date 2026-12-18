import type { DebugView } from '../net/protocol';
import { flowFieldFor } from '../sim/pathfinding';
import { centerOf } from '../sim/state';
import type { GameState, PlayerId } from '../sim/types';

// Index = direction digit - 1, clockwise from east on the y-down map.
const DIRECTIONS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

function directionDigit(dx: number, dy: number): string {
  const i = DIRECTIONS.findIndex((d) => d[0] === Math.sign(dx) && d[1] === Math.sign(dy));
  return i === -1 ? '0' : String(i + 1);
}

export function makeDebugView(state: GameState, player: PlayerId, sentVersion: number): DebugView {
  const orders: DebugView['orders'] = [];
  for (const e of state.entities.values()) {
    const order = e.order;
    if (order?.type === 'move') {
      orders.push([e.id, 0, order.x, order.y]);
      continue;
    }
    const targetId = order && 'targetId' in order ? order.targetId : e.kind === 'belier' && e.aimId > 0 ? e.aimId : 0;
    const target = targetId > 0 ? state.entities.get(targetId) : undefined;
    if (!target) continue;
    const c = centerOf(target);
    orders.push([e.id, target.id, c.x, c.y]);
  }
  const flow = flowFieldFor(state, player);
  if (flow.version === sentVersion) return { orders, field: null };
  const mapSize = state.map.size;
  let dirs = '';
  for (let ly = 0; ly < flow.size; ly++) {
    for (let lx = 0; lx < flow.size; lx++) {
      const next = flow.next[ly * flow.size + lx]!;
      dirs += next < 0 ? '0' : directionDigit((next % mapSize) - (flow.x0 + lx), Math.floor(next / mapSize) - (flow.y0 + ly));
    }
  }
  return { orders, field: { player, version: flow.version, x0: flow.x0, y0: flow.y0, size: flow.size, dirs } };
}
