import type { HumanAction, HumanHairStyle } from '../village-types';
import { BIOME_META, ROLE_META, STAGE_META, getBlueprint } from '../blueprints';
import { PathQueue, SpatialHash, WorldMap } from '../map';
import { SeededRng, normalizeSeed } from '../rng';
import {
  DEFAULT_WORLD_SETTINGS,
  ROLE_IDS,
  TILE,
  createEmptyResources,
  indexToTile,
  type ActivePlan,
  type BiomeId,
  type BlueprintId,
  type ClimateState,
  type IncidentState,
  type Job,
  type PlotState,
  type Proposal,
  type ResourceKey,
  type Resources,
  type RoleId,
  type VillageEvent,
  type VillageEventCategory,
  type VillagerState,
  type WorldSave,
  type WorldSettings,
} from '../types';
import { requestAid, stepIncident, triggerIncident } from './incident';
import { buildJobBoard, scoreJob } from './jobs';
import { createJournal } from './journal';
import { proposeNextBuilds } from './planner';
import { computeClimate } from './seasons';
import {
  generateVillagerName,
  getTraitMoveSpeed,
  getTraitWorkMultiplier,
  growSkillOnCompletion,
  pickTraits,
  updateVillagerVitals,
} from './traits';

export const TICK = 0.25;
const SIM_SECONDS_PER_HOUR = 10; // 240s per simulated day in accelerated/stress mode
const SIM_START_DAY_OF_YEAR = 65; // Early March (春) for simulated preview/stress mode
const HAIR_STYLES: readonly HumanHairStyle[] = [
  'bowlhair',
  'curlyhair',
  'longhair',
  'mophair',
  'shorthair',
  'spikeyhair',
] as const;

export class VillageSim {
  readonly map: WorldMap;
  seed: number;
  clock: number;
  day: number;
  simHour: number;
  resources: Resources;
  plots: Record<string, PlotState>;
  villagers: VillagerState[];
  activePlan: ActivePlan | null;
  journal: ReturnType<typeof createJournal>;
  climate: ClimateState;
  incident: IncidentState | null;
  events: VillageEvent[];
  settings: WorldSettings;
  useRealClock: boolean;

  private rng: SeededRng;
  private pathQueue: PathQueue;
  private spatialHash: SpatialHash<VillagerState>;
  private tickAccumulator = 0;
  private tickCount = 0;
  private immigrationCooldown = 25;
  private nextVillagerSeq = 1;
  private pendingPathVillagers = new Set<string>();
  private blockedJobCooldown = new Map<string, number>();
  private gatherSpotCache: Record<'wood' | 'stone' | 'fish', { tx: number; ty: number }[]> | null = null;
  private gatherSpotCacheTick = -1000;

  constructor(seed = 20261226, save?: WorldSave) {
    this.seed = normalizeSeed(save ? save.seed : seed);
    this.map = new WorldMap(this.seed);
    this.rng = new SeededRng(this.seed ^ 0x51a7c3d1);
    this.pathQueue = new PathQueue();
    this.spatialHash = new SpatialHash<VillagerState>();

    this.clock = save ? save.clock : 0;
    this.day = save ? save.day : 0;
    this.simHour = 8;
    this.useRealClock = true;
    this.resources = save ? { ...createEmptyResources(), ...save.resources } : createEmptyResources();
    this.plots = {};
    this.villagers = [];
    this.activePlan = save?.activePlan
      ? {
          ...save.activePlan,
          alternatives: save.activePlan.alternatives.map((alt) => ({ ...alt })),
        }
      : null;
    this.journal = save
      ? {
          ...save.journal,
          current: {
            ...save.journal.current,
            extras: save.journal.current.extras.map((e) => ({ ...e })),
          },
          history: save.journal.history.map((h) => ({
            ...h,
            extras: h.extras.map((e) => ({ ...e })),
          })),
        }
      : createJournal();
    this.incident = save?.incident
      ? {
          ...save.incident,
          firePlotIds: [...save.incident.firePlotIds],
          raiders: save.incident.raiders.map((r) => ({ ...r })),
        }
      : null;
    this.events = save ? save.events.slice(-60).map((e) => ({ ...e })) : [];
    this.settings = save
      ? {
          popSoftCap: Math.max(12, Math.min(80, Math.round(save.settings.popSoftCap))),
          autoDirectorInCompact: Boolean(save.settings.autoDirectorInCompact),
          fpsCap: save.settings.fpsCap === 8 ? 8 : 30,
        }
      : { ...DEFAULT_WORLD_SETTINGS };

    this.climate = computeClimate(new Date(), undefined, this.seed);
    this.simHour = this.climate.hour;

    // Count wild trees per plot from generated map
    const treeCountByPlot = new Map<string, number>();
    for (const tree of this.map.trees) {
      if (tree.plotId && !tree.felled) {
        treeCountByPlot.set(tree.plotId, (treeCountByPlot.get(tree.plotId) ?? 0) + 1);
      }
    }

    for (const def of this.map.plots) {
      this.plots[def.id] = {
        id: def.id,
        stage: 'wild',
        blueprintId: null,
        permitsGranted: 0,
        permitsNeeded: 0,
        stageWorkDone: 0,
        stageWorkRequired: 0,
        woodDelivered: 0,
        stoneDelivered: 0,
        locked: false,
        builtDay: null,
        treesRemaining: treeCountByPlot.get(def.id) ?? 6,
      };
    }

    if (save) {
      // Overlay saved plots; apply built bridges first so bridge unlock is active immediately
      const savedEntries = Object.entries(save.plots);
      const bridgeFirst = savedEntries.sort(([, a], [, b]) => {
        const aBridge = a.blueprintId && getBlueprint(a.blueprintId).category === 'bridge' ? 0 : 1;
        const bBridge = b.blueprintId && getBlueprint(b.blueprintId).category === 'bridge' ? 0 : 1;
        return aBridge - bBridge;
      });
      for (const [id, savedPlot] of bridgeFirst) {
        const def = this.map.getPlotDef(id);
        if (!def) continue;
        this.plots[id] = { ...this.plots[id], ...savedPlot };
        const bp = savedPlot.blueprintId ? getBlueprint(savedPlot.blueprintId) : undefined;
        this.map.applyPlotState(def, this.plots[id], bp);
      }

      this.villagers = save.villagers.map((v) => ({
        ...v,
        traits: [...v.traits],
        skills: { ...v.skills },
        path: [],
        stalledTicks: 0,
      }));
      this.nextVillagerSeq = this.villagers.length + 1;
    } else {
      // Fresh Day 0 start: clean valley with 0 built plots, activePlan = null, starter resources & founder 松果
      this.resources.wood = 12;
      this.resources.wheat = 6;
      this.spawnFounder();
      this.logEvent(
        '林工「松果」在溪桥河谷燃起营火，栖木新村的故事就此开始',
        'villager',
        this.map.campTile.tx,
        this.map.campTile.ty,
      );
    }

    this.spatialHash.rebuild(this.villagers);
  }

  static fromSave(save: WorldSave): VillageSim {
    return new VillageSim(save.seed, save);
  }

  private spawnFounder(): void {
    const start = this.map.findNearestWalkable(this.map.campTile.tx, this.map.campTile.ty, 6);
    const founder: VillagerState = {
      id: `v_${this.nextVillagerSeq++}`,
      name: '松果',
      role: 'forester',
      hair: 'curlyhair',
      traits: pickTraits(this.rng, 3),
      energy: 95,
      mood: 86,
      skills: { forester: 22, builder: 14 },
      homePlotId: null,
      homeBiome: 'valley',
      tx: start.tx,
      ty: start.ty,
      px: start.tx * TILE + TILE / 2,
      py: start.ty * TILE + TILE / 2,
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
    };
    this.villagers.push(founder);
  }

  logEvent(
    text: string,
    category: VillageEventCategory,
    tx?: number,
    ty?: number,
  ): void {
    this.events.push({
      tick: this.tickCount,
      day: this.day,
      text,
      category,
      tx,
      ty,
    });
    if (this.events.length > 60) {
      this.events.splice(0, this.events.length - 60);
    }
  }

  // ==========================================================================
  // Public Queries & Getters
  // ==========================================================================

  getNextProposals(): Proposal[] {
    return proposeNextBuilds(this);
  }

  getPlotState(id: string): PlotState {
    const st = this.plots[id];
    if (!st) {
      throw new Error(`Unknown plot id: ${id}`);
    }
    return st;
  }

  getBuiltCount(): number {
    let count = 0;
    for (const st of Object.values(this.plots)) {
      if (st.stage === 'built') count += 1;
    }
    return count;
  }

  getBedCapacity(): number {
    let beds = 2; // Starter camp tents
    for (const st of Object.values(this.plots)) {
      if (st.stage === 'built' && st.blueprintId) {
        beds += getBlueprint(st.blueprintId).beds;
      }
    }
    return beds;
  }

  getStorageCap(): number {
    let cap = 40;
    for (const st of Object.values(this.plots)) {
      if (st.stage === 'built' && st.blueprintId) {
        cap += getBlueprint(st.blueprintId).storageBonus;
      }
    }
    return cap;
  }

  getTotalFood(): number {
    return (
      this.resources.wheat +
      this.resources.flour +
      this.resources.veg +
      this.resources.fruit +
      this.resources.fish
    );
  }

  getCachedGatherSpots(kind: 'wood' | 'stone' | 'fish'): { tx: number; ty: number }[] {
    if (!this.gatherSpotCache || this.tickCount - this.gatherSpotCacheTick >= 80) {
      const camp = this.map.campTile;
      this.gatherSpotCache = {
        wood: this.map.getGatherSpots('wood', camp.tx, camp.ty, 3),
        stone: this.map.getGatherSpots('stone', camp.tx, camp.ty, 2),
        fish: this.map.getGatherSpots('fish', camp.tx, camp.ty, 2),
      };
      this.gatherSpotCacheTick = this.tickCount;
    }
    return this.gatherSpotCache[kind];
  }

  private addResource(key: ResourceKey, amount: number, allowOverflow = false): void {
    if (amount <= 0) return;
    const cap = this.getStorageCap();
    const perKindCap = Math.max(40, Math.round(cap * 0.35));
    if (allowOverflow) {
      // Even clearing/construction yields respect a generous per-resource ceiling so wood never explodes
      this.resources[key] = Math.min(perKindCap + 40, this.resources[key] + amount);
      return;
    }
    if (this.resources[key] >= perKindCap) return;
    const roomKind = perKindCap - this.resources[key];
    this.resources[key] += Math.min(amount, roomKind);
  }

  setPopSoftCap(cap: number): void {
    if (!Number.isFinite(cap)) return;
    this.settings.popSoftCap = Math.max(12, Math.min(80, Math.round(cap)));
  }

  getVillagerAction(v: VillagerState): HumanAction {
    if (v.path.length > 0) {
      if (
        v.cargo !== null ||
        v.job?.kind === 'haul_build' ||
        v.job?.kind === 'haul_goods'
      ) {
        return 'carry';
      }
      if (v.job?.kind === 'douse_fire' || v.job?.kind === 'defend_raid') {
        return 'run';
      }
      return 'walk';
    }

    if (!v.job) return 'idle';

    switch (v.job.kind) {
      case 'clear_plot':
      case 'chop_wood':
        return 'axe';
      case 'build_plot':
      case 'repair_plot':
        return 'hammer';
      case 'mine_stone':
        return 'mining';
      case 'sow_crop':
        return 'dig';
      case 'water_crop':
      case 'fill_water':
      case 'douse_fire':
        return 'water';
      case 'harvest_crop':
      case 'mill_flour':
      case 'tend_sheep':
      case 'trade_ship':
        return 'doing';
      case 'fish_river':
        return v.jobElapsed < v.job.duration * 0.2 ? 'cast' : 'reeling';
      case 'haul_build':
      case 'haul_goods':
        return 'carry';
      case 'defend_raid':
        return 'attack';
      case 'rest':
        return 'waiting';
      case 'socialize':
        return 'idle';
      default:
        return 'idle';
    }
  }

  getVillagerTaskLabel(v: VillagerState): string {
    if (!v.job) return '散步巡村';
    if (v.path.length > 0) return `前往${v.job.title}`;
    return v.job.title;
  }

  getDirectorFocus(): { x: number; y: number; zoom: number; label: string } {
    // 1. Active fire
    if (this.incident?.active) {
      const firePlotId =
        this.incident.firePlotIds.find((id) => (this.plots[id]?.fireLevel ?? 0) > 0) ??
        this.incident.firePlotIds[0];
      const def = firePlotId ? this.map.getPlotDef(firePlotId) : undefined;
      if (def) {
        return {
          x: (def.tx + def.w * 0.5) * TILE,
          y: (def.ty + def.h * 0.5) * TILE,
          zoom: 1.35,
          label: `紧急救火 · ${def.name}`,
        };
      }
    }

    // 2. Active construction / planned plot
    if (this.activePlan) {
      const def = this.map.getPlotDef(this.activePlan.plotId);
      const st = this.plots[this.activePlan.plotId];
      if (def && st && st.blueprintId) {
        const bp = getBlueprint(st.blueprintId);
        return {
          x: (def.tx + def.w * 0.5) * TILE,
          y: (def.ty + def.h * 0.5) * TILE,
          zoom: 1.25,
          label: `${bp.name} · ${STAGE_META[st.stage].name}`,
        };
      }
    }

    // 3. Newest villager (arrived recently)
    if (this.villagers.length > 1) {
      const newest = this.villagers[this.villagers.length - 1];
      if (this.day - newest.arrivedDay <= 3) {
        return {
          x: newest.px,
          y: newest.py,
          zoom: 1.3,
          label: `新邻居 · ${newest.name}`,
        };
      }
    }

    // 4. Busiest villager cluster
    if (this.villagers.length > 0) {
      const cellCounts = new Map<string, { count: number; sumX: number; sumY: number; tx: number; ty: number }>();
      let best: { count: number; sumX: number; sumY: number; tx: number; ty: number } | null = null;
      for (const v of this.villagers) {
        const cx = Math.floor(v.tx / 16);
        const cy = Math.floor(v.ty / 16);
        const key = `${cx},${cy}`;
        const bucket = cellCounts.get(key) ?? { count: 0, sumX: 0, sumY: 0, tx: v.tx, ty: v.ty };
        bucket.count += 1;
        bucket.sumX += v.px;
        bucket.sumY += v.py;
        cellCounts.set(key, bucket);
        if (!best || bucket.count > best.count) {
          best = bucket;
        }
      }
      if (best) {
        const x = best.sumX / best.count;
        const y = best.sumY / best.count;
        const biome = this.map.biomeAt(Math.floor(x / TILE), Math.floor(y / TILE));
        return {
          x,
          y,
          zoom: 1.1,
          label: `村落日常 · ${BIOME_META[biome].name}`,
        };
      }
    }

    return {
      x: this.map.campTile.tx * TILE,
      y: this.map.campTile.ty * TILE,
      zoom: 1.2,
      label: '溪桥营地',
    };
  }

  // ==========================================================================
  // Permits, Autonomous Proposals & Multi-Stage Construction
  // ==========================================================================

  grantPermit(count = 1): boolean {
    const n = Math.max(1, Math.floor(count));
    this.journal.permitsAvailable += n;
    let applied = false;
    while (this.journal.permitsAvailable > 0) {
      if (!this.spendPermit()) break;
      applied = true;
    }
    return applied || n > 0;
  }

  spendPermit(): boolean {
    if (this.journal.permitsAvailable <= 0) return false;

    if (!this.activePlan) {
      const proposals = proposeNextBuilds(this);
      if (proposals.length === 0) return false;

      const primary = proposals[0];
      const alternatives = proposals.slice(1);
      const def = this.map.getPlotDef(primary.plotId);
      const st = this.plots[primary.plotId];
      if (!def || !st) return false;

      const bp = getBlueprint(primary.blueprintId);
      st.stage = 'planned';
      st.blueprintId = primary.blueprintId;
      st.permitsGranted = 1;
      st.permitsNeeded = bp.stagePermits;
      st.stageWorkDone = 0;
      st.stageWorkRequired = 0;
      st.woodDelivered = 0;
      st.stoneDelivered = 0;
      st.locked = false;

      this.activePlan = {
        plotId: primary.plotId,
        blueprintId: primary.blueprintId,
        alternatives,
        locked: false,
      };
      this.journal.permitsAvailable -= 1;

      this.map.applyPlotState(def, st, bp);
      this.logEvent(
        `村庄提议在${def.name}新建「${bp.name}」：${primary.reason}`,
        'build',
        def.doorTx,
        def.doorTy,
      );
      return true;
    }

    const activeState = this.plots[this.activePlan.plotId];
    if (!activeState || !activeState.blueprintId) {
      this.activePlan = null;
      return this.spendPermit();
    }

    if (activeState.permitsGranted >= activeState.permitsNeeded) {
      return false;
    }

    const bp = getBlueprint(activeState.blueprintId);
    const def = this.map.getPlotDef(activeState.id);
    if (!def) return false;

    activeState.permitsGranted += 1;
    this.journal.permitsAvailable -= 1;

    if (activeState.stage === 'planned') {
      activeState.locked = true;
      this.activePlan.locked = true;
      activeState.stage = 'clearing';
      activeState.stageWorkDone = 0;
      activeState.stageWorkRequired = Math.max(10, bp.workPerStage.clearing);
      this.map.applyPlotState(def, activeState, bp);
      this.logEvent(
        `「${bp.name}」选址已锁定，村民动身前往${def.name}清地备料`,
        'build',
        def.doorTx,
        def.doorTy,
      );
    } else {
      this.tryAdvancePlotStage(activeState);
    }

    return true;
  }

  swapActivePlan(altIndex: number): boolean {
    if (!this.activePlan || this.activePlan.locked) return false;
    const alt = this.activePlan.alternatives[altIndex];
    if (!alt) return false;

    const oldPlotId = this.activePlan.plotId;
    const oldBpId = this.activePlan.blueprintId;
    const oldDef = this.map.getPlotDef(oldPlotId);
    const oldState = this.plots[oldPlotId];
    const newDef = this.map.getPlotDef(alt.plotId);
    const newState = this.plots[alt.plotId];
    if (!oldDef || !oldState || !newDef || !newState) return false;

    // Preserve previous primary as a swappable alternative
    const prevProposal: Proposal = {
      plotId: oldPlotId,
      blueprintId: oldBpId,
      score: alt.score,
      reason: `切回原提议：在${oldDef.name}建造${getBlueprint(oldBpId).name}`,
      biome: oldDef.biome,
    };

    // Reset old plot back to wild (unless swapping blueprint on the exact same plot)
    if (oldPlotId !== alt.plotId) {
      oldState.stage = 'wild';
      oldState.blueprintId = null;
      oldState.permitsGranted = 0;
      oldState.permitsNeeded = 0;
      oldState.stageWorkDone = 0;
      oldState.stageWorkRequired = 0;
      oldState.woodDelivered = 0;
      oldState.stoneDelivered = 0;
      oldState.locked = false;
      this.map.applyPlotState(oldDef, oldState);
    }

    const newBp = getBlueprint(alt.blueprintId);
    newState.stage = 'planned';
    newState.blueprintId = alt.blueprintId;
    newState.permitsGranted = 1;
    newState.permitsNeeded = newBp.stagePermits;
    newState.stageWorkDone = 0;
    newState.stageWorkRequired = 0;
    newState.woodDelivered = 0;
    newState.stoneDelivered = 0;
    newState.locked = false;
    this.map.applyPlotState(newDef, newState, newBp);

    const nextAlts = this.activePlan.alternatives.map((item, idx) =>
      idx === altIndex ? prevProposal : item,
    );
    this.activePlan = {
      plotId: alt.plotId,
      blueprintId: alt.blueprintId,
      alternatives: nextAlts,
      locked: false,
    };

    this.logEvent(
      `已将规划方案切换为「${newBp.name}」（${newDef.name}）`,
      'build',
      newDef.doorTx,
      newDef.doorTy,
    );
    return true;
  }

  private tryAdvancePlotStage(st: PlotState): void {
    if (!st.blueprintId) return;
    const bp = getBlueprint(st.blueprintId);
    const def = this.map.getPlotDef(st.id);
    if (!def) return;

    const stageIdx = bp.stages.indexOf(st.stage);
    if (stageIdx < 0 || st.stage === 'built' || st.stage === 'wild') return;

    if (st.stage === 'planned') {
      if (st.permitsGranted >= 2) {
        st.locked = true;
        if (this.activePlan?.plotId === st.id) this.activePlan.locked = true;
        st.stage = 'clearing';
        st.stageWorkDone = 0;
        st.stageWorkRequired = Math.max(10, bp.workPerStage.clearing);
        this.map.applyPlotState(def, st, bp);
      }
      return;
    }

    // Must complete physical work of current stage first
    if (st.stageWorkDone < st.stageWorkRequired) return;

    const nextStage = bp.stages[stageIdx + 1];
    if (!nextStage) return;

    if (nextStage === 'built') {
      // Must have all materials delivered and all required permits granted
      if (st.woodDelivered < bp.woodCost || st.stoneDelivered < bp.stoneCost) return;
      if (st.permitsGranted < st.permitsNeeded) return;

      st.stage = 'built';
      st.builtDay = this.day;
      st.locked = true;
      st.treesRemaining = 0;
      if (bp.cropKind) {
        st.cropStage = 0;
        st.cropWet = false;
        st.cropAge = 0;
      }

      this.map.applyPlotState(def, st, bp);

      const moodBoost = Math.min(12, 3 + bp.moraleBonus);
      for (const v of this.villagers) {
        v.mood = Math.min(100, v.mood + moodBoost);
      }

      this.logEvent(
        `「${bp.name}」在${def.name}顺利落成！`,
        'build',
        def.doorTx,
        def.doorTy,
      );

      if (this.activePlan?.plotId === st.id) {
        this.activePlan = null;
      }

      // Immediately allow immigration check on newly opened housing
      if (bp.beds > 0) {
        this.immigrationCooldown = 0;
      }

      // Apply any queued permits to start next autonomous plan cleanly
      while (this.journal.permitsAvailable > 0) {
        if (!this.spendPermit()) break;
      }
      return;
    }

    // Entering foundation or framing: require permitsGranted >= stageIdx + 2
    const permitsForNext = stageIdx + 2;
    if (st.permitsGranted < permitsForNext) return;

    st.stage = nextStage;
    st.stageWorkDone = 0;
    if (nextStage === 'foundation') {
      st.stageWorkRequired = Math.max(10, bp.workPerStage.foundation);
    } else if (nextStage === 'framing') {
      st.stageWorkRequired = Math.max(10, bp.workPerStage.framing);
    } else {
      st.stageWorkRequired = 40;
    }
    st.treesRemaining = 0;
    this.map.applyPlotState(def, st, bp);
    this.logEvent(
      `「${bp.name}」进入${STAGE_META[nextStage].name}阶段`,
      'build',
      def.doorTx,
      def.doorTy,
    );
  }

  // ==========================================================================
  // Incident Helpers
  // ==========================================================================

  triggerDemoRaid(severity = 1): boolean {
    return triggerIncident(this, severity);
  }

  requestRescueAid(): boolean {
    return requestAid(this);
  }

  // ==========================================================================
  // Simulation Loop
  // ==========================================================================

  advance(dtSeconds: number): void {
    if (!Number.isFinite(dtSeconds) || dtSeconds <= 0) return;
    this.tickAccumulator += dtSeconds;
    while (this.tickAccumulator >= TICK) {
      this.tickAccumulator -= TICK;
      this.step();
    }
  }

  step(): void {
    this.tickCount += 1;
    this.clock += TICK;

    // 1. Update clock & climate
    if (this.useRealClock) {
      this.climate = computeClimate(new Date(), undefined, this.seed);
      this.simHour = this.climate.hour;
    } else {
      this.simHour += TICK / SIM_SECONDS_PER_HOUR;
      if (this.simHour >= 24) {
        this.simHour -= 24;
        this.day += 1;
      }
      this.climate = computeClimate(
        SIM_START_DAY_OF_YEAR + this.day,
        this.simHour,
        this.seed,
      );
    }

    // 2. Step active incident
    if (this.incident?.active) {
      stepIncident(this);
    }

    // 3. Advance crop growth periodically
    if (this.tickCount % 8 === 0) {
      this.stepCrops();
    }

    // 4. Rebuild spatial hash & process bounded A* queue
    this.spatialHash.rebuild(this.villagers);
    this.pathQueue.processBudget(this.map, 10);

    // 5. Build shared job board & track active worker counts per job
    const jobBoard = buildJobBoard(this);
    const jobById = new Map<string, Job>();
    for (const j of jobBoard) {
      jobById.set(j.id, j);
    }

    const assignedCounts = new Map<string, number>();
    for (const v of this.villagers) {
      if (v.job) {
        if (!jobById.has(v.job.id)) {
          // Job expired or completed by others
          v.job = null;
          v.jobElapsed = 0;
          v.path = [];
          this.pathQueue.cancel(v.id);
          this.pendingPathVillagers.delete(v.id);
        } else {
          assignedCounts.set(v.job.id, (assignedCounts.get(v.job.id) ?? 0) + 1);
        }
      }
    }

    // 6. Step each villager (assignment -> movement -> work -> vitals)
    for (const v of this.villagers) {
      this.stepVillager(v, jobBoard, assignedCounts);
    }

    // 7. Dynamic immigration check
    this.immigrationCooldown -= 1;
    if (this.immigrationCooldown <= 0) {
      this.tryImmigrate();
      this.immigrationCooldown = 40;
    }

    // 8. Check if active plot can advance & spend queued permits if activePlan is free
    if (this.activePlan) {
      const st = this.plots[this.activePlan.plotId];
      if (st) this.tryAdvancePlotStage(st);
    } else if (this.journal.permitsAvailable > 0) {
      while (this.journal.permitsAvailable > 0) {
        if (!this.spendPermit()) break;
      }
    }
  }

  private stepCrops(): void {
    const rainWet = this.climate.weather === '雨';
    const seasonRate =
      this.climate.season === '冬' ? 0.4 : this.climate.season === '夏' ? 1.25 : 1.0;

    for (const def of this.map.plots) {
      const st = this.plots[def.id];
      if (!st || st.stage !== 'built' || !st.blueprintId) continue;
      const bp = getBlueprint(st.blueprintId);
      if (!bp.cropKind) continue;

      const stage = st.cropStage ?? 0;
      if (stage <= 0 || stage >= 5) continue;

      if (rainWet) st.cropWet = true;
      const rate = (st.cropWet ? 1.6 : 0.7) * seasonRate;
      st.cropAge = (st.cropAge ?? 0) + rate;
      if (st.cropAge >= 12) {
        st.cropAge = 0;
        st.cropStage = Math.min(5, stage + 1);
        st.cropWet = rainWet;
      }
    }
  }

  private stepVillager(
    v: VillagerState,
    jobBoard: readonly Job[],
    assignedCounts: Map<string, number>,
  ): void {
    const nearby = this.spatialHash.query(v.tx, v.ty, 4);

    // Assign job if idle and not waiting for path
    if (!v.job && !this.pendingPathVillagers.has(v.id)) {
      this.assignBestJob(v, jobBoard, assignedCounts);
    }

    // Move along path if any
    if (v.path.length > 0) {
      const nextIdx = v.path[0];
      const { tx: ntx, ty: nty } = indexToTile(nextIdx);

      if (!this.map.isWalkable(ntx, nty)) {
        v.path = [];
        v.stalledTicks += 2;
        if (v.job && v.stalledTicks < 8) {
          this.requestPathToJob(v, v.job);
        } else {
          this.dropJob(v);
        }
      } else {
        // Local steering: check crowd on next tile
        const crowd = this.spatialHash.query(ntx, nty, 1).filter((o) => o.id !== v.id && o.tx === ntx && o.ty === nty);
        const targetPxX = ntx * TILE + TILE / 2;
        const targetPxY = nty * TILE + TILE / 2;
        const dx = targetPxX - v.px;
        const dy = targetPxY - v.py;
        const dist = Math.hypot(dx, dy);

        const moveCost = Math.max(0.8, this.map.getMoveCost(ntx, nty) || 1.0);
        const speedTilesPerSec = getTraitMoveSpeed(v, this.climate);
        const stepPx = (speedTilesPerSec * TILE * TICK) / Math.sqrt(moveCost);

        if (crowd.length > 0 && v.stalledTicks < 3) {
          // Gentle lateral nudge while stepping through without deadlock
          v.stalledTicks += 1;
          const nudge = stepPx * 0.65;
          if (dist <= nudge || dist < 0.01) {
            v.px = targetPxX;
            v.py = targetPxY;
            v.tx = ntx;
            v.ty = nty;
            v.path.shift();
            v.stalledTicks = 0;
            this.map.recordFootstep(ntx, nty);
          } else {
            const perpX = -dy / dist;
            const perpY = dx / dist;
            const side = (v.id.charCodeAt(v.id.length - 1) % 2 === 0 ? 1 : -1) * 1.5;
            v.px += (dx / dist) * nudge + perpX * side;
            v.py += (dy / dist) * nudge + perpY * side;
            if (Math.abs(dx) > 0.1) v.left = dx < 0;
          }
        } else {
          if (dist <= stepPx || dist < 0.01) {
            v.px = targetPxX;
            v.py = targetPxY;
            v.tx = ntx;
            v.ty = nty;
            v.path.shift();
            v.stalledTicks = 0;
            this.map.recordFootstep(ntx, nty);
          } else {
            v.px += (dx / dist) * stepPx;
            v.py += (dy / dist) * stepPx;
            if (Math.abs(dx) > 0.1) v.left = dx < 0;
          }
        }
      }

      if (v.stalledTicks >= 8) {
        this.dropJob(v);
      }

      updateVillagerVitals(v, nearby, this.climate, false);
      return;
    }

    // Waiting for async path result
    if (this.pendingPathVillagers.has(v.id)) {
      v.stalledTicks += 1;
      if (v.stalledTicks >= 12) {
        this.dropJob(v);
      }
      updateVillagerVitals(v, nearby, this.climate, false);
      return;
    }

    // Perform work at job target
    if (v.job) {
      const distToTarget =
        Math.abs(v.tx - v.job.targetTx) + Math.abs(v.ty - v.job.targetTy);
      if (distToTarget > 3) {
        this.requestPathToJob(v, v.job);
        updateVillagerVitals(v, nearby, this.climate, false);
        return;
      }

      const workMult = getTraitWorkMultiplier(v, v.job, this.climate);
      v.jobElapsed += TICK * workMult;
      const isWorking = v.job.kind !== 'rest' && v.job.kind !== 'socialize';
      updateVillagerVitals(v, nearby, this.climate, isWorking);

      if (v.jobElapsed >= v.job.duration) {
        this.completeVillagerJob(v, v.job, nearby);
      }
      return;
    }

    // Idle
    updateVillagerVitals(v, nearby, this.climate, false);
  }

  private assignBestJob(
    v: VillagerState,
    jobBoard: readonly Job[],
    assignedCounts: Map<string, number>,
  ): void {
    let bestJob: Job | null = null;
    let bestScore = -Infinity;

    for (const job of jobBoard) {
      const count = assignedCounts.get(job.id) ?? 0;
      if (count >= job.maxWorkers) continue;

      const blockKey = `${v.id}:${job.id}`;
      const blockedUntil = this.blockedJobCooldown.get(blockKey);
      if (blockedUntil !== undefined && blockedUntil > this.tickCount) continue;

      const score = scoreJob(v, job, this);
      if (score > bestScore) {
        bestScore = score;
        bestJob = job;
      }
    }

    if (!bestJob) return;

    v.job = bestJob;
    v.jobElapsed = 0;
    v.stalledTicks = 0;
    assignedCounts.set(bestJob.id, (assignedCounts.get(bestJob.id) ?? 0) + 1);

    if (bestJob.kind === 'haul_build' && bestJob.resource) {
      v.cargo = bestJob.resource;
    } else if (bestJob.kind === 'haul_goods') {
      v.cargo = 'wheat';
    } else {
      v.cargo = null;
    }

    const dist = Math.abs(v.tx - bestJob.targetTx) + Math.abs(v.ty - bestJob.targetTy);
    if (dist > 1) {
      this.requestPathToJob(v, bestJob);
    }
  }

  private requestPathToJob(v: VillagerState, job: Job): void {
    const dest = this.map.isWalkable(job.targetTx, job.targetTy)
      ? { tx: job.targetTx, ty: job.targetTy }
      : this.map.findNearestWalkable(job.targetTx, job.targetTy, 8);

    if (dest.tx === v.tx && dest.ty === v.ty) {
      v.path = [];
      return;
    }

    this.pendingPathVillagers.add(v.id);
    this.pathQueue.enqueue(v.id, v.tx, v.ty, dest.tx, dest.ty, (path) => {
      this.pendingPathVillagers.delete(v.id);
      if (path && path.length > 0) {
        // Drop starting tile if path starts at current position
        const first = indexToTile(path[0]);
        if (first.tx === v.tx && first.ty === v.ty) {
          path.shift();
        }
        v.path = path;
        v.stalledTicks = 0;
      } else {
        // Unreachable right now: cool down this job for this villager and drop it
        if (v.job) {
          this.blockedJobCooldown.set(`${v.id}:${v.job.id}`, this.tickCount + 40);
        }
        v.job = null;
        v.jobElapsed = 0;
        v.cargo = null;
        v.path = [];
        v.stalledTicks = 0;
      }
    });
  }

  private dropJob(v: VillagerState): void {
    if (v.job) {
      this.blockedJobCooldown.set(`${v.id}:${v.job.id}`, this.tickCount + 24);
    }
    this.pathQueue.cancel(v.id);
    this.pendingPathVillagers.delete(v.id);
    v.job = null;
    v.jobElapsed = 0;
    v.cargo = null;
    v.path = [];
    v.stalledTicks = 0;
  }

  private completeVillagerJob(
    v: VillagerState,
    job: Job,
    nearby: VillagerState[],
  ): void {
    const workMult = getTraitWorkMultiplier(v, job, this.climate);
    const st = job.plotId ? this.plots[job.plotId] : undefined;
    const def = job.plotId ? this.map.getPlotDef(job.plotId) : undefined;
    const bp = st?.blueprintId ? getBlueprint(st.blueprintId) : undefined;

    switch (job.kind) {
      case 'clear_plot':
        if (st && def && bp && st.stage === 'clearing') {
          const prevDone = st.stageWorkDone;
          const workGain = 14 * workMult;
          st.stageWorkDone = Math.min(st.stageWorkRequired, prevDone + workGain);
          const fracRemaining =
            st.stageWorkRequired > 0
              ? Math.max(0, 1 - st.stageWorkDone / st.stageWorkRequired)
              : 0;
          const nextTrees = Math.ceil(st.treesRemaining * fracRemaining);
          if (nextTrees < st.treesRemaining || st.stageWorkDone >= st.stageWorkRequired) {
            st.treesRemaining =
              st.stageWorkDone >= st.stageWorkRequired ? 0 : Math.max(0, nextTrees);
            this.map.applyPlotState(def, st, bp);
          }

          // Clearing yields wood & stone into village stock
          const ratio = Math.min(1, workGain / Math.max(10, st.stageWorkRequired));
          const woodGain = Math.max(1, Math.round(bp.clearingYieldWood * ratio));
          const stoneGain = Math.round(bp.clearingYieldStone * ratio);
          this.addResource('wood', woodGain, true);
          if (stoneGain > 0) this.addResource('stone', stoneGain, true);

          this.tryAdvancePlotStage(st);
        }
        break;

      case 'haul_build':
        if (st && def && bp && (st.stage === 'foundation' || st.stage === 'framing')) {
          const carryCap = v.traits.includes('strong') ? 6 : 4;
          if (job.resource === 'wood') {
            const need = Math.max(0, bp.woodCost - st.woodDelivered);
            const avail = Math.floor(this.resources.wood);
            const delivered = Math.min(carryCap, need, avail);
            if (delivered > 0) {
              this.resources.wood -= delivered;
              st.woodDelivered += delivered;
            }
          } else if (job.resource === 'stone') {
            const need = Math.max(0, bp.stoneCost - st.stoneDelivered);
            const avail = Math.floor(this.resources.stone);
            const delivered = Math.min(carryCap, need, avail);
            if (delivered > 0) {
              this.resources.stone -= delivered;
              st.stoneDelivered += delivered;
            }
          }
          this.tryAdvancePlotStage(st);
        }
        break;

      case 'build_plot':
        if (st && def && bp && (st.stage === 'foundation' || st.stage === 'framing')) {
          const workGain = 18 * workMult;
          const cappedHalfway =
            st.stage === 'framing' &&
            (bp.framingSteps ?? 1) >= 2 &&
            st.permitsGranted < st.permitsNeeded;
          const cap = cappedHalfway
            ? st.stageWorkRequired * 0.5
            : st.stageWorkRequired;
          st.stageWorkDone = Math.min(cap, st.stageWorkDone + workGain);
          this.tryAdvancePlotStage(st);
        }
        break;

      case 'chop_wood':
        this.addResource('wood', Math.max(2, Math.round(3 * workMult)));
        break;

      case 'mine_stone':
        this.addResource('stone', Math.max(2, Math.round(2.5 * workMult)));
        break;

      case 'sow_crop':
        if (st && st.stage === 'built') {
          st.cropStage = 1;
          st.cropAge = 0;
          st.cropWet = this.climate.weather === '雨';
        }
        break;

      case 'water_crop':
        if (st && st.stage === 'built') {
          st.cropWet = true;
          v.water = Math.max(0, v.water - 1);
        }
        break;

      case 'fill_water':
        v.water = 3;
        break;

      case 'harvest_crop':
        if (st && bp) {
          const yieldQty = Math.max(2, Math.round(3 * workMult));
          const res: ResourceKey = job.resource ?? 'wheat';
          this.addResource(res, yieldQty);
          if (bp.cropKind) {
            st.cropStage = 0;
            st.cropAge = 0;
            st.cropWet = false;
          }
        }
        break;

      case 'mill_flour':
        if (this.resources.wheat >= 2) {
          this.resources.wheat -= 2;
          this.addResource('flour', Math.max(2, Math.round(2.5 * workMult)));
        }
        break;

      case 'tend_sheep':
        this.addResource('wool', Math.max(1, Math.round(2 * workMult)));
        break;

      case 'fish_river':
        this.addResource('fish', Math.max(2, Math.round(2.5 * workMult)));
        break;

      case 'haul_goods':
        this.addResource('wood', 1);
        this.addResource('wheat', 1);
        break;

      case 'trade_ship':
        // Exchange surplus wool/fish/flour for wood & stone or flowers
        if (this.resources.wool >= 2) {
          this.resources.wool -= 2;
          this.addResource('stone', 2, true);
          this.addResource('wood', 2, true);
        } else if (this.resources.fish >= 3) {
          this.resources.fish -= 3;
          this.addResource('wood', 3, true);
          this.addResource('flowers', 1);
        } else {
          this.addResource('fish', 2);
          this.addResource('fruit', 1);
        }
        break;

      case 'douse_fire':
        if (st && (st.fireLevel ?? 0) > 0) {
          st.fireLevel = Math.max(0, (st.fireLevel ?? 0) - Math.round(28 * workMult));
          if (st.fireLevel <= 0) {
            st.fireLevel = 0;
            st.damaged = true;
          }
        }
        break;

      case 'repair_plot':
        if (st && st.damaged) {
          st.damaged = false;
          if (def) {
            this.logEvent(`${v.name}修缮好了${def.name}`, 'incident', def.doorTx, def.doorTy);
          }
        }
        break;

      case 'defend_raid':
        if (this.incident?.active) {
          for (const raider of this.incident.raiders) {
            raider.retreating = true;
          }
        }
        break;

      case 'rest':
        v.energy = Math.min(100, v.energy + 20);
        break;

      case 'socialize':
        v.mood = Math.min(100, v.mood + 14);
        break;
    }

    if (job.kind !== 'rest' && job.kind !== 'socialize') {
      v.finished += 1;
      growSkillOnCompletion(v, nearby, job);
    }

    v.job = null;
    v.jobElapsed = 0;
    v.cargo = null;
  }

  // ==========================================================================
  // Dynamic Immigration
  // ==========================================================================

  private tryImmigrate(): void {
    const cap = Math.min(this.getBedCapacity(), this.settings.popSoftCap);
    if (this.villagers.length >= cap) return;

    const foodOk =
      this.villagers.length < 3 ||
      this.getTotalFood() >= this.villagers.length * 1.5;
    if (!foodOk) return;

    const role = this.pickNeededRole();
    const { plotId: homePlotId, biome: homeBiome } = this.assignHomeForNewVillager();
    const arrival = this.map.findNearestWalkable(
      this.map.arrivalTile.tx,
      this.map.arrivalTile.ty,
      8,
    );

    const existingNames = this.villagers.map((v) => v.name);
    const name = generateVillagerName(this.rng, existingNames);
    const hair = this.rng.pick(HAIR_STYLES);
    const traits = pickTraits(this.rng);

    const villager: VillagerState = {
      id: `v_${this.nextVillagerSeq++}`,
      name,
      role,
      hair,
      traits,
      energy: 92,
      mood: 82,
      skills: { [role]: this.rng.int(12, 24) },
      homePlotId,
      homeBiome,
      tx: arrival.tx,
      ty: arrival.ty,
      px: arrival.tx * TILE + TILE / 2,
      py: arrival.ty * TILE + TILE / 2,
      path: [],
      job: null,
      jobElapsed: 0,
      cargo: null,
      water: 0,
      left: false,
      finished: 0,
      buddyName: null,
      arrivedDay: this.day,
      stalledTicks: 0,
    };

    this.villagers.push(villager);
    this.logEvent(
      `新村民「${villager.name}」（${ROLE_META[villager.role].name}）来到${BIOME_META[homeBiome].name}安家落户！`,
      'villager',
      arrival.tx,
      arrival.ty,
    );
  }

  private pickNeededRole(): RoleId {
    const demand: Record<RoleId, number> = {
      forester: 1,
      farmer: 2,
      carrier: 1,
      herder: 0,
      fisher: 0,
      builder: 1,
      miner: 0,
      trader: 0,
    };

    for (const st of Object.values(this.plots)) {
      if (st.stage === 'built' && st.blueprintId) {
        const slots = getBlueprint(st.blueprintId).jobSlots;
        for (const r of ROLE_IDS) {
          demand[r] += slots[r] ?? 0;
        }
      }
    }

    const current: Record<RoleId, number> = {
      forester: 0,
      farmer: 0,
      carrier: 0,
      herder: 0,
      fisher: 0,
      builder: 0,
      miner: 0,
      trader: 0,
    };
    for (const v of this.villagers) {
      current[v.role] += 1;
    }

    let bestRoles: RoleId[] = [];
    let bestDeficit = -Infinity;
    for (const r of ROLE_IDS) {
      const deficit = demand[r] - current[r];
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        bestRoles = [r];
      } else if (deficit === bestDeficit) {
        bestRoles.push(r);
      }
    }

    return bestRoles.length > 0 ? this.rng.pick(bestRoles) : this.rng.pick(ROLE_IDS);
  }

  private assignHomeForNewVillager(): { plotId: string | null; biome: BiomeId } {
    const residentsByPlot = new Map<string, number>();
    for (const v of this.villagers) {
      if (v.homePlotId) {
        residentsByPlot.set(v.homePlotId, (residentsByPlot.get(v.homePlotId) ?? 0) + 1);
      }
    }

    const openHomes: { plotId: string; biome: BiomeId; spare: number }[] = [];
    for (const def of this.map.plots) {
      const st = this.plots[def.id];
      if (!st || st.stage !== 'built' || !st.blueprintId) continue;
      const beds = getBlueprint(st.blueprintId).beds;
      if (beds <= 0) continue;
      const used = residentsByPlot.get(def.id) ?? 0;
      if (used < beds) {
        openHomes.push({ plotId: def.id, biome: def.biome, spare: beds - used });
      }
    }

    if (openHomes.length > 0) {
      const picked = this.rng.pick(openHomes);
      return { plotId: picked.plotId, biome: picked.biome };
    }
    return { plotId: null, biome: 'valley' };
  }

  // ==========================================================================
  // Persistence
  // ==========================================================================

  toSave(): WorldSave {
    const unlockedBridges: string[] = [];
    for (const def of this.map.plots) {
      const st = this.plots[def.id];
      if (st?.stage === 'built' && st.blueprintId) {
        const bp = getBlueprint(st.blueprintId);
        if (bp.category === 'bridge') {
          unlockedBridges.push(def.id);
        }
      }
    }

    return {
      version: 4,
      seed: this.seed,
      clock: this.clock,
      day: this.day,
      resources: { ...this.resources },
      plots: Object.fromEntries(
        Object.entries(this.plots).map(([id, st]) => [id, { ...st }]),
      ),
      villagers: this.villagers.map((v) => ({
        ...v,
        traits: [...v.traits],
        skills: { ...v.skills },
        path: [...v.path],
      })),
      activePlan: this.activePlan
        ? {
            ...this.activePlan,
            alternatives: this.activePlan.alternatives.map((a) => ({ ...a })),
          }
        : null,
      journal: {
        ...this.journal,
        current: {
          ...this.journal.current,
          extras: this.journal.current.extras.map((e) => ({ ...e })),
        },
        history: this.journal.history.map((h) => ({
          ...h,
          extras: h.extras.map((e) => ({ ...e })),
        })),
      },
      incident: this.incident
        ? {
            ...this.incident,
            firePlotIds: [...this.incident.firePlotIds],
            raiders: this.incident.raiders.map((r) => ({ ...r })),
          }
        : null,
      events: this.events.slice(-60).map((e) => ({ ...e })),
      settings: { ...this.settings },
      unlockedBridges,
    };
  }
}

export type { BlueprintId };
