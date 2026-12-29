import { describe, expect, it } from 'vitest';
import { getBlueprint } from '../src/blueprints';
import { VillagePlanner, VillageSim } from '../src/sim';
import type { PlotStage } from '../src/types';

function stepUntil(sim: VillageSim, predicate: () => boolean, maxTicks = 2500): boolean {
  for (let i = 0; i < maxTicks; i += 1) {
    if (predicate()) return true;
    sim.step();
  }
  return predicate();
}

describe('Autonomous VillagePlanner, proposal swapping, multi-stage construction & seed diversity', () => {
  it('returns Top 3 diverse proposals with non-empty Chinese reasons', () => {
    const sim = new VillageSim(20261226);
    const planner = new VillagePlanner();
    const proposals = planner.propose(sim);

    expect(proposals.length).toBe(3);

    const bpIds = new Set(proposals.map((p) => p.blueprintId));
    const plotIds = new Set(proposals.map((p) => p.plotId));
    expect(bpIds.size).toBe(3);
    expect(plotIds.size).toBe(3);

    for (const p of proposals) {
      expect(p.reason.trim().length).toBeGreaterThan(6);
      expect(Number.isFinite(p.score)).toBe(true);
      const plot = sim.map.getPlotDef(p.plotId);
      const bp = getBlueprint(p.blueprintId);
      expect(plot).toBeDefined();
      expect(plot!.biome).toBe(p.biome);
      expect(bp.allowedBiomes).toContain(plot!.biome);
      expect(bp.siteTag).toBe(plot!.siteTag);
    }
  });

  it('allows swapActivePlan() during planned stage and rejects swap once locked in clearing', () => {
    const sim = new VillageSim(20261226);
    sim.useRealClock = false;

    // First permit enters 'planned' stage (unlocked)
    expect(sim.grantPermit(1)).toBe(true);
    expect(sim.activePlan).not.toBeNull();
    expect(sim.activePlan!.locked).toBe(false);
    expect(sim.activePlan!.alternatives.length).toBeGreaterThanOrEqual(2);

    const originalPlotId = sim.activePlan!.plotId;
    const originalBpId = sim.activePlan!.blueprintId;
    const alt0 = sim.activePlan!.alternatives[0];

    expect(sim.getPlotState(originalPlotId).stage).toBe('planned');

    // Swap to alternative #0 before clearing
    expect(sim.swapActivePlan(0)).toBe(true);
    expect(sim.activePlan!.plotId).toBe(alt0.plotId);
    expect(sim.activePlan!.blueprintId).toBe(alt0.blueprintId);
    expect(sim.getPlotState(alt0.plotId).stage).toBe('planned');
    if (originalPlotId !== alt0.plotId) {
      expect(sim.getPlotState(originalPlotId).stage).toBe('wild');
      expect(sim.getPlotState(originalPlotId).blueprintId).toBeNull();
    }
    // Original proposal is preserved as alternative[0] so user can swap back
    expect(sim.activePlan!.alternatives[0].plotId).toBe(originalPlotId);
    expect(sim.activePlan!.alternatives[0].blueprintId).toBe(originalBpId);

    // Second permit locks plan and moves plot to 'clearing'
    expect(sim.grantPermit(1)).toBe(true);
    expect(sim.activePlan!.locked).toBe(true);
    expect(sim.getPlotState(alt0.plotId).stage).toBe('clearing');
    expect(sim.getPlotState(alt0.plotId).locked).toBe(true);

    // Swapping must now be rejected
    expect(sim.swapActivePlan(0)).toBe(false);
    expect(sim.activePlan!.plotId).toBe(alt0.plotId);
  });

  it('visibly steps multi-stage construction wild -> planned -> clearing (fells trees & yields wood) -> foundation (hauls) -> framing -> built', () => {
    const sim = new VillageSim(20261226);
    sim.useRealClock = false;

    // Build 2 quick starter plots so standard 5-stage blueprints (with foundation) become eligible
    for (let i = 0; i < 6; i += 1) {
      sim.grantPermit(1);
      for (let t = 0; t < 160; t += 1) sim.step();
    }
    // Let active build finish cleanly if any
    stepUntil(sim, () => sim.activePlan === null, 600);
    if (sim.activePlan) {
      const st = sim.getPlotState(sim.activePlan.plotId);
      const missing = Math.max(0, st.permitsNeeded - st.permitsGranted);
      if (missing > 0) sim.grantPermit(missing);
      stepUntil(sim, () => sim.activePlan === null, 800);
    }

    // Ensure adequate stock so hauling runs promptly
    sim.resources.wood = Math.max(sim.resources.wood, 40);
    sim.resources.stone = Math.max(sim.resources.stone, 30);

    // Grant 1 permit to start a new planned project; if primary skips foundation, check alternatives or advance to one that uses foundation
    expect(sim.grantPermit(1)).toBe(true);
    expect(sim.activePlan).not.toBeNull();

    let bp = getBlueprint(sim.activePlan!.blueprintId);
    if (!bp.stages.includes('foundation')) {
      const foundationAltIdx = sim.activePlan!.alternatives.findIndex((a) =>
        getBlueprint(a.blueprintId).stages.includes('foundation'),
      );
      if (foundationAltIdx >= 0) {
        expect(sim.swapActivePlan(foundationAltIdx)).toBe(true);
        bp = getBlueprint(sim.activePlan!.blueprintId);
      }
    }

    // Verify we have a 5-stage blueprint with foundation (if still small, finish it and pick next)
    if (!bp.stages.includes('foundation')) {
      sim.grantPermit(bp.stagePermits - 1);
      stepUntil(sim, () => sim.activePlan === null, 800);
      sim.grantPermit(1);
      const foundationAltIdx = sim.activePlan!.alternatives.findIndex((a) =>
        getBlueprint(a.blueprintId).stages.includes('foundation'),
      );
      if (foundationAltIdx >= 0 && !getBlueprint(sim.activePlan!.blueprintId).stages.includes('foundation')) {
        sim.swapActivePlan(foundationAltIdx);
      }
      bp = getBlueprint(sim.activePlan!.blueprintId);
    }

    expect(bp.stages).toEqual(['planned', 'clearing', 'foundation', 'framing', 'built']);

    const plotId = sim.activePlan!.plotId;
    const seenStages: PlotStage[] = ['wild'];
    const recordStage = () => {
      const s = sim.getPlotState(plotId).stage;
      if (seenStages[seenStages.length - 1] !== s) {
        seenStages.push(s);
      }
    };

    recordStage(); // planned
    expect(sim.getPlotState(plotId).stage).toBe('planned');

    const treesBeforeClearing = sim.getPlotState(plotId).treesRemaining;
    const plotTreesBefore = sim.map.getPlotTrees(plotId).filter((t) => !t.felled).length;
    const woodBeforeClearing = sim.resources.wood;

    // Permit #2: planned -> clearing
    sim.grantPermit(1);
    recordStage();
    expect(sim.getPlotState(plotId).stage).toBe('clearing');

    // Run until clearing work finishes -> trees felled & wood yielded
    const cleared = stepUntil(
      sim,
      () => {
        const st = sim.getPlotState(plotId);
        return st.stageWorkDone >= st.stageWorkRequired && st.treesRemaining === 0;
      },
      1200,
    );
    expect(cleared).toBe(true);
    expect(sim.getPlotState(plotId).treesRemaining).toBeLessThan(treesBeforeClearing);
    if (plotTreesBefore > 0) {
      const unfelledAfter = sim.map.getPlotTrees(plotId).filter((t) => !t.felled).length;
      expect(unfelledAfter).toBe(0);
    }
    expect(sim.resources.wood).toBeGreaterThan(woodBeforeClearing);

    // Permit #3: clearing -> foundation
    sim.grantPermit(1);
    recordStage();
    expect(sim.getPlotState(plotId).stage).toBe('foundation');

    // Step through foundation: verify materials hauled & foundation work done
    const foundationDone = stepUntil(
      sim,
      () => {
        const st = sim.getPlotState(plotId);
        return (
          st.woodDelivered >= bp.woodCost &&
          st.stoneDelivered >= bp.stoneCost &&
          st.stageWorkDone >= st.stageWorkRequired
        );
      },
      1800,
    );
    expect(foundationDone).toBe(true);
    expect(sim.getPlotState(plotId).woodDelivered).toBeGreaterThanOrEqual(bp.woodCost);
    expect(sim.getPlotState(plotId).stoneDelivered).toBeGreaterThanOrEqual(bp.stoneCost);

    // Permit #4: foundation -> framing
    sim.grantPermit(1);
    recordStage();
    expect(sim.getPlotState(plotId).stage).toBe('framing');

    // Grant any remaining permits needed (e.g. 5th/6th for major structures)
    const remainingPermits = Math.max(
      0,
      sim.getPlotState(plotId).permitsNeeded - sim.getPlotState(plotId).permitsGranted,
    );
    if (remainingPermits > 0) {
      sim.grantPermit(remainingPermits);
    }

    const builtOk = stepUntil(
      sim,
      () => {
        recordStage();
        return sim.getPlotState(plotId).stage === 'built';
      },
      1800,
    );
    expect(builtOk).toBe(true);
    expect(seenStages).toEqual(['wild', 'planned', 'clearing', 'foundation', 'framing', 'built']);
  });

  it('produces genuinely distinct town layouts across different seeds', () => {
    const runSeed = (seed: number): string[] => {
      const sim = new VillageSim(seed);
      sim.useRealClock = false;
      for (let round = 0; round < 24; round += 1) {
        sim.grantPermit(3);
        for (let t = 0; t < 130; t += 1) sim.step();
      }
      return Object.values(sim.plots)
        .filter((p) => p.stage === 'built')
        .map((p) => `${p.id}:${p.blueprintId}`)
        .sort();
    };

    const layoutA = runSeed(10101);
    const layoutB = runSeed(20202);
    const layoutC = runSeed(90909);

    expect(layoutA.length).toBeGreaterThanOrEqual(8);
    expect(layoutB.length).toBeGreaterThanOrEqual(8);
    expect(layoutC.length).toBeGreaterThanOrEqual(8);

    expect(layoutA.join('|')).not.toBe(layoutB.join('|'));
    expect(layoutB.join('|')).not.toBe(layoutC.join('|'));
    expect(layoutA.join('|')).not.toBe(layoutC.join('|'));
  });
});
