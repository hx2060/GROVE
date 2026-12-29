import { COLS, ROWS, tileIndex } from '../types';
import type { GroundKind, PlotDef } from '../types';
import { BinaryHeap } from './navigation';
import type { WorldMap } from './world-gen';

const ROAD_DIR_DX = [1, -1, 0, 0] as const;
const ROAD_DIR_DY = [0, 0, 1, -1] as const;
const MAX_ROAD_EXPANSIONS = 6000;
const ROAD_SEARCH_RADIUS = 96;

interface RoadNode {
  idx: number;
  dir: number; // -1 = start, 0..3 = cardinal direction entered from
  f: number;
}

function isRoadGround(kind: GroundKind): boolean {
  return kind === 'path' || kind === 'cobble' || kind === 'deck';
}

function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/**
 * Uses fast 4-directional A* to connect `(plot.doorTx, plot.doorTy)` to the nearest
 * existing `'path' | 'cobble' | 'deck'` tile on the accessible network (falling back
 * to `map.campTile`), paints `'path'` (or `'cobble'` for plazas / highland plaza),
 * marks affected chunks dirty, and returns painted tile indices.
 */
export function connectPlotToRoadNetwork(map: WorldMap, plot: PlotDef): number[] {
  const start = map.isWalkable(plot.doorTx, plot.doorTy)
    ? { tx: plot.doorTx, ty: plot.doorTy }
    : map.findNearestWalkable(plot.doorTx, plot.doorTy, 4);

  const startIdx = tileIndex(start.tx, start.ty);
  const startGround = map.groundAt(start.tx, start.ty);
  const useCobble =
    plot.siteTag === 'plaza' ||
    (plot.biome === 'highland' && plot.siteTag === 'stone');

  // If the doorstep itself is already part of the road network, just ensure cobble upgrade if plaza
  if (isRoadGround(startGround)) {
    if (useCobble && startGround === 'path') {
      map.setGround(start.tx, start.ty, 'cobble');
      return [startIdx];
    }
    return [];
  }

  // Pick a target road tile to guide the A* heuristic (same river side unless bridged)
  const target = pickNearestRoadAnchor(map, start.tx, start.ty);
  const targetIdx = tileIndex(target.tx, target.ty);

  const gScore = new Float32Array(COLS * ROWS);
  gScore.fill(Number.POSITIVE_INFINITY);
  const parent = new Int32Array(COLS * ROWS);
  parent.fill(-1);
  const closed = new Uint8Array(COLS * ROWS);

  const open = new BinaryHeap<RoadNode>((a, b) => a.f - b.f);
  gScore[startIdx] = 0;
  open.push({ idx: startIdx, dir: -1, f: manhattan(start.tx, start.ty, target.tx, target.ty) });

  let reachedIdx = -1;
  let expansions = 0;

  while (open.size > 0 && expansions < MAX_ROAD_EXPANSIONS) {
    const cur = open.pop()!;
    if (closed[cur.idx]) continue;
    closed[cur.idx] = 1;

    const cy = Math.floor(cur.idx / COLS);
    const cx = cur.idx - cy * COLS;

    if (cur.idx !== startIdx) {
      const gKind = map.groundAt(cx, cy);
      if (isRoadGround(gKind) || cur.idx === targetIdx) {
        reachedIdx = cur.idx;
        break;
      }
    }

    expansions += 1;
    const curG = gScore[cur.idx];

    for (let d = 0; d < 4; d += 1) {
      const nx = cx + ROAD_DIR_DX[d];
      const ny = cy + ROAD_DIR_DY[d];
      if (nx < 1 || nx >= COLS - 1 || ny < 1 || ny >= ROWS - 1) continue;

      const nIdx = ny * COLS + nx;
      if (closed[nIdx]) continue;
      if (!map.isWalkable(nx, ny)) continue;

      const ground = map.groundAt(nx, ny);
      if (ground === 'water') continue;

      let stepCost = 1.0;
      if (isRoadGround(ground)) {
        stepCost = 0.45;
      } else if (ground === 'field') {
        stepCost = 14.0; // strongly avoid cutting through plowed farm fields
      } else if (ground === 'bank') {
        stepCost = 2.4;
      } else if (ground === 'stone_ground') {
        stepCost = 1.3;
      }

      // Slight bend penalty encourages tidy straight stretches with gentle turns
      if (cur.dir !== -1 && cur.dir !== d) {
        stepCost += 0.18;
      }

      const nextG = curG + stepCost;
      if (nextG < gScore[nIdx]) {
        gScore[nIdx] = nextG;
        parent[nIdx] = cur.idx;
        const h = manhattan(nx, ny, target.tx, target.ty) * 0.95;
        open.push({ idx: nIdx, dir: d, f: nextG + h });
      }
    }
  }

  const painted: number[] = [];

  if (reachedIdx === -1) {
    // At minimum, paint the doorstep tile so the plot has a neat entry marker
    const paintKind: GroundKind = useCobble ? 'cobble' : 'path';
    map.setGround(start.tx, start.ty, paintKind);
    painted.push(startIdx);
    return painted;
  }

  // Reconstruct and paint road tiles from reachedIdx back to startIdx
  let cur = reachedIdx;
  while (cur !== -1) {
    const ty = Math.floor(cur / COLS);
    const tx = cur - ty * COLS;
    const existing = map.groundAt(tx, ty);
    if (!isRoadGround(existing)) {
      const paintKind: GroundKind =
        useCobble && (plot.siteTag === 'plaza' || map.biomeAt(tx, ty) === 'highland')
          ? 'cobble'
          : 'path';
      map.setGround(tx, ty, paintKind);
      map.clearAmbientTreeAt(tx, ty);
      painted.push(cur);
    }
    cur = parent[cur];
  }

  return painted;
}

function pickNearestRoadAnchor(
  map: WorldMap,
  fromTx: number,
  fromTy: number,
): { tx: number; ty: number } {
  const bridged = map.hasBridgeToWest();
  const roadIndices = map.getRoadTileIndices();

  let bestTx = map.campTile.tx;
  let bestTy = map.campTile.ty;
  let bestDistSq = Number.POSITIVE_INFINITY;
  const maxRadiusSq = ROAD_SEARCH_RADIUS * ROAD_SEARCH_RADIUS;

  for (const idx of roadIndices) {
    const ty = Math.floor(idx / COLS);
    const tx = idx - ty * COLS;
    const dx = tx - fromTx;
    const dy = ty - fromTy;
    const dSq = dx * dx + dy * dy;
    if (dSq === 0 || dSq >= bestDistSq) continue;
    if (!bridged && !map.isSameBank(fromTx, fromTy, tx, ty)) continue;
    if (dSq <= maxRadiusSq || bestDistSq === Number.POSITIVE_INFINITY) {
      bestDistSq = dSq;
      bestTx = tx;
      bestTy = ty;
    }
  }

  if (bestDistSq === Number.POSITIVE_INFINITY) {
    return { tx: map.campTile.tx, ty: map.campTile.ty };
  }

  return { tx: bestTx, ty: bestTy };
}
