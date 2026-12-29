import { BLUEPRINTS } from '../blueprints';
import { SeededRng, normalizeSeed } from '../rng';
import {
  CHUNK_TILES,
  CHUNKS_X,
  CHUNKS_Y,
  COLS,
  ROWS,
  TILE,
  tileIndex,
} from '../types';
import type {
  BiomeId,
  BlueprintDef,
  BlueprintId,
  GroundKind,
  PlotDef,
  PlotState,
  RegionId,
  SiteTag,
} from '../types';
import { connectPlotToRoadNetwork } from './roads';

export interface WorldTree {
  id: number;
  tx: number;
  ty: number;
  px: number;
  py: number;
  kind: 'pine' | 'apple' | 'oak';
  scale: number;
  chunkIdx: number;
  plotId?: string;
  felled: boolean;
}

export interface WorldRock {
  id: number;
  tx: number;
  ty: number;
  px: number;
  py: number;
  chunkIdx: number;
  plotId?: string;
  cleared: boolean;
}

export const BIOME_VIEWS: Record<
  BiomeId | 'overview',
  { x: number; y: number; zoom: number; label: string }
> = {
  overview: { x: 1920, y: 1280, zoom: 0.34, label: '全景' },
  valley: { x: 124 * TILE, y: 80 * TILE, zoom: 1.0, label: '溪桥河谷' },
  meadow: { x: 52 * TILE, y: 82 * TILE, zoom: 0.9, label: '西岸牧原' },
  harbor: { x: 108 * TILE, y: 132 * TILE, zoom: 0.85, label: '南湾溪港' },
  pinewood: { x: 86 * TILE, y: 28 * TILE, zoom: 0.85, label: '北岭松林' },
  glade: { x: 202 * TILE, y: 94 * TILE, zoom: 0.9, label: '东隅林湖' },
  highland: { x: 144 * TILE, y: 36 * TILE, zoom: 0.9, label: '青岩高地' },
};

const TOTAL_TILES = COLS * ROWS;
const TOTAL_CHUNKS = CHUNKS_X * CHUNKS_Y;

const GROUND_LIST: readonly GroundKind[] = [
  'water',
  'bank',
  'grass',
  'meadow',
  'forest_floor',
  'stone_ground',
  'path',
  'cobble',
  'field',
  'deck',
] as const;

const GROUND_TO_CODE: Record<GroundKind, number> = {
  water: 0,
  bank: 1,
  grass: 2,
  meadow: 3,
  forest_floor: 4,
  stone_ground: 5,
  path: 6,
  cobble: 7,
  field: 8,
  deck: 9,
};

const BIOME_LIST: readonly BiomeId[] = [
  'valley',
  'meadow',
  'harbor',
  'pinewood',
  'glade',
  'highland',
] as const;

const BIOME_TO_CODE: Record<BiomeId, number> = {
  valley: 0,
  meadow: 1,
  harbor: 2,
  pinewood: 3,
  glade: 4,
  highland: 5,
};

const BRIDGE_LATITUDES = [40, 61, 80, 119] as const;
const FOOTSTEP_WEAR_THRESHOLD = 18;

const CARDINAL_4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

interface PlotSpec {
  id: string;
  name: string;
  biome: BiomeId;
  region: RegionId;
  siteTag: SiteTag;
  w: number;
  h: number;
  tx: number;
  ty: number;
  doorSide: 'north' | 'south' | 'east' | 'west';
  needsBridge: boolean;
  anchor?: 'river_bridge' | 'river_east' | 'river_west';
  preferredBlueprints?: BlueprintId[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function isRoadKind(kind: GroundKind): boolean {
  return kind === 'path' || kind === 'cobble' || kind === 'deck';
}

function isWalkableFarmOrOpen(bp?: BlueprintDef): boolean {
  if (!bp) return false;
  if (bp.id === 'town_plaza' || bp.id === 'sheep_ranch') return true;
  if (bp.category === 'farm' && bp.id !== 'stone_well') return true;
  return false;
}

function isFieldBlueprint(bp?: BlueprintDef): boolean {
  if (!bp) return false;
  return (
    bp.id === 'wheat_field' ||
    bp.id === 'cabbage_field' ||
    bp.id === 'pumpkin_field' ||
    bp.id === 'flower_garden'
  );
}

export class WorldMap {
  readonly seed: number;
  readonly plots: PlotDef[];
  readonly plotMap: Map<string, PlotDef>;
  readonly trees: WorldTree[];
  readonly rocks: WorldRock[];
  readonly campTile: { tx: number; ty: number };
  readonly arrivalTile: { tx: number; ty: number };

  private readonly ground: Uint8Array;
  private readonly baseGround: Uint8Array;
  private readonly biomeGrid: Uint8Array;
  private readonly blocked: Uint8Array;
  private readonly footsteps: Uint8Array;

  private readonly riverCenter: Float32Array;
  private readonly riverLeft: Int16Array;
  private readonly riverRight: Int16Array;
  private readonly lakeCx: number;
  private readonly lakeCy: number;

  private readonly chunkTrees: WorldTree[][];
  private readonly chunkRocks: WorldRock[][];
  private readonly plotTrees: Map<string, WorldTree[]>;
  private readonly plotRocks: Map<string, WorldRock[]>;
  private readonly ambientTreeByTile: Map<number, WorldTree>;

  private readonly dirtyChunks: Set<number>;
  private readonly roadTiles: Set<number>;
  private readonly builtBridgeIds: Set<string>;
  private readonly connectedRoadPlotIds: Set<string>;

  private readonly waterGatherSpots: { tx: number; ty: number }[];
  private readonly fishGatherSpots: { tx: number; ty: number }[];
  private readonly stoneGroundSpots: { tx: number; ty: number }[];

  constructor(seed = 20261226) {
    this.seed = normalizeSeed(seed);
    const rng = new SeededRng(this.seed);

    this.ground = new Uint8Array(TOTAL_TILES);
    this.baseGround = new Uint8Array(TOTAL_TILES);
    this.biomeGrid = new Uint8Array(TOTAL_TILES);
    this.blocked = new Uint8Array(TOTAL_TILES);
    this.footsteps = new Uint8Array(TOTAL_TILES);

    this.riverCenter = new Float32Array(ROWS);
    this.riverLeft = new Int16Array(ROWS);
    this.riverRight = new Int16Array(ROWS);

    this.chunkTrees = Array.from({ length: TOTAL_CHUNKS }, () => []);
    this.chunkRocks = Array.from({ length: TOTAL_CHUNKS }, () => []);
    this.plotTrees = new Map();
    this.plotRocks = new Map();
    this.ambientTreeByTile = new Map();

    this.dirtyChunks = new Set();
    this.roadTiles = new Set();
    this.builtBridgeIds = new Set();
    this.connectedRoadPlotIds = new Set();

    this.campTile = { tx: 124, ty: 80 };
    this.arrivalTile = { tx: 180, ty: 68 };

    // 1. Deterministic river & eastern lake geometry
    const riverPhase1 = rng.next() * Math.PI * 2;
    const riverPhase2 = rng.next() * Math.PI * 2;
    const riverOffset = (rng.next() - 0.5) * 2.2;
    const biomePhaseA = rng.next() * Math.PI * 2;
    const biomePhaseB = rng.next() * Math.PI * 2;

    this.lakeCx = 204 + (rng.next() - 0.5) * 1.6;
    this.lakeCy = 96 + (rng.next() - 0.5) * 1.6;
    const lakePhase1 = rng.next() * Math.PI * 2;
    const lakePhase2 = rng.next() * Math.PI * 2;

    this.generateRiverProfile(riverPhase1, riverPhase2, riverOffset);
    this.generateBiomes(biomePhaseA, biomePhaseB);
    this.generateTerrain(rng, lakePhase1, lakePhase2);

    // 2. Place curated ~85 non-overlapping plots across all 6 biomes
    this.plots = this.createPlots();
    this.plotMap = new Map(this.plots.map((p) => [p.id, p]));

    // 3. Carve starter camp clearing & short initial trail
    this.paintStarterCamp();

    // 4. Snapshot base ground before any runtime plot changes
    this.baseGround.set(this.ground);

    // 5. Populate plot thicket trees, ambient scenic trees (1800-2800), and rocks
    this.trees = [];
    this.rocks = [];
    this.populateTreesAndRocks(rng);

    // 6. Precompute fast gather spots (water, fish, stone fallback)
    this.waterGatherSpots = [];
    this.fishGatherSpots = [];
    this.stoneGroundSpots = [];
    this.buildGatherCaches();

    // Mark all chunks dirty initially so first render draws fresh terrain
    for (let i = 0; i < TOTAL_CHUNKS; i += 1) {
      this.dirtyChunks.add(i);
    }
  }

  // --------------------------------------------------------------------------
  // Required Public Queries
  // --------------------------------------------------------------------------

  groundAt(tx: number, ty: number): GroundKind {
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) {
      return 'water';
    }
    return GROUND_LIST[this.ground[ty * COLS + tx]];
  }

  biomeAt(tx: number, ty: number): BiomeId {
    const cx = clamp(Math.trunc(tx), 0, COLS - 1);
    const cy = clamp(Math.trunc(ty), 0, ROWS - 1);
    return BIOME_LIST[this.biomeGrid[cy * COLS + cx]];
  }

  isWalkable(tx: number, ty: number): boolean {
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) {
      return false;
    }
    const idx = ty * COLS + tx;
    if (this.blocked[idx] !== 0) return false;
    return this.ground[idx] !== GROUND_TO_CODE.water;
  }

  getMoveCost(tx: number, ty: number): number {
    if (!this.isWalkable(tx, ty)) return 0;
    const code = this.ground[ty * COLS + tx];
    if (code === GROUND_TO_CODE.cobble || code === GROUND_TO_CODE.deck) {
      return 0.85;
    }
    if (code === GROUND_TO_CODE.path) {
      return 1.0;
    }
    if (code === GROUND_TO_CODE.field) {
      return 1.8;
    }
    return 2.1;
  }

  getPlotDef(id: string): PlotDef | undefined {
    return this.plotMap.get(id);
  }

  getChunkTrees(cx: number, cy: number): WorldTree[] {
    if (cx < 0 || cx >= CHUNKS_X || cy < 0 || cy >= CHUNKS_Y) return [];
    return this.chunkTrees[cy * CHUNKS_X + cx];
  }

  getChunkRocks(cx: number, cy: number): WorldRock[] {
    if (cx < 0 || cx >= CHUNKS_X || cy < 0 || cy >= CHUNKS_Y) return [];
    return this.chunkRocks[cy * CHUNKS_X + cx];
  }

  getPlotTrees(plotId: string): WorldTree[] {
    return this.plotTrees.get(plotId) ?? [];
  }

  hasBridgeToWest(): boolean {
    return this.builtBridgeIds.size > 0;
  }

  isSameBank(ax: number, ay: number, bx: number, by: number): boolean {
    const rA = this.riverCenter[clamp(Math.trunc(ay), 0, ROWS - 1)];
    const rB = this.riverCenter[clamp(Math.trunc(by), 0, ROWS - 1)];
    return (ax < rA) === (bx < rB);
  }

  getRoadTileIndices(): ReadonlySet<number> {
    return this.roadTiles;
  }

  setGround(tx: number, ty: number, kind: GroundKind): void {
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;
    const idx = ty * COLS + tx;
    const nextCode = GROUND_TO_CODE[kind];
    if (this.ground[idx] === nextCode) return;

    this.ground[idx] = nextCode;
    if (isRoadKind(kind)) {
      this.roadTiles.add(idx);
    } else {
      this.roadTiles.delete(idx);
    }
    this.markTileDirty(tx, ty);
  }

  clearAmbientTreeAt(tx: number, ty: number): void {
    const tree = this.ambientTreeByTile.get(tileIndex(tx, ty));
    if (tree && !tree.felled) {
      tree.felled = true;
      this.markTileDirty(tx, ty);
    }
  }

  // --------------------------------------------------------------------------
  // Plot State Application & Dynamic World Mutation
  // --------------------------------------------------------------------------

  applyPlotState(plotDef: PlotDef, state: PlotState, bp?: BlueprintDef): void {
    const resolvedBp = bp ?? (state.blueprintId ? BLUEPRINTS[state.blueprintId] : undefined);
    const isBridge =
      plotDef.siteTag === 'river_crossing' || resolvedBp?.category === 'bridge';

    // 1. Update plot thicket trees according to stage & treesRemaining
    const pTrees = this.plotTrees.get(plotDef.id);
    if (pTrees && pTrees.length > 0) {
      let keepStanding = pTrees.length;
      if (state.stage === 'wild' || state.stage === 'planned') {
        keepStanding = pTrees.length;
      } else if (state.stage === 'clearing') {
        keepStanding = clamp(Math.ceil(state.treesRemaining), 0, pTrees.length);
      } else {
        keepStanding = 0;
      }
      for (let i = 0; i < pTrees.length; i += 1) {
        const shouldFell = i >= keepStanding;
        if (pTrees[i].felled !== shouldFell) {
          pTrees[i].felled = shouldFell;
          this.markTileDirty(pTrees[i].tx, pTrees[i].ty);
        }
      }
    }

    // 2. Update plot rocks
    const pRocks = this.plotRocks.get(plotDef.id);
    if (pRocks && pRocks.length > 0) {
      const shouldClear =
        state.stage === 'foundation' ||
        state.stage === 'framing' ||
        state.stage === 'built';
      for (let i = 0; i < pRocks.length; i += 1) {
        if (pRocks[i].cleared !== shouldClear) {
          pRocks[i].cleared = shouldClear;
          this.markTileDirty(pRocks[i].tx, pRocks[i].ty);
        }
      }
    }

    // 3. Handle bridge plots vs land plots
    if (isBridge) {
      if (state.stage === 'built') {
        this.builtBridgeIds.add(plotDef.id);
        for (let y = plotDef.ty; y < plotDef.ty + plotDef.h; y += 1) {
          for (let x = plotDef.tx; x < plotDef.tx + plotDef.w; x += 1) {
            const idx = tileIndex(x, y);
            this.blocked[idx] = 0;
            this.setGround(x, y, 'deck');
          }
        }
        // Ensure both west and east landing pads are walkable path tiles
        const midY = plotDef.ty + Math.floor(plotDef.h / 2);
        for (let y = plotDef.ty; y < plotDef.ty + plotDef.h; y += 1) {
          const westX = plotDef.tx - 1;
          const eastX = plotDef.tx + plotDef.w;
          if (westX >= 1) {
            this.blocked[tileIndex(westX, y)] = 0;
            if (this.groundAt(westX, y) === 'water' || y === midY) {
              this.setGround(westX, y, 'path');
            }
          }
          if (eastX < COLS - 1) {
            this.blocked[tileIndex(eastX, y)] = 0;
            if (this.groundAt(eastX, y) === 'water' || y === midY) {
              this.setGround(eastX, y, 'path');
            }
          }
        }
        // Short dirt landing stub extending onto west bank for immediate road seeding
        for (let step = 1; step <= 3; step += 1) {
          const wx = plotDef.tx - step;
          if (wx >= 1 && this.groundAt(wx, midY) !== 'water') {
            this.setGround(wx, midY, 'path');
            this.clearAmbientTreeAt(wx, midY);
          }
        }
        if (!this.connectedRoadPlotIds.has(plotDef.id)) {
          this.connectedRoadPlotIds.add(plotDef.id);
          connectPlotToRoadNetwork(this, plotDef);
        }
      } else {
        this.builtBridgeIds.delete(plotDef.id);
        // Restore base river water tiles while unbuilt
        for (let y = plotDef.ty; y < plotDef.ty + plotDef.h; y += 1) {
          for (let x = plotDef.tx; x < plotDef.tx + plotDef.w; x += 1) {
            const idx = tileIndex(x, y);
            this.blocked[idx] = 0;
            const origKind = GROUND_LIST[this.baseGround[idx]];
            this.setGround(x, y, origKind);
          }
        }
      }
      return;
    }

    // 4. Non-bridge plots
    const doorIdx = tileIndex(plotDef.doorTx, plotDef.doorTy);
    this.blocked[doorIdx] = 0;

    if (state.stage === 'built') {
      const interiorWalkable = isWalkableFarmOrOpen(resolvedBp);
      const paintField = isFieldBlueprint(resolvedBp);
      const paintPlazaCobble = resolvedBp?.id === 'town_plaza';

      for (let y = plotDef.ty; y < plotDef.ty + plotDef.h; y += 1) {
        for (let x = plotDef.tx; x < plotDef.tx + plotDef.w; x += 1) {
          const idx = tileIndex(x, y);
          this.blocked[idx] = interiorWalkable || idx === doorIdx ? 0 : 1;
          if (paintField) {
            this.setGround(x, y, 'field');
          } else if (paintPlazaCobble) {
            this.setGround(x, y, 'cobble');
          } else {
            this.markTileDirty(x, y);
          }
        }
      }

      if (!this.connectedRoadPlotIds.has(plotDef.id)) {
        this.connectedRoadPlotIds.add(plotDef.id);
        connectPlotToRoadNetwork(this, plotDef);
      }
    } else {
      // Wild, planned, clearing, foundation, framing: interior stays walkable for workers
      for (let y = plotDef.ty; y < plotDef.ty + plotDef.h; y += 1) {
        for (let x = plotDef.tx; x < plotDef.tx + plotDef.w; x += 1) {
          const idx = tileIndex(x, y);
          if (this.blocked[idx] !== 0) {
            this.blocked[idx] = 0;
          }
          if (state.stage === 'wild') {
            const origKind = GROUND_LIST[this.baseGround[idx]];
            if (this.ground[idx] !== this.baseGround[idx]) {
              this.setGround(x, y, origKind);
            }
          } else {
            this.markTileDirty(x, y);
          }
        }
      }
    }
  }

  // --------------------------------------------------------------------------
  // Footstep Wear-In & Dirty Chunk Tracking
  // --------------------------------------------------------------------------

  recordFootstep(tx: number, ty: number): void {
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;
    const idx = ty * COLS + tx;
    if (this.blocked[idx] !== 0) return;

    const code = this.ground[idx];
    if (
      code !== GROUND_TO_CODE.grass &&
      code !== GROUND_TO_CODE.meadow &&
      code !== GROUND_TO_CODE.forest_floor
    ) {
      return;
    }

    const count = this.footsteps[idx] + 1;
    this.footsteps[idx] = count > 255 ? 255 : count;
    if (count >= FOOTSTEP_WEAR_THRESHOLD) {
      this.setGround(tx, ty, 'path');
    }
  }

  markTileDirty(tx: number, ty: number): void {
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    this.markChunkDirty(cx, cy);

    // Also mark adjacent chunk if tile lies on a 1-tile chunk seam for smooth transitions
    const lx = tx - cx * CHUNK_TILES;
    const ly = ty - cy * CHUNK_TILES;
    if (lx === 0 && cx > 0) this.markChunkDirty(cx - 1, cy);
    else if (lx === CHUNK_TILES - 1 && cx + 1 < CHUNKS_X) this.markChunkDirty(cx + 1, cy);
    if (ly === 0 && cy > 0) this.markChunkDirty(cx, cy - 1);
    else if (ly === CHUNK_TILES - 1 && cy + 1 < CHUNKS_Y) this.markChunkDirty(cx, cy + 1);
  }

  markChunkDirty(cx: number, cy: number): void {
    if (cx < 0 || cx >= CHUNKS_X || cy < 0 || cy >= CHUNKS_Y) return;
    this.dirtyChunks.add(cy * CHUNKS_X + cx);
  }

  consumeDirtyChunks(): number[] {
    if (this.dirtyChunks.size === 0) return [];
    const list = Array.from(this.dirtyChunks);
    this.dirtyChunks.clear();
    return list;
  }

  // --------------------------------------------------------------------------
  // Gather Spots & Nearest Walkable
  // --------------------------------------------------------------------------

  getGatherSpots(
    kind: 'wood' | 'stone' | 'water' | 'fish',
    nearTx: number,
    nearTy: number,
    limit = 8,
  ): { tx: number; ty: number }[] {
    const bridged = this.hasBridgeToWest();
    const candidates: { tx: number; ty: number; dSq: number }[] = [];

    if (kind === 'wood') {
      for (let i = 0; i < this.trees.length; i += 1) {
        const t = this.trees[i];
        if (t.felled || t.plotId) continue;
        if (!this.isWalkable(t.tx, t.ty)) continue;
        if (!bridged && !this.isSameBank(nearTx, nearTy, t.tx, t.ty)) continue;
        const dx = t.tx - nearTx;
        const dy = t.ty - nearTy;
        candidates.push({ tx: t.tx, ty: t.ty, dSq: dx * dx + dy * dy });
      }
      // Fallback to any unfelled tree if ambient trees were somehow exhausted
      if (candidates.length === 0) {
        for (let i = 0; i < this.trees.length; i += 1) {
          const t = this.trees[i];
          if (t.felled || !this.isWalkable(t.tx, t.ty)) continue;
          if (!bridged && !this.isSameBank(nearTx, nearTy, t.tx, t.ty)) continue;
          const dx = t.tx - nearTx;
          const dy = t.ty - nearTy;
          candidates.push({ tx: t.tx, ty: t.ty, dSq: dx * dx + dy * dy });
        }
      }
    } else if (kind === 'stone') {
      for (let i = 0; i < this.rocks.length; i += 1) {
        const r = this.rocks[i];
        if (r.cleared || !this.isWalkable(r.tx, r.ty)) continue;
        if (!bridged && !this.isSameBank(nearTx, nearTy, r.tx, r.ty)) continue;
        const dx = r.tx - nearTx;
        const dy = r.ty - nearTy;
        candidates.push({ tx: r.tx, ty: r.ty, dSq: dx * dx + dy * dy });
      }
      if (candidates.length < limit) {
        for (let i = 0; i < this.stoneGroundSpots.length; i += 1) {
          const s = this.stoneGroundSpots[i];
          if (!this.isWalkable(s.tx, s.ty)) continue;
          if (!bridged && !this.isSameBank(nearTx, nearTy, s.tx, s.ty)) continue;
          const dx = s.tx - nearTx;
          const dy = s.ty - nearTy;
          candidates.push({ tx: s.tx, ty: s.ty, dSq: dx * dx + dy * dy + 25 });
        }
      }
    } else if (kind === 'water') {
      for (let i = 0; i < this.waterGatherSpots.length; i += 1) {
        const s = this.waterGatherSpots[i];
        if (!this.isWalkable(s.tx, s.ty)) continue;
        if (!bridged && !this.isSameBank(nearTx, nearTy, s.tx, s.ty)) continue;
        const dx = s.tx - nearTx;
        const dy = s.ty - nearTy;
        candidates.push({ tx: s.tx, ty: s.ty, dSq: dx * dx + dy * dy });
      }
    } else {
      for (let i = 0; i < this.fishGatherSpots.length; i += 1) {
        const s = this.fishGatherSpots[i];
        if (!this.isWalkable(s.tx, s.ty)) continue;
        if (!bridged && !this.isSameBank(nearTx, nearTy, s.tx, s.ty)) continue;
        const dx = s.tx - nearTx;
        const dy = s.ty - nearTy;
        candidates.push({ tx: s.tx, ty: s.ty, dSq: dx * dx + dy * dy });
      }
    }

    candidates.sort((a, b) => a.dSq - b.dSq);
    const out: { tx: number; ty: number }[] = [];
    const seen = new Set<number>();
    const maxOut = Math.max(1, limit);
    for (let i = 0; i < candidates.length && out.length < maxOut; i += 1) {
      const c = candidates[i];
      const key = tileIndex(c.tx, c.ty);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ tx: c.tx, ty: c.ty });
    }
    return out;
  }

  findNearestWalkable(tx: number, ty: number, maxRadius = 16): { tx: number; ty: number } {
    const cx = clamp(Math.trunc(tx), 0, COLS - 1);
    const cy = clamp(Math.trunc(ty), 0, ROWS - 1);
    if (this.isWalkable(cx, cy)) {
      return { tx: cx, ty: cy };
    }
    for (let r = 1; r <= maxRadius; r += 1) {
      let bestX = -1;
      let bestY = -1;
      let bestDistSq = Number.POSITIVE_INFINITY;
      for (let dy = -r; dy <= r; dy += 1) {
        const ny = cy + dy;
        if (ny < 0 || ny >= ROWS) continue;
        const stepX = Math.abs(dy) === r ? 1 : r * 2;
        for (let dx = -r; dx <= r; dx += stepX) {
          const nx = cx + dx;
          if (nx < 0 || nx >= COLS) continue;
          if (!this.isWalkable(nx, ny)) continue;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestX = nx;
            bestY = ny;
          }
        }
      }
      if (bestX !== -1) {
        return { tx: bestX, ty: bestY };
      }
    }
    return { tx: this.campTile.tx, ty: this.campTile.ty };
  }

  // --------------------------------------------------------------------------
  // Procedural World Generation Internals
  // --------------------------------------------------------------------------

  private generateRiverProfile(phase1: number, phase2: number, offset: number): void {
    for (let ty = 0; ty < ROWS; ty += 1) {
      const center =
        90 +
        offset +
        Math.sin(ty * 0.045 + phase1) * 3.6 +
        Math.sin(ty * 0.11 + phase2) * 1.2;

      let halfWidth = 2.25 + 0.3 * Math.sin(ty * 0.08 + phase2);

      // Gentle narrows near the 4 bridge crossings so a w=6 bridge cleanly spans water
      for (let b = 0; b < BRIDGE_LATITUDES.length; b += 1) {
        const dist = Math.abs(ty - (BRIDGE_LATITUDES[b] + 1));
        if (dist <= 3) {
          halfWidth = Math.min(halfWidth, 1.95 + dist * 0.1);
        }
      }

      // Scenic estuary widening south of ty = 123
      if (ty >= 123) {
        const t = (ty - 123) / (ROWS - 123);
        halfWidth = 2.2 + t * t * 18.5;
      }

      const left = Math.round(center - halfWidth);
      const right = Math.round(center + halfWidth);
      // Guarantee at least 4 contiguous water tiles at every latitude so west & east
      // are strictly separated until a bridge is built
      const minLeft = Math.min(left, Math.round(center) - 2);
      const maxRight = Math.max(right, minLeft + 3);

      this.riverCenter[ty] = center;
      this.riverLeft[ty] = clamp(minLeft, 10, COLS - 20);
      this.riverRight[ty] = clamp(maxRight, this.riverLeft[ty] + 3, COLS - 12);
    }

    // Snap exact 4-tile water width right under the 4 bridge plots (3 rows high)
    for (let b = 0; b < BRIDGE_LATITUDES.length; b += 1) {
      const topY = BRIDGE_LATITUDES[b];
      const anchorCenter = Math.round(this.riverCenter[topY + 1]);
      const bridgeLeft = anchorCenter - 2;
      const bridgeRight = anchorCenter + 1;
      for (let dy = 0; dy < 3; dy += 1) {
        const y = topY + dy;
        this.riverCenter[y] = anchorCenter;
        this.riverLeft[y] = bridgeLeft;
        this.riverRight[y] = bridgeRight;
      }
    }
  }

  private generateBiomes(phaseA: number, phaseB: number): void {
    for (let ty = 0; ty < ROWS; ty += 1) {
      const rc = this.riverCenter[ty];
      for (let tx = 0; tx < COLS; tx += 1) {
        const w1 = Math.sin(tx * 0.075 + phaseA) * 1.6 + Math.cos(ty * 0.085 + phaseB) * 1.6;
        const w2 = Math.cos(tx * 0.065 + phaseB) * 1.6 + Math.sin(ty * 0.08 + phaseA) * 1.6;

        let biome: BiomeId;
        if (tx >= rc) {
          // East of river
          if (ty < 16 + w2 * 0.45) {
            biome = 'pinewood';
          } else if (
            (tx >= 171 + w1 && ty >= 22 + w2 && ty <= 142 + w2) ||
            tx >= 186 + w1
          ) {
            biome = 'glade';
          } else if (ty >= 113 + w2) {
            biome = 'harbor';
          } else if (ty < 52 + w2) {
            if (tx >= 113 + w1 && tx < 171 + w1 && ty >= 17 + w2 * 0.5) {
              biome = 'highland';
            } else {
              biome = 'pinewood';
            }
          } else {
            biome = 'valley';
          }
        } else {
          // West of river
          if (ty < 44 + w2) {
            biome = 'pinewood';
          } else if (ty >= 117 + w2 && (tx >= 32 + w1 || ty >= 128 + w2)) {
            biome = 'harbor';
          } else {
            biome = 'meadow';
          }
        }

        this.biomeGrid[ty * COLS + tx] = BIOME_TO_CODE[biome];
      }
    }
  }

  private generateTerrain(rng: SeededRng, lakePhase1: number, lakePhase2: number): void {
    const waterCode = GROUND_TO_CODE.water;
    const bankCode = GROUND_TO_CODE.bank;

    // Pass 1: base biome turf + river water + eastern lake + southern bay inlet
    for (let ty = 0; ty < ROWS; ty += 1) {
      const rL = this.riverLeft[ty];
      const rR = this.riverRight[ty];

      for (let tx = 0; tx < COLS; tx += 1) {
        const idx = ty * COLS + tx;

        // Main river
        if (tx >= rL && tx <= rR) {
          this.ground[idx] = waterCode;
          continue;
        }

        // Scenic southeastern harbor bay cove along the very bottom edge (ty >= 151)
        if (ty >= 150 && tx >= rR && tx <= 144) {
          const coveDepth = Math.sin(((tx - rR) / Math.max(1, 144 - rR)) * Math.PI) * 5;
          if (ty >= 155 - coveDepth) {
            this.ground[idx] = waterCode;
            continue;
          }
        }

        // Eastern lake in glade (around tx=192..216, ty=84..108)
        const ldx = tx - this.lakeCx;
        const ldy = ty - this.lakeCy;
        const angle = Math.atan2(ldy, ldx);
        const mod =
          1 +
          0.08 * Math.sin(angle * 3 + lakePhase1) +
          0.05 * Math.cos(angle * 5 + lakePhase2);
        const nx = ldx / (10.5 * mod);
        const ny = ldy / (9.4 * mod);
        if (nx * nx + ny * ny <= 1.0) {
          this.ground[idx] = waterCode;
          continue;
        }

        // Land turf by biome with subtle organic texture patches
        const bCode = this.biomeGrid[idx];
        const patch =
          Math.sin(tx * 0.21 + ty * 0.13 + lakePhase1) *
          Math.cos(tx * 0.11 - ty * 0.19 + lakePhase2);

        if (bCode === BIOME_TO_CODE.valley) {
          this.ground[idx] = patch > 0.55 ? GROUND_TO_CODE.meadow : GROUND_TO_CODE.grass;
        } else if (bCode === BIOME_TO_CODE.meadow) {
          this.ground[idx] = patch < -0.5 ? GROUND_TO_CODE.grass : GROUND_TO_CODE.meadow;
        } else if (bCode === BIOME_TO_CODE.harbor) {
          this.ground[idx] = patch > 0.6 ? GROUND_TO_CODE.bank : GROUND_TO_CODE.grass;
        } else if (bCode === BIOME_TO_CODE.pinewood) {
          this.ground[idx] =
            ty < 16 && patch > 0.35 ? GROUND_TO_CODE.stone_ground : GROUND_TO_CODE.forest_floor;
        } else if (bCode === BIOME_TO_CODE.glade) {
          const distLake = Math.hypot(ldx, ldy);
          if (distLake < 18) {
            this.ground[idx] = patch > 0.2 ? GROUND_TO_CODE.meadow : GROUND_TO_CODE.grass;
          } else {
            this.ground[idx] = GROUND_TO_CODE.forest_floor;
          }
        } else {
          // highland
          this.ground[idx] = patch > -0.15 ? GROUND_TO_CODE.stone_ground : GROUND_TO_CODE.grass;
        }
      }
    }

    // Pass 2: paint sandy/pebbly shoreline 'bank' around water tiles
    for (let ty = 1; ty < ROWS - 1; ty += 1) {
      for (let tx = 1; tx < COLS - 1; tx += 1) {
        const idx = ty * COLS + tx;
        if (this.ground[idx] === waterCode) continue;

        let touchesWater = false;
        let nearWater2 = false;
        for (let dy = -2; dy <= 2; dy += 1) {
          const ny = ty + dy;
          if (ny < 0 || ny >= ROWS) continue;
          for (let dx = -2; dx <= 2; dx += 1) {
            const nx = tx + dx;
            if (nx < 0 || nx >= COLS) continue;
            if (this.ground[ny * COLS + nx] === waterCode) {
              if (Math.abs(dx) <= 1 && Math.abs(dy) <= 1) {
                touchesWater = true;
              } else {
                nearWater2 = true;
              }
            }
          }
        }

        if (touchesWater) {
          this.ground[idx] = bankCode;
        } else if (nearWater2 && (ty >= 116 || rng.next() < 0.32)) {
          this.ground[idx] = bankCode;
        }
      }
    }
  }

  private createPlots(): PlotDef[] {
    const specs: PlotSpec[] = [
      // ==================== VALLEY (17 plots, east bank, needsBridge: false) ====================
      {
        id: 'v_bridge_main',
        name: '溪桥主渡',
        biome: 'valley',
        region: 'east',
        siteTag: 'river_crossing',
        w: 6,
        h: 3,
        tx: 0,
        ty: 80,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_bridge',
        preferredBlueprints: ['wood_bridge', 'stone_bridge'],
      },
      {
        id: 'v_bridge_upper',
        name: '北溪渡口',
        biome: 'valley',
        region: 'east',
        siteTag: 'river_crossing',
        w: 6,
        h: 3,
        tx: 0,
        ty: 61,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_bridge',
        preferredBlueprints: ['stone_bridge', 'wood_bridge'],
      },
      {
        id: 'v_shore_1',
        name: '东岸渔湾',
        biome: 'valley',
        region: 'east',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 71,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['fishing_pier', 'fish_market'],
      },
      {
        id: 'v_shore_2',
        name: '溪畔渡滩',
        biome: 'valley',
        region: 'east',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 91,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['fish_market', 'fishing_pier'],
      },
      {
        id: 'v_plaza_center',
        name: '溪谷中心坪',
        biome: 'valley',
        region: 'east',
        siteTag: 'plaza',
        w: 8,
        h: 6,
        tx: 132,
        ty: 77,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['town_plaza', 'bell_tower'],
      },
      {
        id: 'v_forest_1',
        name: '东谷林缘',
        biome: 'valley',
        region: 'east',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 152,
        ty: 62,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['woodcutter_camp', 'sawmill'],
      },
      {
        id: 'v_forest_2',
        name: '南坡松坞',
        biome: 'valley',
        region: 'east',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 154,
        ty: 94,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['sawmill', 'woodcutter_camp'],
      },
      {
        id: 'v_flat_1',
        name: '营北坡地',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 113,
        ty: 72,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['timber_cabin', 'stone_well'],
      },
      {
        id: 'v_flat_2',
        name: '溪谷麦坡',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 6,
        h: 4,
        tx: 121,
        ty: 69,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['wheat_field', 'cabbage_field'],
      },
      {
        id: 'v_flat_3',
        name: '东谷仓坪',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 131,
        ty: 67,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['east_granary', 'farm_cottage'],
      },
      {
        id: 'v_flat_4',
        name: '溪南菜地',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 6,
        h: 4,
        tx: 112,
        ty: 85,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['cabbage_field', 'wheat_field'],
      },
      {
        id: 'v_flat_5',
        name: '营南暖院',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 122,
        ty: 87,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['timber_cabin', 'farm_cottage'],
      },
      {
        id: 'v_flat_6',
        name: '溪谷酒坊地',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 132,
        ty: 87,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['tavern', 'stone_house'],
      },
      {
        id: 'v_flat_7',
        name: '东坪大院',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 7,
        h: 5,
        tx: 143,
        ty: 76,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['village_manor', 'windmill'],
      },
      {
        id: 'v_flat_8',
        name: '向阳坡台',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 142,
        ty: 64,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['windmill', 'orchard'],
      },
      {
        id: 'v_flat_9',
        name: '花溪田垄',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 142,
        ty: 91,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['pumpkin_field', 'flower_garden'],
      },
      {
        id: 'v_flat_10',
        name: '南谷石坪',
        biome: 'valley',
        region: 'east',
        siteTag: 'flat',
        w: 7,
        h: 5,
        tx: 118,
        ty: 97,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['stone_house', 'village_manor', 'watchtower'],
      },

      // ==================== MEADOW (15 plots, west bank, needsBridge: true) ====================
      {
        id: 'm_shore_1',
        name: '西岸浅滩',
        biome: 'meadow',
        region: 'west',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 70,
        doorSide: 'west',
        needsBridge: true,
        anchor: 'river_west',
      },
      {
        id: 'm_shore_2',
        name: '牧溪渡滩',
        biome: 'meadow',
        region: 'west',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 91,
        doorSide: 'west',
        needsBridge: true,
        anchor: 'river_west',
      },
      {
        id: 'm_plaza',
        name: '西原集市坪',
        biome: 'meadow',
        region: 'west',
        siteTag: 'plaza',
        w: 8,
        h: 6,
        tx: 46,
        ty: 76,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['town_plaza'],
      },
      {
        id: 'm_flat_1',
        name: '桥头转运坪',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 60,
        ty: 78,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['west_warehouse', 'east_granary'],
      },
      {
        id: 'm_flat_2',
        name: '北牧草坡',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 58,
        ty: 62,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['sheep_ranch', 'wheat_field'],
      },
      {
        id: 'm_flat_3',
        name: '南牧麦原',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 58,
        ty: 92,
        doorSide: 'north',
        needsBridge: true,
        preferredBlueprints: ['wheat_field', 'farm_cottage'],
      },
      {
        id: 'm_flat_4',
        name: '微风高坡',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 46,
        ty: 62,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['windmill', 'sheep_ranch'],
      },
      {
        id: 'm_flat_5',
        name: '牧原大院',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 7,
        h: 5,
        tx: 46,
        ty: 91,
        doorSide: 'north',
        needsBridge: true,
        preferredBlueprints: ['village_manor', 'tavern'],
      },
      {
        id: 'm_flat_6',
        name: '西坡果园地',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 32,
        ty: 76,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['orchard', 'pumpkin_field'],
      },
      {
        id: 'm_flat_7',
        name: '金穗西田',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 4,
        tx: 32,
        ty: 62,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['wheat_field', 'cabbage_field'],
      },
      {
        id: 'm_flat_8',
        name: '芳草花地',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 32,
        ty: 91,
        doorSide: 'north',
        needsBridge: true,
        preferredBlueprints: ['flower_garden', 'farm_cottage'],
      },
      {
        id: 'm_flat_9',
        name: '远西牧栏',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 18,
        ty: 74,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['sheep_ranch', 'stone_house'],
      },
      {
        id: 'm_flat_10',
        name: '西岭农舍',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 18,
        ty: 58,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['timber_cabin', 'farm_cottage'],
      },
      {
        id: 'm_flat_11',
        name: '西原庄宅',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 7,
        h: 5,
        tx: 18,
        ty: 92,
        doorSide: 'north',
        needsBridge: true,
        preferredBlueprints: ['village_manor', 'orchard'],
      },
      {
        id: 'm_flat_12',
        name: '南草瓜田',
        biome: 'meadow',
        region: 'west',
        siteTag: 'flat',
        w: 6,
        h: 4,
        tx: 47,
        ty: 104,
        doorSide: 'north',
        needsBridge: true,
        preferredBlueprints: ['pumpkin_field', 'stone_well'],
      },

      // ==================== HARBOR (14 plots: 8 east bank, 6 west bank) ====================
      {
        id: 'h_bridge_south',
        name: '南湾通济桥',
        biome: 'harbor',
        region: 'south',
        siteTag: 'river_crossing',
        w: 6,
        h: 3,
        tx: 0,
        ty: 119,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_bridge',
        preferredBlueprints: ['wood_bridge', 'stone_bridge'],
      },
      {
        id: 'h_shore_e1',
        name: '东港渔栈',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 126,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['fishing_pier', 'fish_market'],
      },
      {
        id: 'h_shore_e2',
        name: '东湾通商泊',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 7,
        h: 4,
        tx: 0,
        ty: 134,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['trade_dock', 'fish_market'],
      },
      {
        id: 'h_shore_e3',
        name: '南口深水坞',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 7,
        h: 4,
        tx: 0,
        ty: 143,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['trade_dock', 'fishing_pier'],
      },
      {
        id: 'h_shore_e4',
        name: '海湾鱼市坪',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 130,
        ty: 143,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['fish_market', 'fishing_pier'],
      },
      {
        id: 'h_shore_w1',
        name: '西港渔埠',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 126,
        doorSide: 'west',
        needsBridge: true,
        anchor: 'river_west',
        preferredBlueprints: ['fishing_pier', 'fish_market'],
      },
      {
        id: 'h_shore_w2',
        name: '西湾大码头',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 7,
        h: 4,
        tx: 0,
        ty: 135,
        doorSide: 'west',
        needsBridge: true,
        anchor: 'river_west',
        preferredBlueprints: ['trade_dock', 'fish_market'],
      },
      {
        id: 'h_shore_w3',
        name: '西口晒网滩',
        biome: 'harbor',
        region: 'south',
        siteTag: 'shore',
        w: 6,
        h: 4,
        tx: 0,
        ty: 144,
        doorSide: 'west',
        needsBridge: true,
        anchor: 'river_west',
        preferredBlueprints: ['fishing_pier', 'fish_market'],
      },
      {
        id: 'h_flat_e1',
        name: '港东客栈坪',
        biome: 'harbor',
        region: 'south',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 124,
        ty: 124,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['tavern', 'stone_house'],
      },
      {
        id: 'h_flat_e2',
        name: '港东货仓地',
        biome: 'harbor',
        region: 'south',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 140,
        ty: 126,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['west_warehouse', 'stone_house'],
      },
      {
        id: 'h_flat_e3',
        name: '东南瞭望岗',
        biome: 'harbor',
        region: 'south',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 154,
        ty: 132,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['watchtower', 'stone_house'],
      },
      {
        id: 'h_flat_w1',
        name: '西港货栈坪',
        biome: 'harbor',
        region: 'south',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 56,
        ty: 124,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['west_warehouse', 'tavern'],
      },
      {
        id: 'h_flat_w2',
        name: '西湾石屋地',
        biome: 'harbor',
        region: 'south',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 44,
        ty: 133,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['stone_house', 'watchtower'],
      },
      {
        id: 'h_flat_w3',
        name: '南湾旅舍坪',
        biome: 'harbor',
        region: 'south',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 44,
        ty: 143,
        doorSide: 'north',
        needsBridge: true,
        preferredBlueprints: ['tavern', 'stone_house'],
      },

      // ==================== PINEWOOD (14 plots: 7 east bank, 7 west bank) ====================
      {
        id: 'p_bridge_north',
        name: '北岭松木桥',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'river_crossing',
        w: 6,
        h: 3,
        tx: 0,
        ty: 40,
        doorSide: 'east',
        needsBridge: false,
        anchor: 'river_bridge',
        preferredBlueprints: ['wood_bridge'],
      },
      {
        id: 'p_forest_e1',
        name: '北溪伐木场',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 0,
        ty: 46,
        doorSide: 'south',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['woodcutter_camp', 'sawmill'],
      },
      {
        id: 'p_forest_e2',
        name: '深松锯木坡',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 0,
        ty: 25,
        doorSide: 'south',
        needsBridge: false,
        anchor: 'river_east',
        preferredBlueprints: ['sawmill', 'woodcutter_camp'],
      },
      {
        id: 'p_forest_e3',
        name: '北麓林营',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'forest',
        w: 6,
        h: 4,
        tx: 120,
        ty: 7,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['woodcutter_camp', 'sawmill'],
      },
      {
        id: 'p_stone_e1',
        name: '北岭岩脉',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'stone',
        w: 6,
        h: 5,
        tx: 138,
        ty: 7,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_quarry'],
      },
      {
        id: 'p_stone_e2',
        name: '青松矿岗',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'stone',
        w: 6,
        h: 5,
        tx: 158,
        ty: 7,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_quarry'],
      },
      {
        id: 'p_flat_e1',
        name: '松林守望坪',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 174,
        ty: 8,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['timber_cabin', 'watchtower'],
      },
      {
        id: 'p_forest_w1',
        name: '西松伐木坪',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'forest',
        w: 6,
        h: 4,
        tx: 64,
        ty: 26,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['woodcutter_camp', 'sawmill'],
      },
      {
        id: 'p_forest_w2',
        name: '幽林原木场',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'forest',
        w: 6,
        h: 4,
        tx: 42,
        ty: 14,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['woodcutter_camp', 'sawmill'],
      },
      {
        id: 'p_stone_w1',
        name: '北岩采石坡',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'stone',
        w: 6,
        h: 5,
        tx: 62,
        ty: 11,
        doorSide: 'south',
        needsBridge: true,
        preferredBlueprints: ['stone_quarry'],
      },
      {
        id: 'p_flat_w1',
        name: '松桥转运坪',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 62,
        ty: 35,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['west_warehouse', 'timber_cabin'],
      },
      {
        id: 'p_flat_w2',
        name: '松涛木屋坪',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 44,
        ty: 27,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['timber_cabin', 'watchtower'],
      },
      {
        id: 'p_flat_w3',
        name: '西北林居',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 24,
        ty: 19,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['timber_cabin', 'watchtower'],
      },
      {
        id: 'p_flat_w4',
        name: '松岗哨坪',
        biome: 'pinewood',
        region: 'north',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 24,
        ty: 33,
        doorSide: 'east',
        needsBridge: true,
        preferredBlueprints: ['watchtower', 'timber_cabin'],
      },

      // ==================== GLADE (13 plots, far east, needsBridge: false) ====================
      {
        id: 'g_lake_north',
        name: '北湖茶坪',
        biome: 'glade',
        region: 'glade',
        siteTag: 'lake',
        w: 5,
        h: 4,
        tx: 201,
        ty: 78,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['tea_pavilion'],
      },
      {
        id: 'g_lake_west',
        name: '西湖映月坪',
        biome: 'glade',
        region: 'glade',
        siteTag: 'lake',
        w: 5,
        h: 4,
        tx: 184,
        ty: 94,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['tea_pavilion'],
      },
      {
        id: 'g_lake_south',
        name: '南湖竹岸',
        biome: 'glade',
        region: 'glade',
        siteTag: 'lake',
        w: 5,
        h: 4,
        tx: 201,
        ty: 111,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['tea_pavilion'],
      },
      {
        id: 'g_shore_east',
        name: '清湖渔栈',
        biome: 'glade',
        region: 'glade',
        siteTag: 'shore',
        w: 5,
        h: 4,
        tx: 221,
        ty: 94,
        doorSide: 'east',
        needsBridge: false,
        preferredBlueprints: ['fishing_pier'],
      },
      {
        id: 'g_forest_1',
        name: '东林木坞',
        biome: 'glade',
        region: 'glade',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 196,
        ty: 42,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['woodcutter_camp'],
      },
      {
        id: 'g_forest_2',
        name: '翠谷伐木坪',
        biome: 'glade',
        region: 'glade',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 216,
        ty: 52,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['woodcutter_camp'],
      },
      {
        id: 'g_forest_3',
        name: '南林幽坞',
        biome: 'glade',
        region: 'glade',
        siteTag: 'forest',
        w: 5,
        h: 4,
        tx: 216,
        ty: 122,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['woodcutter_camp'],
      },
      {
        id: 'g_flat_1',
        name: '林湖苹果园',
        biome: 'glade',
        region: 'glade',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 178,
        ty: 54,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['orchard', 'flower_garden'],
      },
      {
        id: 'g_flat_2',
        name: '向日花谷',
        biome: 'glade',
        region: 'glade',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 196,
        ty: 58,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['flower_garden', 'farm_cottage'],
      },
      {
        id: 'g_flat_3',
        name: '东坡果林',
        biome: 'glade',
        region: 'glade',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 214,
        ty: 72,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['orchard', 'sheep_ranch'],
      },
      {
        id: 'g_flat_4',
        name: '暖阳瓜园',
        biome: 'glade',
        region: 'glade',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 178,
        ty: 112,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['pumpkin_field', 'cabbage_field'],
      },
      {
        id: 'g_flat_5',
        name: '林湖农舍',
        biome: 'glade',
        region: 'glade',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 196,
        ty: 124,
        doorSide: 'north',
        needsBridge: false,
        preferredBlueprints: ['farm_cottage', 'timber_cabin'],
      },
      {
        id: 'g_flat_6',
        name: '林间牧苑',
        biome: 'glade',
        region: 'glade',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 178,
        ty: 78,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['sheep_ranch', 'flower_garden', 'stone_well'],
      },

      // ==================== HIGHLAND (12 plots, north-central plateau, needsBridge: false) ====================
      {
        id: 'hi_plaza_1',
        name: '青岩钟楼台',
        biome: 'highland',
        region: 'highland',
        siteTag: 'plaza',
        w: 6,
        h: 6,
        tx: 140,
        ty: 32,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['bell_tower'],
      },
      {
        id: 'hi_plaza_2',
        name: '高地观景坪',
        biome: 'highland',
        region: 'highland',
        siteTag: 'plaza',
        w: 6,
        h: 6,
        tx: 126,
        ty: 34,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['bell_tower'],
      },
      {
        id: 'hi_stone_1',
        name: '西岩采石场',
        biome: 'highland',
        region: 'highland',
        siteTag: 'stone',
        w: 6,
        h: 5,
        tx: 120,
        ty: 22,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_quarry'],
      },
      {
        id: 'hi_stone_2',
        name: '青石主矿脉',
        biome: 'highland',
        region: 'highland',
        siteTag: 'stone',
        w: 6,
        h: 5,
        tx: 136,
        ty: 21,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_quarry'],
      },
      {
        id: 'hi_stone_3',
        name: '东岭石窟',
        biome: 'highland',
        region: 'highland',
        siteTag: 'stone',
        w: 6,
        h: 5,
        tx: 154,
        ty: 22,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_quarry'],
      },
      {
        id: 'hi_flat_1',
        name: '高地风车岭',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 152,
        ty: 32,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['windmill', 'watchtower'],
      },
      {
        id: 'hi_flat_2',
        name: '东崖瞭望台',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 162,
        ty: 34,
        doorSide: 'west',
        needsBridge: false,
        preferredBlueprints: ['watchtower', 'stone_house'],
      },
      {
        id: 'hi_flat_3',
        name: '青岩石居',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 118,
        ty: 43,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_house', 'stone_well'],
      },
      {
        id: 'hi_flat_4',
        name: '高台大宅地',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 7,
        h: 5,
        tx: 128,
        ty: 43,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['village_manor', 'stone_house'],
      },
      {
        id: 'hi_flat_5',
        name: '山坡牧羊坪',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 6,
        h: 5,
        tx: 140,
        ty: 43,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['sheep_ranch', 'stone_house'],
      },
      {
        id: 'hi_flat_6',
        name: '岭南石屋',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 151,
        ty: 43,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_house', 'watchtower'],
      },
      {
        id: 'hi_flat_7',
        name: '东岭清井坪',
        biome: 'highland',
        region: 'highland',
        siteTag: 'flat',
        w: 5,
        h: 4,
        tx: 161,
        ty: 43,
        doorSide: 'south',
        needsBridge: false,
        preferredBlueprints: ['stone_well', 'stone_house'],
      },
    ];

    const plots: PlotDef[] = [];

    for (const spec of specs) {
      let tx = spec.tx;
      const ty = spec.ty;

      if (spec.anchor === 'river_bridge') {
        // Place bridge symmetrically over the 4-tile-wide narrowed water channel:
        // riverLeft..riverRight is [anchorCenter-2 .. anchorCenter+1] (4 tiles),
        // so tx = riverLeft - 1 gives bank on tx, water on tx+1..tx+4, bank on tx+5!
        tx = this.riverLeft[ty + 1] - 1;
      } else if (spec.anchor === 'river_east') {
        let maxRight = 0;
        for (let y = ty; y < ty + spec.h; y += 1) {
          if (this.riverRight[y] > maxRight) maxRight = this.riverRight[y];
        }
        tx = maxRight + 2;
      } else if (spec.anchor === 'river_west') {
        let minLeft = COLS;
        for (let y = ty; y < ty + spec.h; y += 1) {
          if (this.riverLeft[y] < minLeft) minLeft = this.riverLeft[y];
        }
        tx = minLeft - 2 - spec.w;
      }

      tx = clamp(tx, 2, COLS - spec.w - 2);

      // For non-bridge plots, guarantee zero water tiles inside footprint
      if (spec.siteTag !== 'river_crossing') {
        for (let y = ty; y < ty + spec.h; y += 1) {
          for (let x = tx; x < tx + spec.w; x += 1) {
            if (this.ground[y * COLS + x] === GROUND_TO_CODE.water) {
              this.ground[y * COLS + x] = GROUND_TO_CODE.bank;
            }
          }
        }
      }

      // Compute walkable approach door tile right outside the footprint
      let doorTx = tx + Math.floor(spec.w / 2);
      let doorTy = ty + spec.h;
      if (spec.doorSide === 'north') {
        doorTx = tx + Math.floor(spec.w / 2);
        doorTy = ty - 1;
      } else if (spec.doorSide === 'south') {
        doorTx = tx + Math.floor(spec.w / 2);
        doorTy = ty + spec.h;
      } else if (spec.doorSide === 'east') {
        doorTx = tx + spec.w;
        doorTy = ty + Math.floor(spec.h / 2);
      } else {
        doorTx = tx - 1;
        doorTy = ty + Math.floor(spec.h / 2);
      }
      doorTx = clamp(doorTx, 1, COLS - 2);
      doorTy = clamp(doorTy, 1, ROWS - 2);

      if (this.ground[doorTy * COLS + doorTx] === GROUND_TO_CODE.water) {
        this.ground[doorTy * COLS + doorTx] = GROUND_TO_CODE.bank;
      }

      // Ensure plot center matches declared biome (eliminates any seed-wobble border edge case)
      const bCode = BIOME_TO_CODE[spec.biome];
      for (let y = ty; y < ty + spec.h; y += 1) {
        for (let x = tx; x < tx + spec.w; x += 1) {
          this.biomeGrid[y * COLS + x] = bCode;
        }
      }

      plots.push({
        id: spec.id,
        name: spec.name,
        biome: spec.biome,
        siteTag: spec.siteTag,
        tx,
        ty,
        w: spec.w,
        h: spec.h,
        doorTx,
        doorTy,
        needsBridge: spec.needsBridge,
        region: spec.region,
        preferredBlueprints: spec.preferredBlueprints,
      });
    }

    return plots;
  }

  private paintStarterCamp(): void {
    const { tx: cx, ty: cy } = this.campTile;

    // 3x3 packed dirt clearing around camp
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        this.setGround(cx + dx, cy + dy, 'path');
      }
    }

    // Short scenic starter trails radiating from camp:
    // 1. West toward the central bridge east bank
    const mainBridge = this.plotMap.get('v_bridge_main');
    const westEnd = mainBridge ? mainBridge.doorTx : cx - 20;
    for (let x = westEnd; x <= cx; x += 1) {
      if (this.groundAt(x, cy) !== 'water') {
        this.setGround(x, cy, 'path');
      }
    }
    // 2. Short north branch toward early valley plots
    for (let y = cy - 7; y <= cy; y += 1) {
      this.setGround(cx, y, 'path');
    }
    // 3. Short south branch
    for (let y = cy; y <= cy + 6; y += 1) {
      this.setGround(cx, y, 'path');
    }
    // 4. Short east branch toward central plaza
    for (let x = cx; x <= cx + 7; x += 1) {
      this.setGround(x, cy, 'path');
    }

    // Ensure arrivalTile and a 3-tile entry marker are clear walkable path
    const { tx: ax, ty: ay } = this.arrivalTile;
    for (let dx = -1; dx <= 1; dx += 1) {
      if (this.groundAt(ax + dx, ay) !== 'water') {
        this.setGround(ax + dx, ay, 'path');
      }
    }
  }

  private populateTreesAndRocks(rng: SeededRng): void {
    let nextTreeId = 1;
    let nextRockId = 1;

    // Build occupancy bitmask for plots, doors, camp clearing, arrival tile
    const reservedForPlots = new Uint8Array(TOTAL_TILES);
    const reservedNoAmbient = new Uint8Array(TOTAL_TILES);

    for (let i = 0; i < this.plots.length; i += 1) {
      const p = this.plots[i];
      for (let y = p.ty - 1; y <= p.ty + p.h; y += 1) {
        if (y < 0 || y >= ROWS) continue;
        for (let x = p.tx - 1; x <= p.tx + p.w; x += 1) {
          if (x < 0 || x >= COLS) continue;
          const idx = y * COLS + x;
          reservedNoAmbient[idx] = 1;
          if (x >= p.tx && x < p.tx + p.w && y >= p.ty && y < p.ty + p.h) {
            reservedForPlots[idx] = 1;
          }
        }
      }
      reservedNoAmbient[tileIndex(p.doorTx, p.doorTy)] = 1;
    }

    // Keep starter camp clearing & arrival zone clear of ambient trees/rocks
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const x = this.campTile.tx + dx;
        const y = this.campTile.ty + dy;
        if (x >= 0 && x < COLS && y >= 0 && y < ROWS) {
          reservedNoAmbient[y * COLS + x] = 1;
        }
      }
    }
    for (let dy = -2; dy <= 2; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        const x = this.arrivalTile.tx + dx;
        const y = this.arrivalTile.ty + dy;
        if (x >= 0 && x < COLS && y >= 0 && y < ROWS) {
          reservedNoAmbient[y * COLS + x] = 1;
        }
      }
    }

    // 1. Place 4-10 wild thicket trees (and rocks on stone plots) inside every non-bridge plot
    for (let i = 0; i < this.plots.length; i += 1) {
      const p = this.plots[i];
      if (p.siteTag === 'river_crossing') continue;

      const area = p.w * p.h;
      const targetTrees = clamp(
        p.siteTag === 'forest'
          ? rng.int(7, 10)
          : p.siteTag === 'stone'
            ? rng.int(4, 6)
            : Math.round(area * 0.25) + rng.int(0, 2),
        4,
        10,
      );

      const used = new Set<number>();
      const plotTreeList: WorldTree[] = [];
      let attempts = 0;

      while (plotTreeList.length < targetTrees && attempts < 80) {
        attempts += 1;
        const tx = p.tx + rng.int(0, p.w - 1);
        const ty = p.ty + rng.int(0, p.h - 1);
        const idx = tileIndex(tx, ty);
        if (used.has(idx) || this.ground[idx] === GROUND_TO_CODE.water) continue;
        used.add(idx);

        const tree = this.makeTree(nextTreeId++, tx, ty, p.biome, rng, p.id);
        this.trees.push(tree);
        this.chunkTrees[tree.chunkIdx].push(tree);
        plotTreeList.push(tree);
      }
      this.plotTrees.set(p.id, plotTreeList);

      // Stone plots also get 3-4 quarry boulders cleared upon foundation
      if (p.siteTag === 'stone') {
        const rockList: WorldRock[] = [];
        const rockCount = rng.int(3, 4);
        let rockAttempts = 0;
        while (rockList.length < rockCount && rockAttempts < 40) {
          rockAttempts += 1;
          const tx = p.tx + rng.int(0, p.w - 1);
          const ty = p.ty + rng.int(0, p.h - 1);
          const idx = tileIndex(tx, ty);
          if (used.has(idx)) continue;
          used.add(idx);

          const rock = this.makeRock(nextRockId++, tx, ty, rng, p.id);
          this.rocks.push(rock);
          this.chunkRocks[rock.chunkIdx].push(rock);
          rockList.push(rock);
        }
        this.plotRocks.set(p.id, rockList);
      }
    }

    // 2. Populate ~2,000-2,450 ambient scenic trees evenly across the entire map
    const treeOccupied = new Uint8Array(TOTAL_TILES);
    let ambientCount = 0;
    const TARGET_AMBIENT_MAX = 2650;

    for (let ty = 1; ty < ROWS - 1; ty += 1) {
      for (let tx = 1; tx < COLS - 1; tx += 1) {
        if (ambientCount >= TARGET_AMBIENT_MAX) break;
        const idx = ty * COLS + tx;
        if (reservedNoAmbient[idx] || reservedForPlots[idx]) continue;

        const gCode = this.ground[idx];
        if (
          gCode === GROUND_TO_CODE.water ||
          gCode === GROUND_TO_CODE.bank ||
          gCode === GROUND_TO_CODE.path ||
          gCode === GROUND_TO_CODE.cobble ||
          gCode === GROUND_TO_CODE.deck
        ) {
          continue;
        }

        // Prevent overly dense clumping on adjacent tiles so sightlines stay crisp
        if (
          treeOccupied[idx - 1] ||
          treeOccupied[idx - COLS] ||
          (tx > 1 && ty > 1 && treeOccupied[idx - COLS - 1])
        ) {
          continue;
        }

        const biome = BIOME_LIST[this.biomeGrid[idx]];
        const borderDist = Math.min(tx, ty, COLS - 1 - tx, ROWS - 1 - ty);
        const edgeBoost = borderDist < 6 ? 0.08 : 0;

        let prob = 0.045;
        if (biome === 'pinewood') prob = 0.125;
        else if (biome === 'glade') prob = 0.105;
        else if (biome === 'valley') prob = 0.05;
        else if (biome === 'meadow') prob = 0.038;
        else if (biome === 'harbor') prob = 0.044;
        else if (biome === 'highland') prob = 0.045;

        if (rng.next() < prob + edgeBoost) {
          const tree = this.makeTree(nextTreeId++, tx, ty, biome, rng);
          this.trees.push(tree);
          this.chunkTrees[tree.chunkIdx].push(tree);
          this.ambientTreeByTile.set(idx, tree);
          treeOccupied[idx] = 1;
          ambientCount += 1;
        }
      }
    }

    // 3. Populate ~150 ambient scenic/mineable rocks (concentrated in highland & pinewood)
    for (let ty = 2; ty < ROWS - 2; ty += 1) {
      for (let tx = 2; tx < COLS - 2; tx += 1) {
        const idx = ty * COLS + tx;
        if (reservedNoAmbient[idx] || reservedForPlots[idx] || treeOccupied[idx]) continue;

        const gCode = this.ground[idx];
        if (
          gCode === GROUND_TO_CODE.water ||
          gCode === GROUND_TO_CODE.path ||
          gCode === GROUND_TO_CODE.cobble ||
          gCode === GROUND_TO_CODE.deck
        ) {
          continue;
        }

        const biome = BIOME_LIST[this.biomeGrid[idx]];
        let prob = 0.0018;
        if (biome === 'highland') prob = 0.024;
        else if (biome === 'pinewood') prob = 0.009;
        else if (gCode === GROUND_TO_CODE.bank) prob = 0.004;

        if (rng.next() < prob) {
          const rock = this.makeRock(nextRockId++, tx, ty, rng);
          this.rocks.push(rock);
          this.chunkRocks[rock.chunkIdx].push(rock);
        }
      }
    }
  }

  private makeTree(
    id: number,
    tx: number,
    ty: number,
    biome: BiomeId,
    rng: SeededRng,
    plotId?: string,
  ): WorldTree {
    const r = rng.next();
    let kind: 'pine' | 'apple' | 'oak';
    if (biome === 'pinewood') {
      kind = r < 0.84 ? 'pine' : 'oak';
    } else if (biome === 'highland') {
      kind = r < 0.72 ? 'pine' : 'oak';
    } else if (biome === 'glade') {
      kind = r < 0.45 ? 'apple' : r < 0.8 ? 'oak' : 'pine';
    } else if (biome === 'meadow') {
      kind = r < 0.44 ? 'apple' : r < 0.84 ? 'oak' : 'pine';
    } else if (biome === 'harbor') {
      kind = r < 0.56 ? 'oak' : r < 0.85 ? 'pine' : 'apple';
    } else {
      // valley
      kind = r < 0.44 ? 'oak' : r < 0.74 ? 'apple' : 'pine';
    }

    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    const jitterX = (rng.next() - 0.5) * 4;
    const jitterY = (rng.next() - 0.5) * 4;

    return {
      id,
      tx,
      ty,
      px: tx * TILE + TILE / 2 + jitterX,
      py: ty * TILE + TILE / 2 + jitterY,
      kind,
      scale: 0.86 + rng.next() * 0.3,
      chunkIdx: cy * CHUNKS_X + cx,
      ...(plotId ? { plotId } : {}),
      felled: false,
    };
  }

  private makeRock(
    id: number,
    tx: number,
    ty: number,
    rng: SeededRng,
    plotId?: string,
  ): WorldRock {
    const cx = Math.floor(tx / CHUNK_TILES);
    const cy = Math.floor(ty / CHUNK_TILES);
    return {
      id,
      tx,
      ty,
      px: tx * TILE + TILE / 2 + (rng.next() - 0.5) * 3,
      py: ty * TILE + TILE / 2 + (rng.next() - 0.5) * 3,
      chunkIdx: cy * CHUNKS_X + cx,
      ...(plotId ? { plotId } : {}),
      cleared: false,
    };
  }

  private buildGatherCaches(): void {
    const waterCode = GROUND_TO_CODE.water;
    const bankCode = GROUND_TO_CODE.bank;
    const stoneCode = GROUND_TO_CODE.stone_ground;

    for (let ty = 1; ty < ROWS - 1; ty += 1) {
      for (let tx = 1; tx < COLS - 1; tx += 1) {
        const idx = ty * COLS + tx;
        const gCode = this.ground[idx];
        if (gCode === waterCode) continue;

        if (gCode === stoneCode && (tx + ty) % 3 === 0) {
          this.stoneGroundSpots.push({ tx, ty });
        }

        let adjWater = false;
        for (let d = 0; d < CARDINAL_4.length; d += 1) {
          const [dx, dy] = CARDINAL_4[d];
          if (this.ground[(ty + dy) * COLS + (tx + dx)] === waterCode) {
            adjWater = true;
            break;
          }
        }
        if (adjWater) {
          this.waterGatherSpots.push({ tx, ty });
          if (gCode === bankCode) {
            this.fishGatherSpots.push({ tx, ty });
          }
        }
      }
    }
  }
}
