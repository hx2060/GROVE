export class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = normalizeSeed(seed);
  }

  getState(): number {
    return this.state >>> 0;
  }

  setState(state: number): void {
    this.state = normalizeSeed(state);
  }

  /** Returns a deterministic float in [0, 1). */
  next(): number {
    let t = (this.state = (this.state + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Returns an integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    if (max <= min) return Math.floor(min);
    return Math.floor(min) + Math.floor(this.next() * (Math.floor(max) - Math.floor(min) + 1));
  }

  /** Picks one random item from a non-empty array. */
  pick<T>(items: readonly T[]): T {
    if (items.length === 0) {
      throw new Error('SeededRng.pick called with an empty array.');
    }
    return items[Math.floor(this.next() * items.length)];
  }

  /** Picks one item according to positive numeric weights. */
  weightedPick<T>(entries: readonly { item: T; weight: number }[]): T {
    const positive = entries.filter((entry) => entry.weight > 0);
    if (positive.length === 0) {
      throw new Error('SeededRng.weightedPick called with no positive weights.');
    }
    const total = positive.reduce((sum, entry) => sum + entry.weight, 0);
    let cursor = this.next() * total;
    for (const entry of positive) {
      cursor -= entry.weight;
      if (cursor <= 0) {
        return entry.item;
      }
    }
    return positive[positive.length - 1].item;
  }
}

export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return 20261226;
  }
  return Math.trunc(seed) >>> 0;
}

export function hashSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
