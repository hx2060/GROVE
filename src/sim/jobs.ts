import { TRAITS, getBlueprint } from '../blueprints';
import {
  TILE,
  type Job,
  type VillagerState,
} from '../types';
import { isNight } from './seasons';
import type { VillageSim } from './village';

function jobJitter(seed: number, bucket: number, villagerId: string, jobId: string): number {
  let h = (Math.imul(seed | 0, 2246822519) ^ Math.imul(bucket | 0, 3266489917)) | 0;
  for (let i = 0; i < villagerId.length; i += 1) {
    h = Math.imul(h ^ villagerId.charCodeAt(i), 16777619);
  }
  for (let i = 0; i < jobId.length; i += 1) {
    h = Math.imul(h ^ jobId.charCodeAt(i), 16777619);
  }
  h ^= h >>> 15;
  return (((h >>> 0) / 4294967296) - 0.5) * 8; // [-4, +4]
}

/**
 * Builds the public Job Board for the current tick:
 * 1) Emergency incident response
 * 2) Multi-stage construction (clearing / hauling / building)
 * 3) Built plot production & maintenance
 * 4) Natural gather spots, rest & socializing
 */
export function buildJobBoard(sim: VillageSim): Job[] {
  const jobs: Job[] = [];
  const camp = sim.map.campTile;
  const hasBridge = sim.map.hasBridgeToWest();

  // ---- 1. Emergency Jobs ----
  if (sim.incident?.active) {
    for (const plotId of sim.incident.firePlotIds) {
      const def = sim.map.getPlotDef(plotId);
      const st = sim.plots[plotId];
      if (!def || !st) continue;

      if ((st.fireLevel ?? 0) > 0) {
        jobs.push({
          id: `douse:${plotId}`,
          kind: 'douse_fire',
          title: `扑救${def.name}火情`,
          plotId,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 5,
          basePriority: 145,
          roleAffinity: ['farmer', 'builder', 'forester', 'carrier'],
          maxWorkers: 3,
        });
      } else if (st.damaged) {
        jobs.push({
          id: `repair:${plotId}`,
          kind: 'repair_plot',
          title: `修缮${def.name}`,
          plotId,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 7,
          basePriority: 124,
          roleAffinity: ['builder', 'forester', 'miner'],
          maxWorkers: 2,
        });
      }
    }

    const activeRaider = sim.incident.raiders.find((r) => !r.retreating);
    if (activeRaider) {
      const spot = sim.map.findNearestWalkable(
        Math.floor(activeRaider.x / TILE),
        Math.floor(activeRaider.y / TILE),
        8,
      );
      jobs.push({
        id: 'defend:raid',
        kind: 'defend_raid',
        title: '驱赶林间捣乱者',
        targetTx: spot.tx,
        targetTy: spot.ty,
        duration: 5,
        basePriority: 138,
        roleAffinity: ['builder', 'miner', 'forester'],
        maxWorkers: 3,
      });
    }
  }

  // ---- 2. Construction & Production Jobs across Plots ----
  let urgentNeedWood = false;
  let urgentNeedStone = false;
  let urgentTargetTx = camp.tx;
  let urgentTargetTy = camp.ty;

  for (const def of sim.map.plots) {
    const st = sim.plots[def.id];
    if (!st || !st.blueprintId || st.stage === 'wild' || st.stage === 'planned') {
      continue;
    }
    if (def.needsBridge && !hasBridge) continue;

    const bp = getBlueprint(st.blueprintId);

    // Multi-stage construction jobs
    if (st.stage === 'clearing') {
      jobs.push({
        id: `clear:${def.id}`,
        kind: 'clear_plot',
        title: `清理${bp.name}林地`,
        plotId: def.id,
        targetTx: def.doorTx,
        targetTy: def.doorTy,
        duration: 5,
        basePriority: 98,
        roleAffinity: ['forester', 'builder', 'miner'],
        resource: 'wood',
        maxWorkers: 3,
      });
      continue;
    }

    if (st.stage === 'foundation' || st.stage === 'framing') {
      const needWood = Math.max(0, bp.woodCost - st.woodDelivered);
      const needStone = Math.max(0, bp.stoneCost - st.stoneDelivered);

      if (needWood > 0) {
        if (sim.resources.wood >= 1) {
          jobs.push({
            id: `haul_wood:${def.id}`,
            kind: 'haul_build',
            title: `搬运木材至${bp.name}`,
            plotId: def.id,
            targetTx: def.doorTx,
            targetTy: def.doorTy,
            duration: 4,
            basePriority: 96,
            roleAffinity: ['carrier', 'builder', 'forester'],
            resource: 'wood',
            maxWorkers: 3,
          });
        } else {
          urgentNeedWood = true;
          urgentTargetTx = def.doorTx;
          urgentTargetTy = def.doorTy;
        }
      }

      if (needStone > 0) {
        if (sim.resources.stone >= 1) {
          jobs.push({
            id: `haul_stone:${def.id}`,
            kind: 'haul_build',
            title: `搬运青石至${bp.name}`,
            plotId: def.id,
            targetTx: def.doorTx,
            targetTy: def.doorTy,
            duration: 4,
            basePriority: 96,
            roleAffinity: ['carrier', 'miner', 'builder'],
            resource: 'stone',
            maxWorkers: 3,
          });
        } else {
          urgentNeedStone = true;
          urgentTargetTx = def.doorTx;
          urgentTargetTy = def.doorTy;
        }
      }

      if (needWood <= 0 && needStone <= 0) {
        // Check framingSteps permit gate so villagers don't hammer endlessly if awaiting final permit
        const cappedHalfway =
          st.stage === 'framing' &&
          (bp.framingSteps ?? 1) >= 2 &&
          st.permitsGranted < st.permitsNeeded &&
          st.stageWorkDone >= st.stageWorkRequired * 0.5;

        if (!cappedHalfway && st.stageWorkDone < st.stageWorkRequired) {
          jobs.push({
            id: `build:${def.id}:${st.stage}`,
            kind: 'build_plot',
            title: st.stage === 'foundation' ? `夯筑${bp.name}地基` : `立架营造${bp.name}`,
            plotId: def.id,
            targetTx: def.doorTx,
            targetTy: def.doorTy,
            duration: 6,
            basePriority: 98,
            roleAffinity: ['builder', 'forester', 'miner'],
            maxWorkers: 3,
          });
        }
      }
      continue;
    }
  }

  // ---- 3. Everyday Production & Life Jobs on Built Plots ----
  const lowFood = sim.getTotalFood() < Math.max(12, sim.villagers.length * 4);
  const foodBoost = lowFood ? 36 : 0;
  const abundantWood = sim.resources.wood > Math.max(80, sim.getStorageCap() * 0.25);
  const abundantStone = sim.resources.stone > Math.max(60, sim.getStorageCap() * 0.2);

  for (const def of sim.map.plots) {
    const st = sim.plots[def.id];
    if (!st || !st.blueprintId || st.stage !== 'built') continue;
    if (def.needsBridge && !hasBridge) continue;
    if ((st.fireLevel ?? 0) > 0) continue;

    const bp = getBlueprint(st.blueprintId);

    // Housing rest spot
    if (bp.beds > 0) {
      jobs.push({
        id: `rest:${def.id}`,
        kind: 'rest',
        title: `在${bp.name}歇息`,
        plotId: def.id,
        targetTx: def.doorTx,
        targetTy: def.doorTy,
        duration: 8,
        basePriority: 22,
        roleAffinity: [],
        maxWorkers: Math.max(2, bp.beds),
      });
    }

    // Crop plots (wheat, cabbage, pumpkin, flower garden)
    if (bp.cropKind) {
      const stage = st.cropStage ?? 0;
      const cropFoodBoost = bp.cropKind === 'sunflower' ? 0 : foodBoost;
      if (stage <= 0) {
        jobs.push({
          id: `sow:${def.id}`,
          kind: 'sow_crop',
          title: `在${bp.name}播种`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 5,
          basePriority: 64 + cropFoodBoost,
          roleAffinity: ['farmer'],
          maxWorkers: 2,
        });
      } else if (stage >= 5) {
        jobs.push({
          id: `harvest:${def.id}`,
          kind: 'harvest_crop',
          title: `采收${bp.name}`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 5,
          basePriority: 74 + cropFoodBoost,
          roleAffinity: ['farmer', 'carrier'],
          resource:
            bp.cropKind === 'wheat'
              ? 'wheat'
              : bp.cropKind === 'sunflower'
                ? 'flowers'
                : 'veg',
          maxWorkers: 2,
        });
      } else if (!st.cropWet) {
        jobs.push({
          id: `water:${def.id}`,
          kind: 'water_crop',
          title: `浇灌${bp.name}`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 4,
          basePriority: 66 + cropFoodBoost,
          roleAffinity: ['farmer'],
          maxWorkers: 2,
        });
      }
      if (bp.id === 'flower_garden') {
        jobs.push({
          id: `social:${def.id}`,
          kind: 'socialize',
          title: `在${bp.name}赏花闲谈`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 6,
          basePriority: 30,
          roleAffinity: [],
          maxWorkers: 3,
        });
      }
      continue;
    }

    switch (bp.id) {
      case 'orchard':
        jobs.push({
          id: `harvest:${def.id}`,
          kind: 'harvest_crop',
          title: `采摘${bp.name}鲜果`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 6,
          basePriority: 65 + foodBoost,
          roleAffinity: ['farmer'],
          resource: 'fruit',
          maxWorkers: 2,
        });
        break;
      case 'stone_well':
        jobs.push({
          id: `fill_water:${def.id}`,
          kind: 'fill_water',
          title: `在${bp.name}打水`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 3,
          basePriority: 40,
          roleAffinity: ['farmer', 'carrier'],
          maxWorkers: 2,
        });
        break;
      case 'woodcutter_camp':
      case 'sawmill':
        jobs.push({
          id: `chop:${def.id}`,
          kind: 'chop_wood',
          title: bp.id === 'sawmill' ? '在锯木坊锯木料' : '在伐木营地采伐原木',
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 6,
          basePriority: abundantWood ? 36 : 62,
          roleAffinity: ['forester', 'builder'],
          resource: 'wood',
          maxWorkers: 2,
        });
        break;
      case 'stone_quarry':
        jobs.push({
          id: `mine:${def.id}`,
          kind: 'mine_stone',
          title: `在${bp.name}开采青石`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 7,
          basePriority: abundantStone ? 38 : 65,
          roleAffinity: ['miner', 'builder'],
          resource: 'stone',
          maxWorkers: 3,
        });
        break;
      case 'windmill':
        if (sim.resources.wheat >= 2) {
          jobs.push({
            id: `mill:${def.id}`,
            kind: 'mill_flour',
            title: '在风车磨坊碾磨面粉',
            plotId: def.id,
            targetTx: def.doorTx,
            targetTy: def.doorTy,
            duration: 6,
            basePriority: 68 + Math.round(foodBoost * 0.5),
            roleAffinity: ['farmer', 'carrier'],
            resource: 'flour',
            maxWorkers: 2,
          });
        }
        break;
      case 'sheep_ranch':
        jobs.push({
          id: `sheep:${def.id}`,
          kind: 'tend_sheep',
          title: `在${bp.name}照料羊群`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 6,
          basePriority: 60,
          roleAffinity: ['herder'],
          resource: 'wool',
          maxWorkers: 2,
        });
        break;
      case 'fishing_pier':
        jobs.push({
          id: `fish:${def.id}`,
          kind: 'fish_river',
          title: `在${bp.name}临水垂钓`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 7,
          basePriority: 62 + foodBoost,
          roleAffinity: ['fisher'],
          resource: 'fish',
          maxWorkers: 2,
        });
        break;
      case 'east_granary':
      case 'west_warehouse':
        jobs.push({
          id: `haul_goods:${def.id}`,
          kind: 'haul_goods',
          title: `在${bp.name}整备物资`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 5,
          basePriority: 52,
          roleAffinity: ['carrier'],
          maxWorkers: 2,
        });
        break;
      case 'fish_market':
      case 'trade_dock':
        jobs.push({
          id: `trade:${def.id}`,
          kind: 'trade_ship',
          title: bp.id === 'trade_dock' ? '在通商码头迎船交易' : '在溪港鱼市整理鲜货',
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 7,
          basePriority: 62,
          roleAffinity: ['trader', 'carrier'],
          maxWorkers: 2,
        });
        break;
      case 'tavern':
      case 'tea_pavilion':
      case 'town_plaza':
      case 'bell_tower':
        jobs.push({
          id: `social:${def.id}`,
          kind: 'socialize',
          title: `在${bp.name}小聚闲聊`,
          plotId: def.id,
          targetTx: def.doorTx,
          targetTy: def.doorTy,
          duration: 6,
          basePriority: 34,
          roleAffinity: ['trader'],
          maxWorkers: 4,
        });
        break;
      default:
        break;
    }
  }

  // ---- 4. Natural Gather Sites (cached in VillageSim for speed) ----
  const woodSpots = urgentNeedWood
    ? sim.map.getGatherSpots('wood', urgentTargetTx, urgentTargetTy, 3)
    : sim.getCachedGatherSpots('wood');
  for (let i = 0; i < woodSpots.length; i += 1) {
    const spot = woodSpots[i];
    jobs.push({
      id: `nat_wood:${i}:${spot.tx},${spot.ty}`,
      kind: 'chop_wood',
      title: urgentNeedWood ? '加急采伐建设木材' : '林缘采伐原木',
      targetTx: spot.tx,
      targetTy: spot.ty,
      duration: 6,
      basePriority: urgentNeedWood ? 97 : abundantWood ? 28 : 50,
      roleAffinity: ['forester', 'builder'],
      resource: 'wood',
      maxWorkers: 2,
    });
  }

  const stoneSpots = urgentNeedStone
    ? sim.map.getGatherSpots('stone', urgentTargetTx, urgentTargetTy, 2)
    : sim.getCachedGatherSpots('stone');
  for (let i = 0; i < stoneSpots.length; i += 1) {
    const spot = stoneSpots[i];
    jobs.push({
      id: `nat_stone:${i}:${spot.tx},${spot.ty}`,
      kind: 'mine_stone',
      title: urgentNeedStone ? '加急开采建设青石' : '拾采山坡青石',
      targetTx: spot.tx,
      targetTy: spot.ty,
      duration: 7,
      basePriority: urgentNeedStone ? 97 : abundantStone ? 28 : 44,
      roleAffinity: ['miner', 'builder'],
      resource: 'stone',
      maxWorkers: 2,
    });
  }

  const fishSpots = sim.getCachedGatherSpots('fish');
  for (let i = 0; i < fishSpots.length; i += 1) {
    const spot = fishSpots[i];
    jobs.push({
      id: `nat_fish:${i}:${spot.tx},${spot.ty}`,
      kind: 'fish_river',
      title: '溪畔垂钓鲜鱼',
      targetTx: spot.tx,
      targetTy: spot.ty,
      duration: 7,
      basePriority: 42 + foodBoost,
      roleAffinity: ['fisher'],
      resource: 'fish',
      maxWorkers: 2,
    });
  }

  // Campfire rest & socialize fallbacks
  jobs.push({
    id: 'rest:camp',
    kind: 'rest',
    title: '营火旁歇脚回神',
    targetTx: camp.tx,
    targetTy: camp.ty,
    duration: 8,
    basePriority: 20,
    roleAffinity: [],
    maxWorkers: 12,
  });

  jobs.push({
    id: 'social:camp',
    kind: 'socialize',
    title: '营地炉边叙旧闲谈',
    targetTx: camp.tx,
    targetTy: camp.ty,
    duration: 6,
    basePriority: 24,
    roleAffinity: [],
    maxWorkers: 8,
  });

  return jobs;
}

/**
 * Utility AI scorer combining job priority, role affinity, skill, traits,
 * local biome gravity, distance, energy/mood, and seeded jitter.
 */
export function scoreJob(v: VillagerState, job: Job, sim: VillageSim): number {
  let score = job.basePriority;
  const isEmergency =
    job.kind === 'douse_fire' ||
    job.kind === 'defend_raid' ||
    job.kind === 'repair_plot';
  const isConstruction =
    job.kind === 'clear_plot' ||
    job.kind === 'haul_build' ||
    job.kind === 'build_plot';

  // Role affinity
  if (job.roleAffinity.length > 0) {
    if (job.roleAffinity[0] === v.role) {
      score += 45;
    } else if (job.roleAffinity.includes(v.role)) {
      score += 24;
    } else {
      score += 12;
      for (const tId of v.traits) {
        score += (TRAITS[tId]?.assistBonus ?? 0) * 60;
      }
    }
  }

  // Skill bonus
  const skill = v.skills[v.role] ?? 10;
  score += skill * 0.2;

  // Trait preferred jobs & time/weather modifiers
  const morning = sim.climate.hour >= 5 && sim.climate.hour < 10;
  const night = isNight(sim.climate);
  const wet = sim.climate.weather === '雨' || sim.climate.weather === '雪';
  let isNightOwl = false;

  for (const traitId of v.traits) {
    const def = TRAITS[traitId];
    if (!def) continue;
    if (traitId === 'night_owl') isNightOwl = true;
    if (def.preferredJobs.includes(job.kind)) {
      score += 16;
    }
    if (morning) score += def.morningBonus * 22;
    if (night) score += def.nightBonus * 22;
    if (wet) score += def.rainBonus * 22;
  }

  // Local biome gravity (+18 if job is in villager's home biome)
  const jobBiome = job.plotId
    ? sim.map.getPlotDef(job.plotId)?.biome ?? sim.map.biomeAt(job.targetTx, job.targetTy)
    : sim.map.biomeAt(job.targetTx, job.targetTy);
  if (jobBiome === v.homeBiome) {
    score += 18;
  }

  // Distance penalty (softened for emergencies & village construction)
  const dist = Math.abs(v.tx - job.targetTx) + Math.abs(v.ty - job.targetTy);
  const distWeight = isEmergency ? 0.14 : isConstruction ? 0.24 : 0.44;
  score -= Math.min(48, dist * distWeight);

  // Energy & Mood adjustments
  if (job.kind === 'rest') {
    if (v.energy < 25) {
      score += 98;
    } else if (night && !isNightOwl && v.energy < 65) {
      score += 48;
    } else if (v.energy > 75) {
      score -= 42;
    }
    if (job.plotId && job.plotId === v.homePlotId) {
      score += 22;
    }
  } else if (job.kind === 'socialize') {
    if (v.mood < 45) {
      score += 62;
    } else if (sim.climate.hour >= 17 && sim.climate.hour < 21) {
      score += 22;
    } else if (v.mood > 82) {
      score -= 22;
    }
  } else if (!isEmergency && v.energy < 15) {
    score -= 36;
  }

  // Small seeded jitter so villagers distribute naturally
  const bucket = Math.floor(sim.clock / 4);
  score += jobJitter(sim.seed, bucket, v.id, job.id);

  return score;
}
