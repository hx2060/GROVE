import { TRAITS } from '../blueprints';
import type { SeededRng } from '../rng';
import {
  TRAIT_IDS,
  type ClimateState,
  type Job,
  type TraitId,
  type VillagerState,
} from '../types';
import { isNight } from './seasons';

export const VILLAGER_NAMES: readonly string[] = [
  '松果', '小满', '阿禾', '石头', '阿川', '阿岚', '青梧', '溪亭',
  '白露', '山雀', '麦穗', '云杉', '惊蛰', '南枝', '谷雨', '竹音',
  '霜降', '河灯', '木棉', '槐安', '林溪', '秋实', '冬青', '春生',
  '夏蝉', '小暑', '清风', '明月', '阿柳', '阿桑', '榆钱', '栗子',
  '杏仁', '桃夭', '桂香', '荷露', '苇塘', '石桥', '松涛', '竹青',
  '知秋', '望舒', '青苔', '云朵', '禾苗', '水生', '山茶', '梅子',
  '橘生', '柚香', '栀子', '棠梨', '松烟', '墨竹', '采薇', '听雨',
  '踏雪', '寻梅', '栖云', '牧星', '溪云', '枕石', '渔舟', '晚晴',
  '初雪', '寒酥', '微澜', '浅草', '长风', '远山', '归雁', '青禾',
] as const;

const CONTRADICTORY_PAIRS: readonly [TraitId, TraitId][] = [
  ['early_bird', 'night_owl'],
  ['impatient', 'steady'],
];

const EXTRA_SUFFIXES = ['二', '三', '南', '北', '东', '西', '晴', '安'] as const;

export function generateVillagerName(
  rng: SeededRng,
  existingNames: Iterable<string>,
): string {
  const taken = new Set(existingNames);
  const available = VILLAGER_NAMES.filter((name) => !taken.has(name));
  if (available.length > 0) {
    return rng.pick(available);
  }

  for (let attempt = 0; attempt < 120; attempt += 1) {
    const base = rng.pick(VILLAGER_NAMES);
    const suffix = rng.pick(EXTRA_SUFFIXES);
    const candidate = `${base}·${suffix}`;
    if (!taken.has(candidate)) {
      return candidate;
    }
  }

  let idx = taken.size + 1;
  while (taken.has(`山民${idx}`)) {
    idx += 1;
  }
  return `山民${idx}`;
}

function conflictsWith(candidate: TraitId, selected: readonly TraitId[]): boolean {
  for (const existing of selected) {
    if (existing === candidate) return true;
    for (const [a, b] of CONTRADICTORY_PAIRS) {
      if ((existing === a && candidate === b) || (existing === b && candidate === a)) {
        return true;
      }
    }
  }
  return false;
}

export function pickTraits(rng: SeededRng, count?: 2 | 3): TraitId[] {
  const targetCount = count ?? (rng.next() < 0.62 ? 2 : 3);
  const picked: TraitId[] = [];
  const pool = [...TRAIT_IDS];

  while (picked.length < targetCount && pool.length > 0) {
    const eligible = pool.filter((id) => !conflictsWith(id, picked));
    if (eligible.length === 0) break;
    const chosen = rng.pick(eligible);
    picked.push(chosen);
    const removeIdx = pool.indexOf(chosen);
    if (removeIdx >= 0) pool.splice(removeIdx, 1);
  }

  return picked;
}

export function getTraitWorkMultiplier(
  v: VillagerState,
  job: Job,
  climate: ClimateState,
): number {
  let mult = 1.0;
  const morning = climate.hour >= 5 && climate.hour < 10;
  const night = isNight(climate);
  const wet = climate.weather === '雨' || climate.weather === '雪';
  const assisting = job.roleAffinity.length > 0 && !job.roleAffinity.includes(v.role);

  for (const traitId of v.traits) {
    const def = TRAITS[traitId];
    if (!def) continue;
    mult *= def.workMod;
    if (def.preferredJobs.includes(job.kind)) {
      mult *= 1.12;
    }
    if (morning) mult += def.morningBonus;
    if (night) mult += def.nightBonus;
    if (wet) mult += def.rainBonus;
    if (assisting) mult += def.assistBonus;
  }

  const skill = v.skills[v.role] ?? 10;
  mult *= 1 + skill / 250;

  if (v.energy < 20) {
    mult *= 0.72;
  } else if (v.energy > 75) {
    mult *= 1.05;
  }

  if (v.mood >= 75) {
    mult *= 1.1;
  } else if (v.mood < 30) {
    mult *= 0.82;
  }

  return Math.max(0.45, Math.min(2.6, mult));
}

/**
 * Returns movement speed in tiles per second.
 */
export function getTraitMoveSpeed(
  v: VillagerState,
  climate: ClimateState,
): number {
  let speed = 3.2;
  const wet = climate.weather === '雨' || climate.weather === '雪';
  let rainLover = false;

  for (const traitId of v.traits) {
    const def = TRAITS[traitId];
    if (!def) continue;
    speed *= def.speedMod;
    if (traitId === 'rain_lover') rainLover = true;
  }

  if (wet && !rainLover) {
    speed *= 0.9;
  } else if (wet && rainLover) {
    speed *= 1.06;
  }

  if (v.energy < 20) {
    speed *= 0.78;
  }

  return Math.max(1.8, Math.min(5.5, speed));
}

function clamp100(value: number): number {
  return Math.max(0, Math.min(100, value));
}

export function updateVillagerVitals(
  v: VillagerState,
  nearby: VillagerState[],
  climate: ClimateState,
  working: boolean,
): void {
  const night = isNight(climate);
  const wet = climate.weather === '雨' || climate.weather === '雪';

  let moodDecayMod = 1.0;
  let hasSocial = false;
  let hasRainLover = false;
  let hasNightOwl = false;
  let hasEarlyBird = false;
  let hasSteady = false;
  let hasStrong = false;
  let likesCurrentJob = false;

  if (v.traits.length > 0) {
    let decaySum = 0;
    for (const traitId of v.traits) {
      const def = TRAITS[traitId];
      if (!def) continue;
      decaySum += def.moodDecayMod;
      if (traitId === 'social') hasSocial = true;
      if (traitId === 'rain_lover') hasRainLover = true;
      if (traitId === 'night_owl') hasNightOwl = true;
      if (traitId === 'early_bird') hasEarlyBird = true;
      if (traitId === 'steady') hasSteady = true;
      if (traitId === 'strong') hasStrong = true;
      if (v.job && def.preferredJobs.includes(v.job.kind)) {
        likesCurrentJob = true;
      }
    }
    moodDecayMod = decaySum / v.traits.length;
  }

  // Energy update
  if (v.job?.kind === 'rest') {
    v.energy = clamp100(v.energy + 3.0);
  } else if (working) {
    let drain = 0.34;
    if (hasSteady || hasStrong) drain *= 0.85;
    if (night && hasNightOwl) drain *= 0.75;
    if (night && hasEarlyBird) drain *= 1.25;
    v.energy = clamp100(v.energy - drain);
  } else if (v.job === null) {
    v.energy = clamp100(v.energy + 0.45);
  } else {
    v.energy = clamp100(v.energy - 0.08);
  }

  // Mood update
  let moodDelta = -0.07 * moodDecayMod;
  if (v.job?.kind === 'socialize') {
    moodDelta += hasSocial ? 3.2 : 2.3;
  } else if (v.job?.kind === 'rest') {
    moodDelta += 0.4;
  } else if (working && likesCurrentJob) {
    moodDelta += 0.28;
  }

  if (climate.weather === '晴') {
    moodDelta += 0.08;
  } else if (wet) {
    moodDelta += hasRainLover ? 0.3 : -0.1;
  }

  // Filter nearby buddies (exclude self, within 4 tiles)
  const buddies = nearby.filter(
    (other) =>
      other.id !== v.id &&
      Math.abs(other.tx - v.tx) + Math.abs(other.ty - v.ty) <= 4,
  );

  if (buddies.length > 0) {
    moodDelta += hasSocial ? 0.38 : 0.16;

    // Prefer buddy working on same plot or socializing together
    let bestBuddy = buddies[0];
    let bestDist = Infinity;
    for (const other of buddies) {
      const dist = Math.abs(other.tx - v.tx) + Math.abs(other.ty - v.ty);
      const samePlot =
        v.job?.plotId && other.job?.plotId && v.job.plotId === other.job.plotId;
      const effectiveDist = samePlot ? dist - 3 : dist;
      if (effectiveDist < bestDist) {
        bestDist = effectiveDist;
        bestBuddy = other;
      }
    }
    v.buddyName = bestBuddy.name;

    // Mentorship: working near a higher-skilled buddy boosts skill slowly
    if (working) {
      const mySkill = v.skills[v.role] ?? 10;
      const mentor = buddies.find((b) => (b.skills[v.role] ?? 0) > mySkill + 4);
      if (mentor) {
        v.skills[v.role] = clamp100(mySkill + 0.09);
      }
    }
  } else if (!working && v.job?.kind !== 'socialize') {
    v.buddyName = null;
  }

  v.mood = clamp100(v.mood + moodDelta);
}

export function growSkillOnCompletion(
  v: VillagerState,
  nearby: VillagerState[],
  job: Job,
): void {
  const role = job.roleAffinity.includes(v.role)
    ? v.role
    : (job.roleAffinity[0] ?? v.role);
  const current = v.skills[role] ?? 10;
  let gain = role === v.role ? 0.85 : 0.45;

  const hasMentor = nearby.some(
    (other) => other.id !== v.id && (other.skills[role] ?? 0) > current + 5,
  );
  if (hasMentor) {
    gain *= 1.45;
  }
  v.skills[role] = clamp100(Number((current + gain).toFixed(2)));
}
