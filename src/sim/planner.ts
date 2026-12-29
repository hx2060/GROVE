import { BIOME_META, BLUEPRINT_LIST, getBlueprint } from '../blueprints';
import {
  RESOURCE_KEYS,
  type BiomeId,
  type BlueprintCategory,
  type BlueprintDef,
  type BlueprintId,
  type PlotDef,
  type Proposal,
} from '../types';
import type { VillageSim } from './village';

function deterministicJitter(
  seed: number,
  salt: number,
  plotId: string,
  bpId: string,
): number {
  let h = (Math.imul(seed | 0, 2654435761) ^ Math.imul(salt | 0, 2246822519)) | 0;
  for (let i = 0; i < plotId.length; i += 1) {
    h = Math.imul(h ^ plotId.charCodeAt(i), 16777619);
  }
  for (let i = 0; i < bpId.length; i += 1) {
    h = Math.imul(h ^ bpId.charCodeAt(i), 16777619);
  }
  h ^= h >>> 15;
  const unit = (h >>> 0) / 4294967296;
  return (unit - 0.5) * 10; // [-5, +5]
}

interface Candidate {
  plot: PlotDef;
  bp: BlueprintDef;
  score: number;
  reason: string;
}

export function proposeNextBuilds(sim: VillageSim): Proposal[] {
  const builtCount = sim.getBuiltCount();
  const hasBridge = sim.map.hasBridgeToWest();
  const pop = sim.villagers.length;
  const bedCapacity = sim.getBedCapacity();
  const storageCap = sim.getStorageCap();
  const totalFood = sim.getTotalFood();

  let totalResources = 0;
  for (const key of RESOURCE_KEYS) {
    totalResources += sim.resources[key];
  }

  // Count built and total (built + active) per blueprint & per biome
  const builtByBp = new Map<BlueprintId, number>();
  const usedByBp = new Map<BlueprintId, number>();
  const builtByBiome = new Map<BiomeId, number>();
  const builtPlots: PlotDef[] = [];
  let farmCount = 0;
  let eastWildCount = 0;

  for (const def of sim.map.plots) {
    const st = sim.plots[def.id];
    if (!st) continue;
    if (st.stage === 'wild') {
      if (!def.needsBridge) eastWildCount += 1;
      continue;
    }
    if (st.blueprintId) {
      usedByBp.set(st.blueprintId, (usedByBp.get(st.blueprintId) ?? 0) + 1);
      if (st.stage === 'built') {
        builtByBp.set(st.blueprintId, (builtByBp.get(st.blueprintId) ?? 0) + 1);
        builtByBiome.set(def.biome, (builtByBiome.get(def.biome) ?? 0) + 1);
        builtPlots.push(def);
        const bp = getBlueprint(st.blueprintId);
        if (bp.category === 'farm' || bp.id === 'fishing_pier' || bp.id === 'sheep_ranch') {
          farmCount += 1;
        }
      }
    }
  }

  // Villager trait tallies & average mood
  let craftsmanCount = 0;
  let greenThumbCount = 0;
  let socialCount = 0;
  let strongCount = 0;
  let moodSum = 0;
  for (const v of sim.villagers) {
    moodSum += v.mood;
    if (v.traits.includes('craftsman')) craftsmanCount += 1;
    if (v.traits.includes('green_thumb')) greenThumbCount += 1;
    if (v.traits.includes('social')) socialCount += 1;
    if (v.traits.includes('strong')) strongCount += 1;
  }
  const avgMood = pop > 0 ? moodSum / pop : 80;

  const bedPressure = pop < sim.settings.popSoftCap && pop >= bedCapacity - 1;
  const upcomingBedNeed = pop < sim.settings.popSoftCap && pop >= bedCapacity - 3;
  const foodPressure = totalFood < Math.max(8, pop * 4) || farmCount < Math.ceil(pop / 4);
  const storagePressure = totalResources > storageCap * 0.75;
  const woodPressure = sim.resources.wood < 18 || (builtByBp.get('woodcutter_camp') ?? 0) === 0;
  const stonePressure = sim.resources.stone < 14 || (builtByBp.get('stone_quarry') ?? 0) === 0;
  const needBridge = !hasBridge && (builtCount >= 3 || eastWildCount <= 10);

  // Filter eligible blueprints once
  const eligibleBps: BlueprintDef[] = [];
  for (const bp of BLUEPRINT_LIST) {
    if (builtCount < bp.minBuiltCount) continue;
    const used = usedByBp.get(bp.id) ?? 0;
    if (used >= bp.maxCount) continue;
    if (bp.requires && bp.requires.length > 0) {
      const ok = bp.requires.every((reqId) => {
        if (reqId === 'wood_bridge' && hasBridge) return true;
        return (builtByBp.get(reqId) ?? 0) > 0;
      });
      if (!ok) continue;
    }
    eligibleBps.push(bp);
  }

  // Evaluate wild plots x eligible blueprints
  const candidates: Candidate[] = [];
  const camp = sim.map.campTile;

  for (const plot of sim.map.plots) {
    const st = sim.plots[plot.id];
    if (!st || st.stage !== 'wild') continue;
    if (plot.needsBridge && !hasBridge) continue;

    // Proximity to camp or nearest built plot for natural organic expansion
    let nearestDist = Math.abs(plot.doorTx - camp.tx) + Math.abs(plot.doorTy - camp.ty);
    for (const bpPlot of builtPlots) {
      const d =
        Math.abs(plot.doorTx - bpPlot.doorTx) + Math.abs(plot.doorTy - bpPlot.doorTy);
      if (d < nearestDist) nearestDist = d;
    }
    const proximityBonus = Math.max(0, 12 - nearestDist * 0.16);
    const biomeBuilt = builtByBiome.get(plot.biome) ?? 0;

    for (const bp of eligibleBps) {
      if (!bp.allowedBiomes.includes(plot.biome)) continue;
      if (bp.siteTag !== plot.siteTag) continue;

      let score = 20 + proximityBonus;
      let reason = `因地制宜在${BIOME_META[plot.biome].name}新建${bp.name}，完善村落布局`;
      let reasonPriority = 0;

      const setReason = (prio: number, text: string) => {
        if (prio > reasonPriority) {
          reasonPriority = prio;
          reason = text;
        }
      };

      // Footprint fit preference
      if (plot.w >= bp.footprint.w && plot.h >= bp.footprint.h) {
        score += 4;
      } else {
        score -= 8;
      }

      if (plot.preferredBlueprints?.includes(bp.id)) {
        score += 14;
      }

      // First-day starter bootstrap
      if (builtCount === 0) {
        if (bp.id === 'timber_cabin') {
          score += 56;
          setReason(90, '初建溪谷急需第一座原木小屋，迎接新村民安家落户');
        } else if (bp.id === 'wheat_field') {
          score += 46;
          setReason(85, '开垦首片金穗麦田，为村庄打下稳定口粮根基');
        } else if (bp.id === 'woodcutter_camp') {
          score += 42;
          setReason(80, '设立伐木营地保障木材储备，加速后续营建');
        } else if (bp.id === 'stone_well') {
          score += 36;
          setReason(75, '掘起古石水井，便利溪谷灌溉与日常取水');
        }
      }

      // 1. Housing / Bed pressure
      if (bp.category === 'housing' && bp.beds > 0) {
        if (bedPressure) {
          score += 52 + bp.beds * 2;
          setReason(95, '人口接近床位上限，村庄急需新民居接纳伙伴');
        } else if (upcomingBedNeed) {
          score += 24 + bp.beds;
          setReason(65, '为即将迁入的新村民预留温暖住处');
        } else if (bedCapacity >= sim.settings.popSoftCap) {
          score -= 18;
        }
      }

      // 2. Food & Crop pressure
      if (bp.category === 'farm' || bp.id === 'fishing_pier' || bp.id === 'sheep_ranch' || bp.id === 'windmill') {
        if (bp.id === 'stone_well' && (builtByBp.get('stone_well') ?? 0) === 0 && builtCount >= 1) {
          score += 34;
          setReason(78, '修建古石水井可就近灌溉农田并兼顾消防');
        } else if (foodPressure && bp.id !== 'flower_garden') {
          score += 40;
          setReason(82, '村内口粮与农产趋紧，建议开辟新田牧渔稳产');
        }
        if (bp.id === 'windmill' && (builtByBp.get('windmill') ?? 0) === 0 && builtCount >= 6) {
          score += 32;
          setReason(74, '兴建白帆风车磨坊，将麦穗磨成面粉提升粮仓价值');
        }
      }

      // 3. Wood / Stone supply & tech unlocks
      if (bp.id === 'woodcutter_camp') {
        if ((builtByBp.get('woodcutter_camp') ?? 0) === 0 && builtCount >= 1) {
          score += 42;
          setReason(84, '木材消耗见长，建立伐木营地稳定建材供应');
        } else if (woodPressure) {
          score += 22;
          setReason(68, '补充林木采伐能力，保障村庄持续扩建');
        }
      }
      if (bp.id === 'sawmill' && (builtByBp.get('sawmill') ?? 0) === 0 && builtCount >= 5) {
        score += 34;
        setReason(76, '建起水力锯木坊精加工梁木，助力中后期大宅与码头');
      }
      if (bp.id === 'stone_quarry') {
        if ((builtByBp.get('stone_quarry') ?? 0) === 0 && builtCount >= 2) {
          score += 48;
          setReason(88, '开辟高地采石场，解锁青石拱桥、石屋与村落中心地标');
        } else if (stonePressure) {
          score += 26;
          setReason(70, '青石储备偏低，建议增开石场保障石构工程');
        }
      }

      // 4. Storage & Trade logistics
      if (bp.id === 'east_granary' || bp.id === 'west_warehouse') {
        if (storagePressure) {
          score += 48;
          setReason(86, '仓储趋紧，建议新建大仓缓冲农产与建材');
        } else if ((builtByBp.get(bp.id) ?? 0) === 0 && builtCount >= 3) {
          score += 30;
          setReason(72, '扩建区域仓储中转站，缩短搬运工往返距离');
        }
      }
      if ((bp.id === 'fish_market' || bp.id === 'trade_dock') && (builtByBp.get(bp.id) ?? 0) === 0) {
        score += 34;
        setReason(77, '依托南湾溪港开设鱼市码头，迎来往来商船');
      }

      // 5. Bridge & multi-biome expansion
      if (bp.category === 'bridge') {
        if (needBridge) {
          score += 54 + Math.min(30, (builtCount - 2) * 8);
          setReason(96, '东岸渐满，架桥可开拓西岸牧原与南港新区');
        } else if (hasBridge && (usedByBp.get('wood_bridge') ?? 0) + (usedByBp.get('stone_bridge') ?? 0) < 2 && builtCount >= 10) {
          score += 24;
          setReason(66, '再架一座跨河通道，让南北片区往来更加顺畅');
        } else if (!needBridge) {
          score -= 10;
        }
      }

      // Encourage spreading into underdeveloped biomes once valley is established
      if (builtCount >= 4 && biomeBuilt === 0 && plot.biome !== 'valley') {
        score += 22;
        setReason(64, `顺势开拓${BIOME_META[plot.biome].name}，丰富六大片区风貌`);
      } else if (builtCount >= 8 && biomeBuilt <= 1) {
        score += 12;
      }

      // 6. Civic, morale & late-game landmarks
      if (
        bp.id === 'flower_garden' ||
        bp.id === 'tea_pavilion' ||
        bp.id === 'tavern' ||
        bp.id === 'orchard'
      ) {
        if (avgMood < 65) {
          score += 28;
          setReason(75, '添置休憩花景与茶酒去处，鼓舞全村劳作士气');
        } else if (builtCount >= 7 && (builtByBp.get(bp.id) ?? 0) === 0) {
          score += 22;
          setReason(62, `新建${bp.name}点缀乡间，提升邻里幸福感`);
        }
      }
      if (bp.id === 'watchtower' && (builtByBp.get('watchtower') ?? 0) === 0) {
        score += sim.journal.totalMisses > 0 ? 36 : 22;
        setReason(73, '筑起石垒瞭望塔，守望溪谷四方安宁');
      }
      if (bp.id === 'town_plaza') {
        score += 52;
        setReason(92, '村落蔚然成势，宜建溪桥中心广场凝聚全村荣耀');
      }
      if (bp.id === 'bell_tower') {
        score += 64;
        setReason(98, '落成栖木大钟楼，为六大片区立起周年标志地标');
      }

      // 7. Subtle villager trait weights
      if (bp.category === 'industry' || bp.category === 'landmark' || bp.category === 'bridge') {
        score += Math.min(12, craftsmanCount * 3);
      }
      if (bp.category === 'farm') {
        score += Math.min(12, greenThumbCount * 3);
      }
      if (bp.category === 'civic' || bp.category === 'logistics') {
        score += Math.min(12, socialCount * 3);
      }
      if (bp.id === 'stone_quarry' || bp.id === 'woodcutter_camp' || bp.category === 'bridge') {
        score += Math.min(10, strongCount * 2);
      }

      // Diminishing returns for building many duplicates of the same blueprint
      const existingCount = usedByBp.get(bp.id) ?? 0;
      score -= existingCount * 6;

      // Deterministic seed jitter so different seeds grow genuinely distinct towns
      score += deterministicJitter(sim.seed, builtCount + pop * 7, plot.id, bp.id);

      candidates.push({
        plot,
        bp,
        score: Math.round(score * 10) / 10,
        reason,
      });
    }
  }

  if (candidates.length === 0) return [];

  candidates.sort((a, b) => b.score - a.score);

  // Pick top 3 preferring distinct blueprint types & categories
  const chosen: Candidate[] = [];
  const usedBpIds = new Set<BlueprintId>();
  const usedCategories = new Set<BlueprintCategory>();
  const usedPlotIds = new Set<string>();

  // Pass 1: distinct blueprint AND distinct category AND distinct plot
  for (const cand of candidates) {
    if (chosen.length >= 3) break;
    if (
      !usedBpIds.has(cand.bp.id) &&
      !usedCategories.has(cand.bp.category) &&
      !usedPlotIds.has(cand.plot.id)
    ) {
      chosen.push(cand);
      usedBpIds.add(cand.bp.id);
      usedCategories.add(cand.bp.category);
      usedPlotIds.add(cand.plot.id);
    }
  }

  // Pass 2: distinct blueprint
  for (const cand of candidates) {
    if (chosen.length >= 3) break;
    if (!usedBpIds.has(cand.bp.id)) {
      chosen.push(cand);
      usedBpIds.add(cand.bp.id);
      usedPlotIds.add(cand.plot.id);
    }
  }

  // Pass 3: distinct plot
  for (const cand of candidates) {
    if (chosen.length >= 3) break;
    if (!usedPlotIds.has(cand.plot.id)) {
      chosen.push(cand);
      usedPlotIds.add(cand.plot.id);
    }
  }

  // Pass 4: any remaining top candidate
  for (const cand of candidates) {
    if (chosen.length >= 3) break;
    if (!chosen.includes(cand)) {
      chosen.push(cand);
    }
  }

  return chosen.map((c) => ({
    plotId: c.plot.id,
    blueprintId: c.bp.id,
    score: c.score,
    reason: c.reason,
    biome: c.plot.biome,
  }));
}

export class VillagePlanner {
  propose(sim: VillageSim): Proposal[] {
    return proposeNextBuilds(sim);
  }
}
