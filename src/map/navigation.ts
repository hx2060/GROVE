import { COLS, ROWS, indexToTile, tileIndex } from '../types';
import type { WorldMap } from './world-gen';

const TOTAL_TILES = COLS * ROWS;
const SQRT2 = Math.SQRT2;
const SQRT2_MINUS_1 = Math.SQRT2 - 1;

// Weighted octile heuristic (2.15x, matching open grass cost 2.1) keeps cross-map
// paths (including bridge detours) well under 4000 expansions while preserving road
// preference (roads cost 0.85..1.0 vs grass 2.1).
const HEURISTIC_WEIGHT = 2.15;

// 8-directional neighbor offsets (4 cardinal + 4 diagonal)
const DIR_DX = [1, -1, 0, 0, 1, 1, -1, -1] as const;
const DIR_DY = [0, 0, 1, -1, 1, -1, 1, -1] as const;

/**
 * Generic binary min-heap used by A* pathfinding and road routing.
 */
export class BinaryHeap<T> {
  private readonly items: T[] = [];
  private readonly compare: (a: T, b: T) => number;

  constructor(compare: (a: T, b: T) => number) {
    this.compare = compare;
  }

  get size(): number {
    return this.items.length;
  }

  clear(): void {
    this.items.length = 0;
  }

  push(item: T): void {
    const arr = this.items;
    arr.push(item);
    this.siftUp(arr.length - 1);
  }

  pop(): T | undefined {
    const arr = this.items;
    const len = arr.length;
    if (len === 0) return undefined;
    const top = arr[0];
    const last = arr.pop()!;
    if (len > 1) {
      arr[0] = last;
      this.siftDown(0);
    }
    return top;
  }

  peek(): T | undefined {
    return this.items[0];
  }

  private siftUp(index: number): void {
    const arr = this.items;
    const cmp = this.compare;
    let i = index;
    const item = arr[i];
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (cmp(item, arr[parent]) >= 0) break;
      arr[i] = arr[parent];
      i = parent;
    }
    arr[i] = item;
  }

  private siftDown(index: number): void {
    const arr = this.items;
    const cmp = this.compare;
    const len = arr.length;
    let i = index;
    const item = arr[i];
    while (true) {
      const left = (i << 1) + 1;
      if (left >= len) break;
      const right = left + 1;
      let smallest = left;
      if (right < len && cmp(arr[right], arr[left]) < 0) {
        smallest = right;
      }
      if (cmp(item, arr[smallest]) <= 0) break;
      arr[i] = arr[smallest];
      i = smallest;
    }
    arr[i] = item;
  }
}

/**
 * Tight numeric min-heap keyed by float priority for zero-object-allocation A*.
 */
class NumericMinHeap {
  private nodes: Int32Array;
  private scores: Float32Array;
  private length = 0;

  constructor(initialCapacity = 1024) {
    this.nodes = new Int32Array(initialCapacity);
    this.scores = new Float32Array(initialCapacity);
  }

  get size(): number {
    return this.length;
  }

  clear(): void {
    this.length = 0;
  }

  push(node: number, score: number): void {
    if (this.length >= this.nodes.length) {
      this.grow();
    }
    let i = this.length++;
    const nodes = this.nodes;
    const scores = this.scores;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (score >= scores[parent]) break;
      nodes[i] = nodes[parent];
      scores[i] = scores[parent];
      i = parent;
    }
    nodes[i] = node;
    scores[i] = score;
  }

  pop(): number {
    const nodes = this.nodes;
    const scores = this.scores;
    const top = nodes[0];
    const lastIdx = --this.length;
    if (lastIdx > 0) {
      const lastNode = nodes[lastIdx];
      const lastScore = scores[lastIdx];
      let i = 0;
      while (true) {
        const left = (i << 1) + 1;
        if (left >= lastIdx) break;
        const right = left + 1;
        let smallest = left;
        if (right < lastIdx && scores[right] < scores[left]) {
          smallest = right;
        }
        if (lastScore <= scores[smallest]) break;
        nodes[i] = nodes[smallest];
        scores[i] = scores[smallest];
        i = smallest;
      }
      nodes[i] = lastNode;
      scores[i] = lastScore;
    }
    return top;
  }

  private grow(): void {
    const nextCap = this.nodes.length * 2;
    const nextNodes = new Int32Array(nextCap);
    const nextScores = new Float32Array(nextCap);
    nextNodes.set(this.nodes);
    nextScores.set(this.scores);
    this.nodes = nextNodes;
    this.scores = nextScores;
  }
}

// Reusable scratch buffers for findPath (zero typed-array allocation per call)
const gScoreBuf = new Float32Array(TOTAL_TILES);
const parentBuf = new Int32Array(TOTAL_TILES);
const seenStampBuf = new Uint32Array(TOTAL_TILES);
const closedStampBuf = new Uint32Array(TOTAL_TILES);
const openHeap = new NumericMinHeap(2048);
let currentStamp = 0;

function nextStamp(): number {
  currentStamp += 1;
  if (currentStamp >= 0xfffffff0) {
    seenStampBuf.fill(0);
    closedStampBuf.fill(0);
    currentStamp = 1;
  }
  return currentStamp;
}

function octileHeuristic(dx: number, dy: number): number {
  const adx = dx < 0 ? -dx : dx;
  const ady = dy < 0 ? -dy : dy;
  const hi = adx > ady ? adx : ady;
  const lo = adx > ady ? ady : adx;
  return (hi + SQRT2_MINUS_1 * lo) * HEURISTIC_WEIGHT;
}

/**
 * 16px tile-grid A* pathfinder with binary heap and diagonal corner clearance.
 * Returns an array of encoded tile indices (`ty * COLS + tx`) from the first step
 * through `(toTx, toTy)` inclusive, an empty array if already at the destination,
 * or `null` if no path exists within `maxExpansions`.
 */
export function findPath(
  map: WorldMap,
  fromTx: number,
  fromTy: number,
  toTx: number,
  toTy: number,
  maxExpansions = 4000,
): number[] | null {
  const sx = Math.trunc(fromTx);
  const sy = Math.trunc(fromTy);
  const gx = Math.trunc(toTx);
  const gy = Math.trunc(toTy);

  if (sx < 0 || sx >= COLS || sy < 0 || sy >= ROWS) return null;
  if (gx < 0 || gx >= COLS || gy < 0 || gy >= ROWS) return null;

  if (sx === gx && sy === gy) {
    return map.isWalkable(gx, gy) ? [] : null;
  }

  if (!map.isWalkable(gx, gy)) {
    return null;
  }

  const startIdx = tileIndex(sx, sy);
  const goalIdx = tileIndex(gx, gy);
  const stamp = nextStamp();

  openHeap.clear();
  seenStampBuf[startIdx] = stamp;
  gScoreBuf[startIdx] = 0;
  parentBuf[startIdx] = -1;
  openHeap.push(startIdx, octileHeuristic(gx - sx, gy - sy));

  let expansions = 0;

  while (openHeap.size > 0 && expansions < maxExpansions) {
    const curIdx = openHeap.pop();
    if (closedStampBuf[curIdx] === stamp) continue;
    closedStampBuf[curIdx] = stamp;

    if (curIdx === goalIdx) {
      return reconstructPath(goalIdx, startIdx);
    }

    expansions += 1;
    const cy = Math.floor(curIdx / COLS);
    const cx = curIdx - cy * COLS;
    const curG = gScoreBuf[curIdx];

    for (let d = 0; d < 8; d += 1) {
      const dx = DIR_DX[d];
      const dy = DIR_DY[d];
      const nx = cx + dx;
      const ny = cy + dy;

      if (nx < 0 || nx >= COLS || ny < 0 || ny >= ROWS) continue;

      const stepCost = map.getMoveCost(nx, ny);
      if (stepCost <= 0) continue;

      // Diagonal corner clearance: both adjacent cardinal tiles must be walkable
      let moveCost = stepCost;
      if (dx !== 0 && dy !== 0) {
        if (!map.isWalkable(cx + dx, cy) || !map.isWalkable(cx, cy + dy)) {
          continue;
        }
        moveCost = stepCost * SQRT2;
      }

      const nIdx = ny * COLS + nx;
      if (closedStampBuf[nIdx] === stamp) continue;

      const tentativeG = curG + moveCost;
      if (seenStampBuf[nIdx] !== stamp || tentativeG < gScoreBuf[nIdx]) {
        seenStampBuf[nIdx] = stamp;
        gScoreBuf[nIdx] = tentativeG;
        parentBuf[nIdx] = curIdx;
        openHeap.push(nIdx, tentativeG + octileHeuristic(gx - nx, gy - ny));
      }
    }
  }

  return null;
}

function reconstructPath(goalIdx: number, startIdx: number): number[] {
  const reversed: number[] = [];
  let cur = goalIdx;
  while (cur !== -1 && cur !== startIdx) {
    reversed.push(cur);
    cur = parentBuf[cur];
  }
  reversed.reverse();
  return reversed;
}

interface QueuedPathRequest {
  id: string;
  fromTx: number;
  fromTy: number;
  toTx: number;
  toTy: number;
  onResult: (path: number[] | null) => void;
}

/**
 * Budgeted FIFO pathfinding queue so dozens of villagers never spike a single tick.
 */
export class PathQueue {
  private readonly queue: string[] = [];
  private readonly pending = new Map<string, QueuedPathRequest>();

  get size(): number {
    return this.pending.size;
  }

  enqueue(
    id: string,
    fromTx: number,
    fromTy: number,
    toTx: number,
    toTy: number,
    onResult: (path: number[] | null) => void,
  ): void {
    const existing = this.pending.get(id);
    if (existing) {
      existing.fromTx = fromTx;
      existing.fromTy = fromTy;
      existing.toTx = toTx;
      existing.toTy = toTy;
      existing.onResult = onResult;
      return;
    }
    this.pending.set(id, { id, fromTx, fromTy, toTx, toTy, onResult });
    this.queue.push(id);
  }

  processBudget(map: WorldMap, budget = 8): void {
    let processed = 0;
    while (processed < budget && this.queue.length > 0) {
      const id = this.queue.shift()!;
      const req = this.pending.get(id);
      if (!req) continue;
      this.pending.delete(id);
      const path = findPath(map, req.fromTx, req.fromTy, req.toTx, req.toTy);
      req.onResult(path);
      processed += 1;
    }
  }

  cancel(id: string): void {
    this.pending.delete(id);
  }

  clear(): void {
    this.queue.length = 0;
    this.pending.clear();
  }
}

const SPATIAL_CELL = 4;
const SPATIAL_COLS = Math.ceil(COLS / SPATIAL_CELL);

/**
 * Fixed-cell (4x4 tiles) spatial hash for fast neighborhood queries & local steering.
 */
export class SpatialHash<T extends { tx: number; ty: number }> {
  private readonly cells = new Map<number, T[]>();

  rebuild(items: readonly T[]): void {
    this.cells.clear();
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      const cx = Math.floor(item.tx / SPATIAL_CELL);
      const cy = Math.floor(item.ty / SPATIAL_CELL);
      const key = cy * SPATIAL_COLS + cx;
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = [];
        this.cells.set(key, bucket);
      }
      bucket.push(item);
    }
  }

  query(tx: number, ty: number, radiusTiles: number): T[] {
    const r = Math.max(0, radiusTiles);
    const rSq = r * r;
    const minCx = Math.floor((tx - r) / SPATIAL_CELL);
    const maxCx = Math.floor((tx + r) / SPATIAL_CELL);
    const minCy = Math.floor((ty - r) / SPATIAL_CELL);
    const maxCy = Math.floor((ty + r) / SPATIAL_CELL);
    const out: T[] = [];

    for (let cy = minCy; cy <= maxCy; cy += 1) {
      for (let cx = minCx; cx <= maxCx; cx += 1) {
        const bucket = this.cells.get(cy * SPATIAL_COLS + cx);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 1) {
          const item = bucket[i];
          const dx = item.tx - tx;
          const dy = item.ty - ty;
          if (dx * dx + dy * dy <= rSq) {
            out.push(item);
          }
        }
      }
    }
    return out;
  }
}

export { indexToTile, tileIndex };
