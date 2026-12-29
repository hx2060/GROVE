import { describe, expect, it } from 'vitest';
import { BLUEPRINT_LIST, getBlueprint } from '../src/blueprints';
import { WorldMap, connectPlotToRoadNetwork, findPath } from '../src/map';
import {
  BIOME_IDS,
  CHUNKS_X,
  CHUNKS_Y,
  COLS,
  ROWS,
  indexToTile,
  type BiomeId,
  type PlotState,
} from '../src/types';

function makePlotState(id: string, stage: PlotState['stage'], blueprintId: PlotState['blueprintId'] = null): PlotState {
  return {
    id,
    stage,
    blueprintId,
    permitsGranted: stage === 'built' ? 5 : 0,
    permitsNeeded: 5,
    stageWorkDone: 0,
    stageWorkRequired: 0,
    woodDelivered: 0,
    stoneDelivered: 0,
    locked: stage === 'built',
    builtDay: stage === 'built' ? 1 : null,
    treesRemaining: stage === 'built' ? 0 : 4,
  };
}

describe('WorldMap geometry, biomes, plots, bridges, roads & dirty chunks', () => {
  it('generates a 240x160 world across 15x10 chunks with all 6 biomes present', () => {
    const map = new WorldMap(20261226);

    expect(COLS).toBe(240);
    expect(ROWS).toBe(160);
    expect(CHUNKS_X).toBe(15);
    expect(CHUNKS_Y).toBe(10);

    const tileBiomes = new Set<BiomeId>();
    for (let ty = 0; ty < ROWS; ty += 4) {
      for (let tx = 0; tx < COLS; tx += 4) {
        tileBiomes.add(map.biomeAt(tx, ty));
      }
    }
    for (const biome of BIOME_IDS) {
      expect(tileBiomes.has(biome)).toBe(true);
    }

    const plotBiomes = new Set<BiomeId>(map.plots.map((p) => p.biome));
    for (const biome of BIOME_IDS) {
      expect(plotBiomes.has(biome)).toBe(true);
    }

    expect(map.isWalkable(map.campTile.tx, map.campTile.ty)).toBe(true);
    expect(map.isWalkable(map.arrivalTile.tx, map.arrivalTile.ty)).toBe(true);
  });

  it('places ~85 non-overlapping plots with zero invalid water collisions across multiple seeds', () => {
    for (const seed of [20261226, 100001, 777888, 424242]) {
      const map = new WorldMap(seed);
      expect(map.plots.length).toBeGreaterThanOrEqual(75);
      expect(map.plots.length).toBeLessThanOrEqual(95);

      const occupied = new Map<string, string>();
      for (const plot of map.plots) {
        expect(plot.tx).toBeGreaterThanOrEqual(1);
        expect(plot.ty).toBeGreaterThanOrEqual(1);
        expect(plot.tx + plot.w).toBeLessThanOrEqual(COLS - 1);
        expect(plot.ty + plot.h).toBeLessThanOrEqual(ROWS - 1);

        // Door tile must be walkable land
        expect(map.groundAt(plot.doorTx, plot.doorTy)).not.toBe('water');
        expect(map.isWalkable(plot.doorTx, plot.doorTy)).toBe(true);

        let waterCount = 0;
        for (let y = plot.ty; y < plot.ty + plot.h; y += 1) {
          for (let x = plot.tx; x < plot.tx + plot.w; x += 1) {
            const key = `${x},${y}`;
            expect(occupied.has(key), `Plot overlap at ${key}: ${occupied.get(key)} vs ${plot.id}`).toBe(false);
            occupied.set(key, plot.id);

            if (map.groundAt(x, y) === 'water') {
              waterCount += 1;
            }
          }
        }

        if (plot.siteTag === 'river_crossing') {
          // Bridges must genuinely span water tiles
          expect(waterCount).toBeGreaterThan(0);
        } else {
          // Every non-bridge plot must sit cleanly on non-water terrain
          expect(waterCount, `Invalid water collision on plot ${plot.id} (seed ${seed})`).toBe(0);
        }
      }
    }
  });

  it('provides at least one matching plot for every one of the 27 blueprints', () => {
    const map = new WorldMap(20261226);
    expect(BLUEPRINT_LIST.length).toBe(27);

    for (const bp of BLUEPRINT_LIST) {
      const matches = map.plots.filter(
        (plot) =>
          bp.allowedBiomes.includes(plot.biome) &&
          plot.siteTag === bp.siteTag &&
          plot.w >= bp.footprint.w &&
          plot.h >= bp.footprint.h,
      );
      expect(
        matches.length,
        `Blueprint ${bp.id} (${bp.siteTag} in ${bp.allowedBiomes.join(',')}) must have a matching plot`,
      ).toBeGreaterThan(0);
    }
  });

  it('blocks west bank pathfinding until a bridge is built, then opens cross-river routing', () => {
    const map = new WorldMap(20261226);
    const westPlot = map.plots.find((p) => p.biome === 'meadow' && p.needsBridge);
    const bridgePlot = map.plots.find((p) => p.siteTag === 'river_crossing' && !p.needsBridge);

    expect(westPlot).toBeDefined();
    expect(bridgePlot).toBeDefined();
    expect(map.hasBridgeToWest()).toBe(false);

    // Before bridge: east camp cannot pathfind across the continuous river to west meadow
    const beforePath = findPath(
      map,
      map.campTile.tx,
      map.campTile.ty,
      westPlot!.doorTx,
      westPlot!.doorTy,
      12000,
    );
    expect(beforePath).toBeNull();

    // Build the wood bridge on the river crossing plot
    const bridgeBp = getBlueprint('wood_bridge');
    map.applyPlotState(bridgePlot!, makePlotState(bridgePlot!.id, 'built', 'wood_bridge'), bridgeBp);

    expect(map.hasBridgeToWest()).toBe(true);
    expect(map.groundAt(bridgePlot!.tx + 2, bridgePlot!.ty + 1)).toBe('deck');

    // After bridge: east camp smoothly pathfinds across the bridge to west meadow
    const afterPath = findPath(
      map,
      map.campTile.tx,
      map.campTile.ty,
      westPlot!.doorTx,
      westPlot!.doorTy,
      12000,
    );
    expect(afterPath).not.toBeNull();
    expect(afterPath!.length).toBeGreaterThan(10);

    // Verify every tile on the path is walkable and path crosses onto bridge deck
    let steppedOnDeck = false;
    for (const idx of afterPath!) {
      const { tx, ty } = indexToTile(idx);
      expect(map.isWalkable(tx, ty)).toBe(true);
      if (map.groundAt(tx, ty) === 'deck') steppedOnDeck = true;
    }
    expect(steppedOnDeck).toBe(true);
  });

  it('connects built plots to the road network and tracks dirty chunk invalidations cleanly', () => {
    const map = new WorldMap(20261226);

    // Initial dirty chunks cover entire map (150 chunks), then clear on consume
    const initialDirty = map.consumeDirtyChunks();
    expect(initialDirty.length).toBe(CHUNKS_X * CHUNKS_Y);
    expect(map.consumeDirtyChunks().length).toBe(0);

    // Connect a valley plot far enough from camp to paint new road tiles
    const targetPlot = map.plots.find(
      (p) =>
        p.biome === 'valley' &&
        p.siteTag === 'flat' &&
        Math.abs(p.doorTx - map.campTile.tx) + Math.abs(p.doorTy - map.campTile.ty) > 8,
    );
    expect(targetPlot).toBeDefined();

    const painted = connectPlotToRoadNetwork(map, targetPlot!);
    expect(painted.length).toBeGreaterThan(0);

    const doorGround = map.groundAt(targetPlot!.doorTx, targetPlot!.doorTy);
    expect(['path', 'cobble', 'deck']).toContain(doorGround);

    const roadDirty = map.consumeDirtyChunks();
    expect(roadDirty.length).toBeGreaterThan(0);
    expect(map.consumeDirtyChunks().length).toBe(0);

    // Footstep wear-in turns grass into path after 18 steps and marks chunk dirty
    let grassTile: { tx: number; ty: number } | null = null;
    for (let ty = 70; ty < 95 && !grassTile; ty += 1) {
      for (let tx = 115; tx < 150 && !grassTile; tx += 1) {
        if (map.groundAt(tx, ty) === 'grass' && map.isWalkable(tx, ty)) {
          grassTile = { tx, ty };
        }
      }
    }
    expect(grassTile).not.toBeNull();
    for (let i = 0; i < 18; i += 1) {
      map.recordFootstep(grassTile!.tx, grassTile!.ty);
    }
    expect(map.groundAt(grassTile!.tx, grassTile!.ty)).toBe('path');
    expect(map.consumeDirtyChunks().length).toBeGreaterThan(0);
  });
});
