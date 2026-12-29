import type { DayEntry, JournalState, TaskResult } from '../types';
import { triggerIncident } from './incident';
import { localDay } from './seasons';
import type { VillageSim } from './village';

export interface Milestone {
  day: number;
  title: string;
  reward: string;
}

export const MILESTONES: readonly Milestone[] = [
  { day: 7, title: '初立营火', reward: '溪谷第一盏暖灯点亮' },
  { day: 14, title: '溪畔新居', reward: '首批邻里安家落户' },
  { day: 21, title: '稻麦初熟', reward: '仓廪渐实，田垄飘香' },
  { day: 30, title: '满月村落', reward: '桥头花带随风轻摇' },
  { day: 45, title: '跨溪通途', reward: '两岸往来如织' },
  { day: 60, title: '林湖初兴', reward: '灯笼小径映照清湖' },
  { day: 90, title: '一季丰年', reward: '丰收彩旗迎风飘扬' },
  { day: 120, title: '港湾商声', reward: '河上花灯伴归舟' },
  { day: 150, title: '百日笃行', reward: '六大片区渐成画卷' },
  { day: 180, title: '半载繁华', reward: '星光花园点缀夏夜' },
  { day: 210, title: '高地石垒', reward: '青岩瞭望守望溪谷' },
  { day: 240, title: '群芳满苑', reward: '四季果香漫过山坡' },
  { day: 270, title: '三季长歌', reward: '庆典灯火照亮广场' },
  { day: 300, title: '钟鼓初鸣', reward: '栖木钟声回荡山川' },
  { day: 330, title: '岁暮暖雪', reward: '炉火围坐共话丰年' },
  { day: 365, title: '周年栖木盛典', reward: '一整年的坚持化作理想家园' },
] as const;

export function getNextMilestone(completedDays: number): Milestone {
  const found = MILESTONES.find((m) => m.day > completedDays);
  if (found) return found;
  const nextGoal = 365 + 30 * (1 + Math.floor((completedDays - 365) / 30));
  return {
    day: nextGoal,
    title: `常青第 ${nextGoal} 日`,
    reward: '新一季花色与丰收礼赞',
  };
}

function makeBlankEntry(day: number, title = ''): DayEntry {
  return {
    day,
    title,
    extras: [],
  };
}

export function createJournal(day: number = localDay()): JournalState {
  return {
    current: makeBlankEntry(day, ''),
    history: [],
    repeat: '',
    totalCompleted: 0,
    totalFlowers: 0,
    totalMisses: 0,
    lastClaimDay: -1,
    permitsAvailable: 0,
  };
}

/**
 * Advances journal to `today` while keeping any single unsettled commitment intact.
 * Unvisited dates never create penalty or debt.
 */
export function rollJournalToDay(journal: JournalState, today: number): boolean {
  const cur = journal.current;
  if (today <= cur.day || (cur.title && !cur.result)) {
    return false;
  }
  if (cur.title || cur.extras.length > 0) {
    journal.history = [cur, ...journal.history].slice(0, 30);
  }
  journal.current = makeBlankEntry(today, journal.repeat);
  return true;
}

export function planMainTask(
  journal: JournalState,
  title: string,
  repeat: boolean,
): boolean {
  const clean = title.trim().slice(0, 60);
  if (!clean || journal.current.result) return false;
  journal.current.title = clean;
  journal.repeat = repeat ? clean : '';
  return true;
}

export function addExtraTask(journal: JournalState, name: string): boolean {
  const clean = name.trim().slice(0, 60);
  const items = journal.current.extras;
  if (
    !clean ||
    items.length >= 4 ||
    clean === journal.current.title ||
    items.some((item) => item.name === clean)
  ) {
    return false;
  }
  items.push({ name: clean, done: false });
  return true;
}

export function completeExtraTask(
  journal: JournalState,
  index: number,
  sim?: VillageSim,
): boolean {
  const item = journal.current.extras[index];
  if (!item || item.done) return false;

  item.done = true;
  journal.totalFlowers += 1;

  if (sim) {
    sim.resources.flowers += 1;
    for (const v of sim.villagers) {
      v.mood = Math.min(100, v.mood + 8);
    }
    sim.logEvent(`完成额外小事「${item.name}」，收获鲜花并鼓舞全村士气！`, 'life');
  }
  return true;
}

export function settleMainTask(
  journal: JournalState,
  result: TaskResult,
  today: number,
  sim: VillageSim,
): boolean {
  const cur = journal.current;
  if (!cur.title || cur.result || today < cur.day) {
    return false;
  }

  if (result === '完成') {
    if (cur.day <= journal.lastClaimDay) {
      return false;
    }
    journal.lastClaimDay = cur.day;
    journal.totalCompleted += 1;
    journal.permitsAvailable += 1;

    if (sim.incident?.active) {
      journal.permitsAvailable = Math.max(0, journal.permitsAvailable - 1);
      sim.requestRescueAid();
    } else {
      sim.spendPermit();
    }
  } else if (result === '休息') {
    sim.logEvent(`今日选择「休息一天」，村庄陪你慢享林间时光`, 'life');
  } else if (result === '失约') {
    journal.totalMisses += 1;
    if (sim.getBuiltCount() >= 3 && !sim.incident?.active) {
      triggerIncident(sim, 1);
    } else {
      sim.logEvent('今日暂未达成目标，明日再从容启程', 'life');
    }
  }

  cur.result = result;
  rollJournalToDay(journal, today);
  return true;
}
