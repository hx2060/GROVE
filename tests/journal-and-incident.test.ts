import { describe, expect, it } from 'vitest';
import {
  VillageSim,
  addExtraTask,
  completeExtraTask,
  computeClimate,
  getDaylightFactor,
  planMainTask,
  rollJournalToDay,
  seasonFromMonth,
  settleMainTask,
} from '../src/sim';

describe('Habit Journal, non-destructive incident lifecycle & seasonal climate rules', () => {
  it('rewards main task completion with a permit, handles repeat carryover, and prevents double-claiming', () => {
    const sim = new VillageSim(20261226);
    sim.useRealClock = false;
    const day0 = 20450;
    sim.journal.current.day = day0;

    expect(planMainTask(sim.journal, '阅读 30 分钟', true)).toBe(true);
    expect(sim.journal.repeat).toBe('阅读 30 分钟');
    expect(sim.activePlan).toBeNull();

    // Complete main task -> grants & spends 1 permit -> starts first autonomous plan
    expect(settleMainTask(sim.journal, '完成', day0, sim)).toBe(true);
    expect(sim.journal.totalCompleted).toBe(1);
    expect(sim.journal.lastClaimDay).toBe(day0);
    expect(sim.activePlan).not.toBeNull();
    expect(sim.getPlotState(sim.activePlan!.plotId).stage).toBe('planned');

    // Second settle on same day is rejected
    expect(settleMainTask(sim.journal, '完成', day0, sim)).toBe(false);
    expect(sim.journal.totalCompleted).toBe(1);

    // Next day rolls forward with repeat task automatically pre-filled
    expect(rollJournalToDay(sim.journal, day0 + 1)).toBe(true);
    expect(sim.journal.current.day).toBe(day0 + 1);
    expect(sim.journal.current.title).toBe('阅读 30 分钟');
    expect(sim.journal.current.result).toBeUndefined();
    expect(sim.journal.history.length).toBe(1);
  });

  it('awards flowers and villager mood boost for extra tasks (up to 4)', () => {
    const sim = new VillageSim(20261226);
    sim.villagers[0].mood = 60;
    const beforeFlowers = sim.resources.flowers;

    expect(addExtraTask(sim.journal, '散步 15 分钟')).toBe(true);
    expect(addExtraTask(sim.journal, '散步 15 分钟')).toBe(false); // duplicate rejected
    expect(addExtraTask(sim.journal, '喝一杯温水')).toBe(true);
    expect(addExtraTask(sim.journal, '整理桌面')).toBe(true);
    expect(addExtraTask(sim.journal, '伸展 5 分钟')).toBe(true);
    expect(addExtraTask(sim.journal, '第五件超限')).toBe(false); // max 4

    expect(completeExtraTask(sim.journal, 0, sim)).toBe(true);
    expect(completeExtraTask(sim.journal, 0, sim)).toBe(false); // already done
    expect(sim.journal.totalFlowers).toBe(1);
    expect(sim.resources.flowers).toBe(beforeFlowers + 1);
    expect(sim.villagers[0].mood).toBe(68);
  });

  it('allows resting with zero penalty and no incident', () => {
    const sim = new VillageSim(20261226);
    const day0 = 20460;
    sim.journal.current.day = day0;

    expect(planMainTask(sim.journal, '写实验日志', false)).toBe(true);
    expect(settleMainTask(sim.journal, '休息', day0, sim)).toBe(true);
    expect(sim.journal.current.result).toBe('休息');
    expect(sim.journal.totalCompleted).toBe(0);
    expect(sim.journal.totalMisses).toBe(0);
    expect(sim.incident).toBeNull();
    expect(sim.activePlan).toBeNull();
  });

  it('triggers a non-destructive raid/fire on miss (>=3 built plots) that rescues and repairs cleanly', () => {
    const sim = new VillageSim(20261226);
    sim.useRealClock = false;

    // Build at least 4 structures so miss triggers an incident
    for (let r = 0; r < 8; r += 1) {
      sim.grantPermit(3);
      for (let t = 0; t < 120; t += 1) sim.step();
    }
    const builtBefore = sim.getBuiltCount();
    expect(builtBefore).toBeGreaterThanOrEqual(4);
    const woodBefore = sim.resources.wood;

    const day0 = 20470;
    sim.journal.current.day = day0;
    expect(planMainTask(sim.journal, '完成核心冲刺', false)).toBe(true);
    expect(settleMainTask(sim.journal, '失约', day0, sim)).toBe(true);

    expect(sim.journal.totalMisses).toBe(1);
    expect(sim.incident).not.toBeNull();
    expect(sim.incident!.active).toBe(true);
    expect(sim.incident!.firePlotIds.length).toBeGreaterThanOrEqual(1);
    expect(sim.incident!.raiders.length).toBeGreaterThanOrEqual(2);

    const affectedIds = [...sim.incident!.firePlotIds];
    for (const id of affectedIds) {
      expect(sim.getPlotState(id).fireLevel).toBeGreaterThan(0);
    }

    // Complete next day's task (or request aid) dispatches rescue
    expect(sim.requestRescueAid()).toBe(true);
    expect(sim.incident!.responding).toBe(true);

    // Step until all fires are doused and all damaged plots repaired
    let resolved = false;
    for (let t = 0; t < 1200; t += 1) {
      sim.step();
      if (sim.incident === null) {
        resolved = true;
        break;
      }
    }
    expect(resolved).toBe(true);

    // Strictly non-destructive: zero buildings lost, all affected plots remain built & repaired
    expect(sim.getBuiltCount()).toBeGreaterThanOrEqual(builtBefore);
    for (const id of affectedIds) {
      const st = sim.getPlotState(id);
      expect(st.stage).toBe('built');
      expect(st.fireLevel ?? 0).toBe(0);
      expect(Boolean(st.damaged)).toBe(false);
    }
    expect(sim.resources.wood).toBeGreaterThanOrEqual(Math.min(woodBefore, 0));
  });

  it('computes accurate seasonal climate and enforces winter-only snow rule', () => {
    // Season boundaries: months 3/6/9/12 start 春/夏/秋/冬
    expect(seasonFromMonth(3)).toBe('春');
    expect(seasonFromMonth(5)).toBe('春');
    expect(seasonFromMonth(6)).toBe('夏');
    expect(seasonFromMonth(8)).toBe('夏');
    expect(seasonFromMonth(9)).toBe('秋');
    expect(seasonFromMonth(11)).toBe('秋');
    expect(seasonFromMonth(12)).toBe('冬');
    expect(seasonFromMonth(1)).toBe('冬');
    expect(seasonFromMonth(2)).toBe('冬');

    // Date-based check (Dec 27 is Winter)
    const dec = computeClimate(new Date(2026, 11, 27, 12, 0), undefined, 20261226);
    expect(dec.month).toBe(12);
    expect(dec.season).toBe('冬');

    // Sweep all 365 days × 8 3-hour weather slots: snow ONLY in winter, rain NEVER in winter
    let snowSlotsInWinter = 0;
    let rainSlotsNonWinter = 0;
    for (let d = 0; d < 365; d += 1) {
      for (let h = 0; h < 24; h += 3) {
        const c = computeClimate(d, h, 20261226);
        if (c.season === '冬') {
          expect(c.weather).not.toBe('雨');
          if (c.weather === '雪') snowSlotsInWinter += 1;
        } else {
          expect(c.weather).not.toBe('雪');
          if (c.weather === '雨') rainSlotsNonWinter += 1;
        }
      }
    }
    expect(snowSlotsInWinter).toBeGreaterThan(20);
    expect(rainSlotsNonWinter).toBeGreaterThan(50);

    // Daylight factor is bright at noon and dark at midnight
    const noon = computeClimate(new Date(2026, 4, 15, 13, 0), 13, 1);
    const midnight = computeClimate(new Date(2026, 4, 15, 2, 0), 2, 1);
    expect(getDaylightFactor(noon)).toBeGreaterThan(0.75);
    expect(getDaylightFactor(midnight)).toBeLessThan(0.15);
  });
});
