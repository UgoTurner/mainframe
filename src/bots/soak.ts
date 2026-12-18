import { hullRect } from '../sim/map';
import { checkInvariants } from '../sim/invariants';
import { nextRandom } from '../sim/rng';
import { createGame } from '../sim/state';
import { step } from '../sim/step';
import type { BotProfile, BuildingKind, Command, EntityId, GameState, PlayerId, ResearchKind, RobotKind } from '../sim/types';
import { botCommands, createBot } from './bot';
import type { Bot } from './bot';

export interface SoakSpec { seed: number; profiles: BotProfile[]; maxTicks: number; chaos: boolean }
export interface SoakResult { endTick: number; outcome: GameState['outcome']; violations: string[]; error: string | null; maxStepMs: number }
export interface Rng { rngState: number }

const CHECK_EVERY = 20;
const CHAOS_PER_TICK = 3;
const BUILDINGS: BuildingKind[] = ['generator', 'barricade', 'turret', 'factory', 'workshop', 'pipeline'];
const ROBOTS: RobotKind[] = ['worker', 'soldier', 'saboteur', 'heavy', 'pipewelder'];
const TECHS: ResearchKind[] = ['turretRange', 'turretRate', 'armor'];
const TYPES = ['move', 'target', 'build', 'produce', 'setLoop', 'setRally', 'research', 'demolish'] as const satisfies readonly Exclude<Command['type'], 'debug'>[];

const pick = <T>(rng: Rng, list: readonly T[]): T => list[Math.floor(nextRandom(rng) * list.length)]!;

// Own, enemy, neutral and removed ids alike, plus 0 ("none") and ids not handed out yet.
function anyId(rng: Rng, state: GameState, seat: PlayerId): EntityId {
  const r = nextRandom(rng);
  if (r < 0.05) return 0;
  if (r < 0.5) {
    const own = [...state.entities.values()].filter(e => e.owner === seat);
    if (own.length) return pick(rng, own).id;
  }
  return 1 + Math.floor(nextRandom(rng) * (state.nextId + 4));
}

const ids = (rng: Rng, state: GameState, seat: PlayerId): EntityId[] =>
  Array.from({ length: Math.floor(nextRandom(rng) * 6) }, () => anyId(rng, state, seat));

function coord(rng: Rng, state: GameState, seat: PlayerId): { x: number; y: number } {
  const { size } = state.map, r = () => nextRandom(rng);
  switch (Math.floor(r() * 6)) {
    case 0: return { x: r() * size, y: r() * size };
    case 1: return { x: r() * 6, y: r() * 6 };                                   // a corner, off the disc
    case 2: { const h = hullRect(state.map); return { x: h.x0 + r() * h.size, y: h.y0 + r() * h.size }; }
    case 3: return { x: -r() * 50, y: (r() - 0.5) * 2 * size };
    case 4: return { x: size + r() * 50, y: r() * size };
    default: {
      const p = state.players[seat]!;
      return { x: p.baseX + (r() - 0.5) * 60, y: p.baseY + (r() - 0.5) * 60 };
    }
  }
}

function chaosCommand(rng: Rng, state: GameState, seat: PlayerId): Command {
  const type = pick(rng, TYPES);
  switch (type) {
    case 'move': return { type, ids: ids(rng, state, seat), ...coord(rng, state, seat) };
    case 'target': return { type, ids: ids(rng, state, seat), targetId: anyId(rng, state, seat), ...coord(rng, state, seat) };
    case 'build': return { type, ids: ids(rng, state, seat), kind: pick(rng, BUILDINGS), ...coord(rng, state, seat) };
    case 'produce': return { type, buildingId: anyId(rng, state, seat), kind: pick(rng, ROBOTS) };
    case 'setLoop': return { type, buildingId: anyId(rng, state, seat), kind: nextRandom(rng) < 0.2 ? null : pick(rng, ROBOTS) };
    case 'setRally': return { type, buildingId: anyId(rng, state, seat), ...coord(rng, state, seat) };
    case 'research': return { type, buildingId: anyId(rng, state, seat), tech: pick(rng, TECHS) };
    case 'demolish': return { type, ids: ids(rng, state, seat) };
  }
}

// Up to 3 well-formed but hostile commands (every type but debug) for one random seat.
export function chaosCommands(rng: Rng, state: GameState, seat: PlayerId): Command[] {
  return Array.from({ length: Math.floor(nextRandom(rng) * (CHAOS_PER_TICK + 1)) }, () => chaosCommand(rng, state, seat));
}

export function runSoak(spec: SoakSpec): SoakResult {
  const state = createGame({ seed: spec.seed, players: spec.profiles.map((_, i) => ({ name: `P${i}`, color: i })), debug: false, humans: false });
  const bots = new Map<PlayerId, Bot>(spec.profiles.map((p, i) => [i, createBot(p)]));
  // Its own stream: chaos must not shift the game's random draws.
  const rng: Rng = { rngState: (spec.seed * 2654435761) | 0 };
  let violations: string[] = [], error: string | null = null, maxStepMs = 0;
  try {
    while (state.outcome === null && state.tick < spec.maxTicks) {
      const cmds = botCommands(state, bots);
      if (spec.chaos) {
        const seat = Math.floor(nextRandom(rng) * state.players.length);
        for (const cmd of chaosCommands(rng, state, seat)) cmds.push({ playerId: seat, cmd });
      }
      const t0 = performance.now();
      step(state, cmds);
      maxStepMs = Math.max(maxStepMs, performance.now() - t0);
      if (state.tick % CHECK_EVERY === 0) violations = checkInvariants(state);
      if (violations.length) break;
    }
    if (!violations.length) violations = checkInvariants(state);
  } catch (err) {
    error = `tick ${state.tick}: ${err instanceof Error ? err.stack ?? err.message : String(err)}`;
  }
  return { endTick: state.tick, outcome: state.outcome, violations: violations.map(v => `tick ${state.tick}: ${v}`), error, maxStepMs };
}
