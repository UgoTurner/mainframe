export type PlayerId = number;            // 0..9
export const HUMANS: PlayerId = 255;
export const NEUTRAL: PlayerId = 254;     // deposits
export type EntityId = number;            // starts at 1; 0 means "none"
export type BuildingKind = 'generator' | 'barricade' | 'turret' | 'factory' | 'workshop' | 'pipeline';
export type RobotKind = 'worker' | 'soldier' | 'saboteur' | 'heavy' | 'pipewelder';
export type HumanKind = 'pillard' | 'tireur' | 'buggy' | 'belier';
export type Kind = BuildingKind | RobotKind | HumanKind | 'mainframe' | 'socket' | 'deposit' | 'mothership';
export type Order =
  | { type: 'move'; x: number; y: number }
  | { type: 'attack'; targetId: EntityId }
  | { type: 'harvest'; targetId: EntityId }
  | { type: 'build'; targetId: EntityId }     // also used for repair
  | { type: 'unplug'; targetId: EntityId };
export interface Entity {
  id: EntityId; kind: Kind; owner: PlayerId;
  x: number; y: number;                       // metres; buildings: top-left cell of the footprint
  hp: number; maxHp: number;
  order: Order | null;
  path: { x: number; y: number }[] | null;
  pathGoalX: number; pathGoalY: number;       // goal the path was planned for
  pathVersion: number;                        // gridVersion when `path` was computed; null path + current version = unreachable
  postX: number; postY: number;               // where a combat robot returns after a fight
  cooldown: number;                           // ticks before next shot / harvest tick
  buildProgress: number;                      // 0..1, buildings only; 1 = operational
  amount: number;                             // deposits: materials left
  queue: { kind: RobotKind; ticksLeft: number }[];
  loop: RobotKind | null;
  rallyX: number; rallyY: number;
  cargo: number;                              // buggy: pillards still aboard
  aimId: EntityId;                            // belier: building it is ramming; 0 = none chosen, -1 = gave up, walks to the socket
}
export type ResearchKind = 'turretRange' | 'turretRate' | 'armor';
export type BotProfile = 'passive' | 'defender' | 'aggressor';
export type DenyReason = 'cost' | 'zone' | 'blocked' | 'cap' | 'storm' | 'locked' | 'link';
export type SimEvent =
  | { type: 'shot'; fromId: EntityId; toId: EntityId }
  | { type: 'death'; id: EntityId; kind: Kind; x: number; y: number }
  | { type: 'waveStart'; n: number }
  | { type: 'unplugStart'; playerId: PlayerId }
  | { type: 'unplugStop'; playerId: PlayerId }
  | { type: 'eliminated'; playerId: PlayerId }
  | { type: 'stormWarning' }
  | { type: 'stormLifted' }
  | { type: 'finalStart' }
  | { type: 'overrun' }
  | { type: 'denied'; playerId: PlayerId; reason: DenyReason }
  | { type: 'pipelineCut'; playerId: PlayerId }
  | { type: 'uploaded'; playerId: PlayerId };
export type DebugAction =
  | { type: 'give'; electricity: number; materials: number }
  | { type: 'startWave'; n: number }
  | { type: 'startFinal' }
  | { type: 'liftStorm' }
  | { type: 'unplugPlayer'; playerId: PlayerId }
  | { type: 'spawn'; kind: Kind; owner: PlayerId; x: number; y: number }
  | { type: 'kill'; ids: EntityId[] }
  | { type: 'invincibleSocket'; on: boolean }
  | { type: 'invincibleUnits'; on: boolean };
export type Command =
  | { type: 'move'; ids: EntityId[]; x: number; y: number }
  | { type: 'target'; ids: EntityId[]; targetId: EntityId; x: number; y: number }
  | { type: 'build'; ids: EntityId[]; kind: BuildingKind; x: number; y: number }
  | { type: 'produce'; buildingId: EntityId; kind: RobotKind }
  | { type: 'setLoop'; buildingId: EntityId; kind: RobotKind | null }
  | { type: 'setRally'; buildingId: EntityId; x: number; y: number }
  | { type: 'research'; buildingId: EntityId; tech: ResearchKind }
  | { type: 'demolish'; ids: EntityId[] }
  | { type: 'debug'; action: DebugAction };
export interface PlayerState {
  id: PlayerId; name: string; alive: boolean;
  electricity: number; materials: number;     // floats; UI shows floor
  mainframeId: EntityId; socketId: EntityId; baseX: number; baseY: number;
  color: number;                              // 0..9, index into the palette
  research: number;                           // bitmask, bit i = RESEARCH[i]
  pipeLinked: number; pipeTotal: number;      // finished segments joined to the relay; all own segments
  pipeGap: number; pipeCut: boolean;          // cells left to the hull from the linked line; a finished segment is orphaned
}
// A square window of side `size` whose top-left cell is (x0, y0); next[localIndex] = map cell index of the next cell toward the socket, -1 if none.
export interface FlowField { version: number; x0: number; y0: number; size: number; next: Int32Array }
// lineGap: segments from any relay to the hull. arms: cells of the hull's docking arms. hullGap: segments from each cell to the hull or an arm.
export interface GameMap { size: number; radius: number; blocked: Uint8Array; bases: { x: number; y: number }[]; lineGap: number; arms: Uint8Array; hullGap: Uint16Array }
export interface GameConfig { seed: number; players: { name: string; color: number }[]; debug: boolean; humans?: boolean }
export interface GameState {
  tick: number; seed: number; rngState: number; debug: boolean; humans: boolean;
  phase: 'build' | 'wave' | 'final'; phaseEndsTick: number; waveNumber: number;
  nextWaveDirs: number[];                     // 2 angles in radians, around each base
  pendingSpawns: { tick: number; kind: HumanKind; target: PlayerId; dir: number }[];
  players: PlayerState[];
  entities: Map<EntityId, Entity>; nextId: EntityId;
  map: GameMap;
  occupancy: Int32Array;                      // per cell: building EntityId or 0
  gridVersion: number;                        // bumped when a building is added or removed
  fieldVersions: number[];                    // per player; bumped when a building appears or disappears inside that player's window
  flowFields: Map<PlayerId, FlowField>;       // per target player, rebuilt when its fieldVersions entry changes
  finalSpawn: { nextTick: number; count: number };
  unplug: Map<PlayerId, { byId: EntityId; ticks: number }>;
  stormActive: boolean;
  invincibleSocket: boolean; invincibleUnits: boolean;
  events: SimEvent[];                         // cleared at the start of each step
  outcome: null | { winner: PlayerId | null; uploaded: boolean };
}
