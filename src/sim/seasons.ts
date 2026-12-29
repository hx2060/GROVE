import type { ClimateState, SeasonName, WeatherKind } from '../types';

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function localDay(date: Date = new Date()): number {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

function normalizeHour(hour: number): number {
  if (!Number.isFinite(hour)) return 9;
  const h = hour % 24;
  return h < 0 ? h + 24 : h;
}

function monthFromDayOfYear(dayOfYear: number): number {
  let rem = ((Math.floor(dayOfYear) - 1) % 365 + 365) % 365 + 1;
  for (let m = 0; m < MONTH_DAYS.length; m += 1) {
    if (rem <= MONTH_DAYS[m]) {
      return m + 1;
    }
    rem -= MONTH_DAYS[m];
  }
  return 12;
}

export function seasonFromMonth(month: number): SeasonName {
  if (month >= 3 && month <= 5) return '春';
  if (month >= 6 && month <= 8) return '夏';
  if (month >= 9 && month <= 11) return '秋';
  return '冬';
}

function deterministicUnit(dayIndex: number, slot: number, seed: number): number {
  let h = (Math.imul(dayIndex | 0, 374761393) + Math.imul(slot | 0, 668265263) + Math.imul(seed | 0, 2246822519)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function pickWeather(season: SeasonName, r: number): WeatherKind {
  if (season === '春') {
    if (r < 0.5) return '晴';
    if (r < 0.72) return '阴';
    return '雨';
  }
  if (season === '夏') {
    if (r < 0.56) return '晴';
    if (r < 0.76) return '阴';
    return '雨';
  }
  if (season === '秋') {
    if (r < 0.54) return '晴';
    if (r < 0.8) return '阴';
    return '雨';
  }
  // 冬: snow only occurs in winter
  if (r < 0.48) return '晴';
  if (r < 0.72) return '阴';
  return '雪';
}

/**
 * Computes deterministic climate state from either a real Date or a simulated day number.
 * Months 3/6/9/12 start 春/夏/秋/冬; weather updates every 3 hours deterministically.
 */
export function computeClimate(
  dateOrDay: Date | number,
  hourOverride?: number,
  seed = 20261226,
): ClimateState {
  let dayOfYear: number;
  let month: number;
  let hour: number;
  let dayIndex: number;

  if (dateOrDay instanceof Date) {
    const yearStartUtc = Date.UTC(dateOrDay.getFullYear(), 0, 1);
    const currentUtc = Date.UTC(
      dateOrDay.getFullYear(),
      dateOrDay.getMonth(),
      dateOrDay.getDate(),
    );
    dayOfYear = 1 + Math.floor((currentUtc - yearStartUtc) / 86400000);
    month = dateOrDay.getMonth() + 1;
    hour =
      hourOverride !== undefined
        ? normalizeHour(hourOverride)
        : normalizeHour(dateOrDay.getHours() + dateOrDay.getMinutes() / 60);
    dayIndex = localDay(dateOrDay);
  } else {
    dayIndex = Math.floor(Number.isFinite(dateOrDay) ? dateOrDay : 0);
    dayOfYear = ((dayIndex % 365) + 365) % 365 + 1;
    month = monthFromDayOfYear(dayOfYear);
    hour = normalizeHour(hourOverride !== undefined ? hourOverride : 9);
  }

  const season = seasonFromMonth(month);
  const slot = Math.floor(hour / 3);
  const roll = deterministicUnit(dayIndex, slot, seed);
  const weather = pickWeather(season, roll);

  return {
    dayOfYear,
    month,
    season,
    hour,
    weather,
  };
}

export function isNight(c: ClimateState): boolean {
  return c.hour >= 20 || c.hour < 6;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Returns a smooth daylight brightness factor in [0, 1] for rendering & villager vitals.
 */
export function getDaylightFactor(c: ClimateState): number {
  const h = normalizeHour(c.hour);
  let factor: number;

  if (h < 5) {
    factor = 0.08;
  } else if (h < 7.5) {
    factor = 0.08 + 0.84 * smoothstep(5, 7.5, h);
  } else if (h < 10) {
    factor = 0.92 + 0.08 * smoothstep(7.5, 10, h);
  } else if (h < 16) {
    factor = 1.0;
  } else if (h < 19) {
    factor = 1.0 - 0.45 * smoothstep(16, 19, h);
  } else if (h < 21) {
    factor = 0.55 - 0.47 * smoothstep(19, 21, h);
  } else {
    factor = 0.08;
  }

  if (c.weather === '阴') {
    factor *= 0.88;
  } else if (c.weather === '雨' || c.weather === '雪') {
    factor *= 0.78;
  }

  return Math.max(0, Math.min(1, factor));
}
