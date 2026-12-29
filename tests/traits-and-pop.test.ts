import { describe, expect, it } from 'vitest';
import { SeededRng } from '../src/rng';
import {
  VillageSim,
  growSkillOnCompletion,
  parseSave,
  pickTraits,
  scoreJob,
  serializeSave,
  updateVillagerVitals,
} from '../src/sim';
import { TILE, type Job, type VillagerState } from '../src/types';

function makeVillager(overrides: Partial<VillagerState> = {}): VillagerState {
  return {
    id: 'v_test',
    name: '阿禾',
    role: 'farmer',
    hair: 'longhair',
    traits: ['green_thumb', 'early_bird'],
    energy: 85,
    mood: 80,
    skills: { farmer: 20 },
    homePlotId: null,
    homeBiome: 'valley',
    tx: 124,
    ty: 80,
    px: 124 * TILE + 8,
    py: 80 * TILE + 8,
    path: [],
    job: null,
    jobElapsed: 0,
    cargo: null,
    water: 0,
    left: false,
    finished: 0,
    buddyName: null,
    arrivedDay: 0,
    stalledTicks: 0,
    ...overrides,
  };
}

describe('Traits, Utility AI scoring, buddy/morale/skills, dynamic immigration & save round-trip', () => {
  it('generates 2-3 non-duplicate traits with zero contradictory pairs across 500 draws', () => {
    const rng = new SeededRng(987654);
    for (let i = 0; i < 500; i += 1) {
      const traits = pickTraits(rng);
      expect(traits.length).toBeGreaterThanOrEqual(2);
      expect(traits.length).toBeLessThanOrEqual(3);
      expect(new Set(traits).size).toBe(traits.length);
      expect(traits.includes('early_bird') && traits.includes('night_owl')).toBe(false);
      expect(traits.includes('impatient') && traits.includes('steady')).toBe(false);
    }
  });

  it('scores Utility AI jobs respecting role affinity, traits, and local biome gravity', () => {
    const sim = new VillageSim(20261226);
    sim.climate = { dayOfYear: 100, month: 4, season: '春', hour: 7, weather: '雨' };

    const farmJob: Job = {
      id: 'job:sow',
      kind: 'sow_crop',
      title: '播种',
      targetTx: 126,
      targetTy: 80,
      duration: 5,
      basePriority: 60,
      roleAffinity: ['farmer'],
      maxWorkers: 2,
    };

    const farmer = makeVillager({ id: 'v_1', role: 'farmer', traits: ['green_thumb', 'early_bird'] });
    const miner = makeVillager({ id: 'v_1', role: 'miner', traits: ['steady', 'night_owl'] });

    // Role + preferred trait + morning bonus give farmer a clear margin over miner
    expect(scoreJob(farmer, farmJob, sim)).toBeGreaterThan(scoreJob(miner, farmJob, sim) + 30);

    // Rain lover scores higher in rain than non-rain-lover on same job
    const rainLover = makeVillager({ id: 'v_2', role: 'fisher', traits: ['rain_lover', 'steady'] });
    const neutral = makeVillager({ id: 'v_2', role: 'fisher', traits: ['social', 'steady'] });
    const fishJob: Job = {
      id: 'job:fish',
      kind: 'fish_river',
      title: '垂钓',
      targetTx: 126,
      targetTy: 80,
      duration: 6,
      basePriority: 60,
      roleAffinity: ['fisher'],
      maxWorkers: 2,
    };
    expect(scoreJob(rainLover, fishJob, sim)).toBeGreaterThan(scoreJob(neutral, fishJob, sim) + 10);

    // Local biome gravity: same distance job in villager's homeBiome gets +18 boost
    const valleyVillager = makeVillager({ id: 'v_3', homeBiome: 'valley', tx: 124, ty: 80 });
    const meadowVillager = makeVillager({ id: 'v_3', homeBiome: 'meadow', tx: 124, ty: 80 });
    const valleyScore = scoreJob(valleyVillager, farmJob, sim);
    const meadowScore = scoreJob(meadowVillager, farmJob, sim);
    expect(valleyScore - meadowScore).toBeCloseTo(18, 5);
  });

  it('tracks buddy pairing, morale boost, and mentored skill progression', () => {
    const climate = { dayOfYear: 120, month: 5, season: '春' as const, hour: 10, weather: '晴' as const };
    const job: Job = {
      id: 'build:p1',
      kind: 'build_plot',
      title: '营造',
      plotId: 'p1',
      targetTx: 124,
      targetTy: 80,
      duration: 5,
      basePriority: 90,
      roleAffinity: ['builder'],
      maxWorkers: 3,
    };

    const apprentice = makeVillager({
      id: 'v_app',
      name: '小满',
      role: 'builder',
      traits: ['social', 'craftsman'],
      mood: 50,
      skills: { builder: 12 },
      job,
    });
    const mentor = makeVillager({
      id: 'v_men',
      name: '青梧',
      role: 'builder',
      traits: ['steady', 'craftsman'],
      mood: 80,
      skills: { builder: 48 },
      tx: 125,
      ty: 80,
      job,
    });

    const soloCopy = makeVillager({
      ...apprentice,
      id: 'v_solo',
      skills: { builder: 12 },
      mood: 50,
    });

    for (let i = 0; i < 15; i += 1) {
      updateVillagerVitals(apprentice, [apprentice, mentor], climate, true);
      updateVillagerVitals(soloCopy, [soloCopy], climate, true);
    }

    expect(apprentice.buddyName).toBe('青梧');
    expect(apprentice.mood).toBeGreaterThan(soloCopy.mood);
    expect(apprentice.skills.builder!).toBeGreaterThan(soloCopy.skills.builder!);

    const beforeComplete = apprentice.skills.builder!;
    const soloBeforeComplete = soloCopy.skills.builder!;
    growSkillOnCompletion(apprentice, [apprentice, mentor], job);
    growSkillOnCompletion(soloCopy, [soloCopy], job);

    expect(apprentice.skills.builder! - beforeComplete).toBeGreaterThan(
      soloCopy.skills.builder! - soloBeforeComplete,
    );
  });

  it('scales dynamic villager immigration smoothly up to popSoftCap (40+ villagers)', () => {
    const sim = new VillageSim(20261226);
    sim.useRealClock = false;
    sim.setPopSoftCap(46);

    // Run ~260 permits over accelerated ticks so housing, farms & bridge scale up
    for (let round = 0; round < 65; round += 1) {
      sim.grantPermit(4);
      for (let t = 0; t < 160; t += 1) {
        sim.step();
      }
      if (sim.villagers.length >= 44) break;
    }

    expect(sim.villagers.length).toBeGreaterThanOrEqual(40);
    expect(sim.villagers.length).toBeLessThanOrEqual(sim.settings.popSoftCap);
    expect(sim.getBedCapacity()).toBeGreaterThanOrEqual(sim.villagers.length);

    // All villagers have unique names and valid non-contradictory traits
    const names = new Set(sim.villagers.map((v) => v.name));
    expect(names.size).toBe(sim.villagers.length);
    for (const v of sim.villagers) {
      expect(v.traits.length).toBeGreaterThanOrEqual(2);
      expect(v.traits.includes('early_bird') && v.traits.includes('night_owl')).toBe(false);
    }
  });

  it('round-trips serializeSave -> parseSave -> VillageSim.fromSave compactly and accurately', () => {
    const sim = new VillageSim(20260707);
    sim.useRealClock = false;
    for (let round = 0; round < 20; round += 1) {
      sim.grantPermit(3);
      for (let t = 0; t < 95; t += 1) sim.step();
    }
    sim.journal.totalCompleted = 33;
    sim.journal.totalFlowers = 12;
    sim.resources.flowers = 12;

    const raw = serializeSave(sim.toSave());
    // Compact size: untouched wild plots omitted and transient paths stripped
    expect(raw.length).toBeLessThan(80 * 1024);

    const parsed = parseSave(raw);
    expect(parsed.version).toBe(4);
    expect(Object.keys(parsed.plots).length).toBeLessThan(sim.map.plots.length);
    for (const v of parsed.villagers) {
      expect(v.path).toEqual([]);
      expect(v.job).toBeNull();
    }

    const restored = VillageSim.fromSave(parsed);
    expect(restored.seed).toBe(sim.seed);
    expect(restored.day).toBe(sim.day);
    expect(restored.getBuiltCount()).toBe(sim.getBuiltCount());
    expect(restored.map.hasBridgeToWest()).toBe(sim.map.hasBridgeToWest());
    expect(restored.villagers.length).toBe(sim.villagers.length);
    expect(restored.villagers.map((v) => ({ name: v.name, role: v.role, traits: v.traits }))).toEqual(
      sim.villagers.map((v) => ({ name: v.name, role: v.role, traits: v.traits })),
    );
    expect(restored.journal.totalCompleted).toBe(33);
    expect(restored.journal.totalFlowers).toBe(12);
    expect(restored.resources).toEqual(sim.resources);

    // Invalid saves must throw
    expect(() => parseSave('')).toThrow();
    expect(() => parseSave('{not-json')).toThrow();
    expect(() => parseSave(JSON.stringify({ version: 3 }))).toThrow();
  });
});
