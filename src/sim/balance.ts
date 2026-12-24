import type { HumanKind, Kind } from './types';

interface KindStats {
  hp: number;
  cost: { materials: number; electricity: number };
  buildTicks: number;
  footprint: number;
  speed: number;
  range: number;
  damage: number;
  cooldown: number;
  vision: number;
}

type StatsInput = Partial<Omit<KindStats, 'cost'>> & { cost?: Partial<KindStats['cost']> };

const stats = (s: StatsInput): KindStats => ({
  hp: 0, buildTicks: 0, footprint: 0, speed: 0, range: 0, damage: 0, cooldown: 0, vision: 0,
  ...s,
  cost: { materials: 0, electricity: 0, ...s.cost },
});

const kinds: Record<Kind, KindStats> = {
  mainframe: stats({ hp: 3000, footprint: 3, vision: 16 }),
  socket: stats({ footprint: 2, vision: 8 }),
  mothership: stats({ footprint: 12 }),
  pipeline: stats({ hp: 150, cost: { materials: 8 }, buildTicks: 40, footprint: 1, vision: 4 }),
  pipewelder: stats({ hp: 60, cost: { electricity: 40 }, buildTicks: 160, speed: 4, vision: 12 }),
  deposit: stats({ footprint: 1 }),
  generator: stats({ hp: 150, cost: { materials: 50 }, buildTicks: 200, footprint: 2, vision: 8 }),
  barricade: stats({ hp: 300, cost: { materials: 10 }, buildTicks: 60, footprint: 1, vision: 8 }),
  turret: stats({ hp: 200, cost: { materials: 40, electricity: 20 }, buildTicks: 160, footprint: 2, range: 12, damage: 5, cooldown: 10, vision: 15 }),
  factory: stats({ hp: 400, cost: { materials: 80, electricity: 30 }, buildTicks: 300, footprint: 3, vision: 8 }),
  workshop: stats({ hp: 350, cost: { materials: 100, electricity: 60 }, buildTicks: 300, footprint: 3, vision: 8 }),
  worker: stats({ hp: 60, cost: { electricity: 20 }, buildTicks: 120, speed: 4, vision: 12 }),
  soldier: stats({ hp: 120, cost: { materials: 10, electricity: 30 }, buildTicks: 200, speed: 3.5, range: 9, damage: 8, cooldown: 10, vision: 14 }),
  saboteur: stats({ hp: 40, cost: { electricity: 40 }, buildTicks: 480, speed: 5.5, vision: 16 }),
  heavy: stats({ hp: 420, cost: { materials: 40, electricity: 80 }, buildTicks: 600, speed: 2.8, range: 8, damage: 20, cooldown: 20, vision: 12 }),
  pillard: stats({ hp: 48, speed: 3.5, range: 1, damage: 3, cooldown: 10 }),
  tireur: stats({ hp: 50, speed: 2.5, range: 8, damage: 4, cooldown: 20 }),
  buggy: stats({ hp: 150, speed: 6, range: 7, damage: 4, cooldown: 10 }),
  belier: stats({ hp: 600, speed: 1.8, range: 1.5, damage: 40, cooldown: 20 }),
};

export const BALANCE = {
  tickRate: 20,
  baseRadius: 40,
  socketOffset: 6,
  start: { workers: 3, soldiers: 1, materials: 100, electricity: 50 },
  mainframeIncome: 2,
  generatorIncome: 1,
  harvest: { amount: 5, everyTicks: 40, reach: 1.5 },
  depositAmount: 1000,
  depositsPerBase: 4,
  maxPlayers: 10,
  centre: { clearRadius: 18, depositRadius: 13, depositAmount: 3000 },
  mothership: { footprint: 12 },
  // A pipe costs the same scrap, weld time (lineTicks / linePipes) and site slot whatever its length; maxOpenSites counts pipes.
  // linePipes: pipes in a duel's line, where a pipe is one cell. lengthGrowth: above 1, pipes outgrow the longer lines of bigger games, which then take fewer pipes and less time.
  pipeline: { maxOpenSites: 10, lineTicks: 24000, pipewelderCap: 6, linePipes: 57, lengthGrowth: 1.5 },
  mainframeMaterialIncome: 0.5,
  soloRing: 70,
  robotCap: 30,
  generatorCap: 6,
  humanCapPerBase: 40,
  humanBuildingPathCost: 30,
  flow: { radius: 72 },
  pathfinding: { maxExpansions: 60000 },
  unplugTicks: 80,
  unplugReach: 1.5,
  repairRate: 20,
  autoRepairRadius: 10,
  workReach: 1.5,
  buildStartHpRatio: 0.1,
  waves: {
    firstAtTick: 1200,
    periodTicks: 1800,
    waveTicks: 900,
    spawnSpreadTicks: 300,
    finalAtTick: 14400,
    soloVictoryTick: 18000,
    spawnDistance: 55,
    composition: {
      pillard: { from: 1, base: 4, perWave: 3 },
      tireur: { from: 2, base: 2, perWave: 2 },
      buggy: { from: 4, base: 1, perWave: 0.5 },
      belier: { from: 6, base: 1, perWave: 0.5 },
    },
  },
  final: {
    pattern: ['pillard', 'pillard', 'tireur', 'pillard', 'tireur', 'buggy', 'pillard', 'pillard', 'tireur', 'pillard', 'tireur', 'belier'] as HumanKind[],
    interval: { startTicks: 40, minTicks: 4, everyTicks: 200, stepTicks: 4 },
    strengthPerMinute: 0.25,
    overrunAtTick: 18000,
    overrunDoublingTicks: 300,
  },
  heavyBuildingFactor: 3,
  demolishRefund: 0.5,          // share of a barricade's materials given back when its owner takes it down
  buggy: { cargo: 2, dropDistance: 14 },
  research: {
    turretRange: { electricity: 30, factor: 1.25 },
    turretRate: { electricity: 40, factor: 0.5 },   // must keep the cooldown a multiple of combat.reacquireTicks: turrets only fire on those ticks
    armor: { electricity: 50, factor: 0.75 },
  },
  combat: { reacquireTicks: 5, soldierEngageMargin: 5, returnArrival: 0.1 },
  storm: { warnAtTick: 3300, liftAtTick: 3600, recallEveryTicks: 10, recallMargin: 3 },
  maxStepsPerAdvance: 20,
  bots: {
    // Metres between a building's centre and its anchor: the socket for turrets, the mainframe otherwise.
    siteBands: {
      turret: { min: 3, max: 7 },
      generator: { min: 5, max: 12 },
      factory: { min: 8, max: 16 },
      workshop: { min: 8, max: 16 },
    },
    // cut: a few warbots sent to the front segment of a rival whose line is ahead, once the base keeps enough of them.
    cut: { squad: 4, minCombat: 8 },
    raid: { minCombat: 12, gatherOffset: 24, gatherRadius: 8, gatherTimeoutTicks: 1200, assaultRadius: 15, retreatBelow: 3 },
  },
  kinds,
} as const;

type WaveComposition = Record<keyof typeof BALANCE.waves.composition, number>;

export function waveComposition(n: number): WaveComposition {
  const count = ({ from, base, perWave }: { from: number; base: number; perWave: number }) => (n < from ? 0 : Math.floor(base + perWave * (n - from)));
  const c = BALANCE.waves.composition;
  return { pillard: count(c.pillard), tireur: count(c.tireur), buggy: count(c.buggy), belier: count(c.belier) };
}

// Cells one pipe spans: its price, its weld time and its site slot are shared out over them.
export function pipeLength(lineGap: number): number {
  return Math.max(1, lineGap / BALANCE.pipeline.linePipes) ** BALANCE.pipeline.lengthGrowth;
}

// Whole cells of one pipe, as drawn between two junction globes.
export function pipeSpan(lineGap: number): number {
  return Math.round(pipeLength(lineGap));
}

export function pipeCellCost(lineGap: number): number {
  return BALANCE.kinds.pipeline.cost.materials / pipeLength(lineGap);
}

export function maxOpenPipeCells(lineGap: number): number {
  return Math.floor(BALANCE.pipeline.maxOpenSites * pipeLength(lineGap));
}

// Weld ticks for one cell. Every relay is the same number of segments from the hull (see map.ts), so one rate serves every player.
export function pipelineBuildTicks(lineGap: number): number {
  return Math.max(1, Math.ceil(BALANCE.pipeline.lineTicks / BALANCE.pipeline.linePipes / pipeLength(lineGap)));
}

export function finalSpawnInterval(ticksSinceFinal: number): number {
  const i = BALANCE.final.interval;
  return Math.max(i.minTicks, i.startTicks - Math.floor(ticksSinceFinal / i.everyTicks) * i.stepTicks);
}

export function finalStrength(tick: number): number {
  const { finalAtTick } = BALANCE.waves, F = BALANCE.final;
  if (tick <= finalAtTick) return 1;
  const ramp = 1 + (F.strengthPerMinute * (Math.min(tick, F.overrunAtTick) - finalAtTick)) / (60 * BALANCE.tickRate);
  return tick <= F.overrunAtTick ? ramp : ramp * 2 ** ((tick - F.overrunAtTick) / F.overrunDoublingTicks);
}
