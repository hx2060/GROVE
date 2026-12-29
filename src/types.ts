import type { CropKind, HumanHairStyle, StructureSpriteKey } from './village-types';

// ============================================================================
// 1. World Geometry Constants
// ============================================================================

export const TILE = 16;
export const CHUNK_TILES = 16; // 256px per chunk
export const CHUNK_PX = TILE * CHUNK_TILES;
export const CHUNKS_X = 15;
export const CHUNKS_Y = 10;
export const COLS = CHUNKS_X * CHUNK_TILES; // 240
export const ROWS = CHUNKS_Y * CHUNK_TILES; // 160
export const WORLD_W = COLS * TILE; // 3840
export const WORLD_H = ROWS * TILE; // 2560

export type BiomeId =
  | 'valley'
  | 'meadow'
  | 'harbor'
  | 'pinewood'
  | 'glade'
  | 'highland';

export const BIOME_IDS: readonly BiomeId[] = [
  'valley',
  'meadow',
  'harbor',
  'pinewood',
  'glade',
  'highland',
] as const;

export type SiteTag =
  | 'flat'
  | 'river_crossing'
  | 'shore'
  | 'forest'
  | 'stone'
  | 'lake'
  | 'plaza';

export type GroundKind =
  | 'water'
  | 'bank'
  | 'grass'
  | 'meadow'
  | 'forest_floor'
  | 'stone_ground'
  | 'path'
  | 'cobble'
  | 'field'
  | 'deck';

export type RegionId =
  | 'east'
  | 'west'
  | 'south'
  | 'north'
  | 'glade'
  | 'highland';

export function tileIndex(tx: number, ty: number): number {
  return ty * COLS + tx;
}

export function indexToTile(idx: number): { tx: number; ty: number } {
  const ty = Math.floor(idx / COLS);
  const tx = idx - ty * COLS;
  return { tx, ty };
}

// ============================================================================
// 2. Plot & Multi-Stage Construction
// ============================================================================

export type PlotStage =
  | 'wild'
  | 'planned'
  | 'clearing'
  | 'foundation'
  | 'framing'
  | 'built';

export type BlueprintCategory =
  | 'housing'
  | 'farm'
  | 'industry'
  | 'logistics'
  | 'bridge'
  | 'civic'
  | 'landmark';

export type BlueprintId =
  // Bridges
  | 'wood_bridge'
  | 'stone_bridge'
  // Housing
  | 'timber_cabin'
  | 'farm_cottage'
  | 'stone_house'
  | 'village_manor'
  // Farms / Food
  | 'stone_well'
  | 'wheat_field'
  | 'cabbage_field'
  | 'pumpkin_field'
  | 'orchard'
  | 'flower_garden'
  // Industry / Resources
  | 'woodcutter_camp'
  | 'sawmill'
  | 'stone_quarry'
  | 'sheep_ranch'
  | 'windmill'
  | 'fishing_pier'
  // Logistics / Trade
  | 'east_granary'
  | 'west_warehouse'
  | 'fish_market'
  | 'trade_dock'
  // Civic / Landmarks
  | 'watchtower'
  | 'tea_pavilion'
  | 'tavern'
  | 'town_plaza'
  | 'bell_tower';

export type BlueprintSpriteKey =
  | StructureSpriteKey
  | 'windmill'
  | 'orchard'
  | 'flower_garden'
  | 'town_plaza'
  | 'tea_pavilion'
  | 'bell_tower';

export interface BlueprintDef {
  id: BlueprintId;
  name: string;
  category: BlueprintCategory;
  description: string;
  allowedBiomes: BiomeId[];
  siteTag: SiteTag;
  footprint: { w: number; h: number };
  stagePermits: number;
  stages: PlotStage[];
  framingSteps?: number;
  woodCost: number;
  stoneCost: number;
  clearingYieldWood: number;
  clearingYieldStone: number;
  workPerStage: { clearing: number; foundation: number; framing: number };
  beds: number;
  jobSlots: Partial<Record<RoleId, number>>;
  storageBonus: number;
  moraleBonus: number;
  maxCount: number;
  minBuiltCount: number;
  requires?: BlueprintId[];
  spriteKey: BlueprintSpriteKey;
  cropKind?: CropKind;
}

export interface PlotDef {
  id: string;
  name: string;
  biome: BiomeId;
  siteTag: SiteTag;
  tx: number;
  ty: number;
  w: number;
  h: number;
  doorTx: number;
  doorTy: number;
  needsBridge?: boolean;
  region: RegionId;
  preferredBlueprints?: BlueprintId[];
}

export interface PlotState {
  id: string;
  stage: PlotStage;
  blueprintId: BlueprintId | null;
  permitsGranted: number;
  permitsNeeded: number;
  stageWorkDone: number;
  stageWorkRequired: number;
  woodDelivered: number;
  stoneDelivered: number;
  locked: boolean;
  builtDay: number | null;
  cropStage?: number;
  cropWet?: boolean;
  cropAge?: number;
  damaged?: boolean;
  fireLevel?: number;
  treesRemaining: number;
}

// ============================================================================
// 3. Villagers, Roles, Traits & Utility AI
// ============================================================================

export type RoleId =
  | 'forester'
  | 'farmer'
  | 'carrier'
  | 'herder'
  | 'fisher'
  | 'builder'
  | 'miner'
  | 'trader';

export const ROLE_IDS: readonly RoleId[] = [
  'forester',
  'farmer',
  'carrier',
  'herder',
  'fisher',
  'builder',
  'miner',
  'trader',
] as const;

export type TraitId =
  | 'early_bird'
  | 'craftsman'
  | 'impatient'
  | 'helpful'
  | 'rain_lover'
  | 'night_owl'
  | 'social'
  | 'steady'
  | 'green_thumb'
  | 'strong';

export const TRAIT_IDS: readonly TraitId[] = [
  'early_bird',
  'craftsman',
  'impatient',
  'helpful',
  'rain_lover',
  'night_owl',
  'social',
  'steady',
  'green_thumb',
  'strong',
] as const;

export type ResourceKey =
  | 'wood'
  | 'stone'
  | 'wheat'
  | 'flour'
  | 'veg'
  | 'fruit'
  | 'fish'
  | 'wool'
  | 'flowers';

export const RESOURCE_KEYS: readonly ResourceKey[] = [
  'wood',
  'stone',
  'wheat',
  'flour',
  'veg',
  'fruit',
  'fish',
  'wool',
  'flowers',
] as const;

export type Resources = Record<ResourceKey, number>;

export function createEmptyResources(): Resources {
  return {
    wood: 0,
    stone: 0,
    wheat: 0,
    flour: 0,
    veg: 0,
    fruit: 0,
    fish: 0,
    wool: 0,
    flowers: 0,
  };
}

export type JobKind =
  | 'clear_plot'
  | 'haul_build'
  | 'build_plot'
  | 'chop_wood'
  | 'mine_stone'
  | 'sow_crop'
  | 'water_crop'
  | 'harvest_crop'
  | 'fill_water'
  | 'mill_flour'
  | 'tend_sheep'
  | 'fish_river'
  | 'haul_goods'
  | 'trade_ship'
  | 'socialize'
  | 'rest'
  | 'douse_fire'
  | 'repair_plot'
  | 'defend_raid';

export interface TraitDef {
  id: TraitId;
  name: string;
  description: string;
  speedMod: number;
  workMod: number;
  moodDecayMod: number;
  assistBonus: number;
  rainBonus: number;
  morningBonus: number;
  nightBonus: number;
  preferredJobs: JobKind[];
}

export interface Job {
  id: string;
  kind: JobKind;
  title: string;
  plotId?: string;
  targetTx: number;
  targetTy: number;
  duration: number;
  basePriority: number;
  roleAffinity: RoleId[];
  resource?: ResourceKey;
  maxWorkers: number;
}

export interface VillagerState {
  id: string;
  name: string;
  role: RoleId;
  hair: HumanHairStyle;
  traits: TraitId[];
  energy: number; // 0..100
  mood: number; // 0..100
  skills: Partial<Record<RoleId, number>>; // 0..100
  homePlotId: string | null;
  homeBiome: BiomeId;
  tx: number;
  ty: number;
  px: number;
  py: number;
  path: number[]; // encoded tile indices: ty * COLS + tx
  job: Job | null;
  jobElapsed: number;
  cargo: ResourceKey | null;
  water: number;
  left: boolean;
  finished: number;
  buddyName: string | null;
  arrivedDay: number;
  stalledTicks: number;
}

// ============================================================================
// 4. Autonomous Planner, Journal, Climate, Incident & Save
// ============================================================================

export interface Proposal {
  plotId: string;
  blueprintId: BlueprintId;
  score: number;
  reason: string;
  biome: BiomeId;
}

export interface ActivePlan {
  plotId: string;
  blueprintId: BlueprintId;
  alternatives: Proposal[];
  locked: boolean;
}

export type SeasonName = '春' | '夏' | '秋' | '冬';
export type WeatherKind = '晴' | '阴' | '雨' | '雪';

export interface ClimateState {
  dayOfYear: number;
  month: number;
  season: SeasonName;
  hour: number;
  weather: WeatherKind;
}

export type TaskResult = '完成' | '休息' | '失约';

export interface DayEntry {
  day: number;
  title: string;
  result?: TaskResult;
  extras: { name: string; done: boolean }[];
}

export interface JournalState {
  current: DayEntry;
  history: DayEntry[];
  repeat: string;
  totalCompleted: number;
  totalFlowers: number;
  totalMisses: number;
  lastClaimDay: number;
  permitsAvailable: number;
}

export interface RaiderState {
  x: number;
  y: number;
  kind: 'goblin' | 'skeleton';
  retreating: boolean;
}

export interface IncidentState {
  active: boolean;
  severity: number;
  firePlotIds: string[];
  responding: boolean;
  startedTick: number;
  raiders: RaiderState[];
}

export type VillageEventCategory =
  | 'build'
  | 'villager'
  | 'work'
  | 'incident'
  | 'life';

export interface VillageEvent {
  tick: number;
  day: number;
  text: string;
  category: VillageEventCategory;
  tx?: number;
  ty?: number;
}

export interface WorldSettings {
  popSoftCap: number; // default 40, adjustable 12..80
  autoDirectorInCompact: boolean;
  fpsCap: 8 | 30;
}

export const DEFAULT_WORLD_SETTINGS: Readonly<WorldSettings> = {
  popSoftCap: 40,
  autoDirectorInCompact: true,
  fpsCap: 30,
};

export interface WorldSave {
  version: 4;
  seed: number;
  clock: number;
  day: number;
  resources: Resources;
  plots: Record<string, PlotState>;
  villagers: VillagerState[];
  activePlan: ActivePlan | null;
  journal: JournalState;
  incident: IncidentState | null;
  events: VillageEvent[];
  settings: WorldSettings;
  unlockedBridges: string[];
}
