import {
  DEFAULT_WORLD_SETTINGS,
  RESOURCE_KEYS,
  createEmptyResources,
  type PlotState,
  type WorldSave,
} from '../types';

export const SAVE_KEY = 'forest-widget-v4-autonomy-1';
export const BACKUP_KEY = 'forest-widget-v4-before-import';

function isUntouchedWildPlot(plot: PlotState): boolean {
  return (
    plot.stage === 'wild' &&
    plot.blueprintId === null &&
    plot.permitsGranted === 0 &&
    !plot.damaged &&
    (plot.fireLevel ?? 0) <= 0
  );
}

/**
 * Serializes WorldSave compactly by omitting untouched wild plots and clearing transient paths.
 */
export function serializeSave(save: WorldSave): string {
  const compactPlots: Record<string, PlotState> = {};
  for (const [id, plot] of Object.entries(save.plots)) {
    if (!isUntouchedWildPlot(plot)) {
      compactPlots[id] = { ...plot };
    }
  }

  const compactVillagers = save.villagers.map((v) => ({
    ...v,
    px: Math.round(v.px * 10) / 10,
    py: Math.round(v.py * 10) / 10,
    energy: Math.round(v.energy * 10) / 10,
    mood: Math.round(v.mood * 10) / 10,
    path: [],
    job: null,
    jobElapsed: 0,
    stalledTicks: 0,
  }));

  const payload: WorldSave = {
    version: 4,
    seed: save.seed,
    clock: Math.round(save.clock * 100) / 100,
    day: save.day,
    resources: { ...save.resources },
    plots: compactPlots,
    villagers: compactVillagers,
    activePlan: save.activePlan
      ? {
          ...save.activePlan,
          alternatives: save.activePlan.alternatives.map((alt) => ({ ...alt })),
        }
      : null,
    journal: {
      ...save.journal,
      current: {
        ...save.journal.current,
        extras: save.journal.current.extras.map((e) => ({ ...e })),
      },
      history: save.journal.history.slice(0, 30).map((entry) => ({
        ...entry,
        extras: entry.extras.map((e) => ({ ...e })),
      })),
    },
    incident: save.incident
      ? {
          ...save.incident,
          firePlotIds: [...save.incident.firePlotIds],
          raiders: save.incident.raiders.map((r) => ({ ...r })),
        }
      : null,
    events: save.events.slice(-60).map((ev) => ({ ...ev })),
    settings: { ...save.settings },
    unlockedBridges: [...save.unlockedBridges],
  };

  return JSON.stringify(payload);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parses and strictly validates a v4 WorldSave JSON string.
 */
export function parseSave(raw: string): WorldSave {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw new Error('Save data is empty.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Save data is not valid JSON.');
  }

  if (!isObject(parsed)) {
    throw new Error('Save root must be a JSON object.');
  }

  if (parsed.version !== 4) {
    throw new Error(`Unsupported save version: ${String(parsed.version)}`);
  }

  if (typeof parsed.seed !== 'number' || !Number.isFinite(parsed.seed)) {
    throw new Error('Invalid save seed.');
  }
  if (typeof parsed.clock !== 'number' || !Number.isFinite(parsed.clock) || parsed.clock < 0) {
    throw new Error('Invalid save clock.');
  }
  if (typeof parsed.day !== 'number' || !Number.isInteger(parsed.day) || parsed.day < 0) {
    throw new Error('Invalid save day.');
  }

  if (!isObject(parsed.resources)) {
    throw new Error('Invalid save resources.');
  }
  const resources = createEmptyResources();
  for (const key of RESOURCE_KEYS) {
    const val = parsed.resources[key];
    if (val !== undefined) {
      if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
        throw new Error(`Invalid resource value for ${key}.`);
      }
      resources[key] = val;
    }
  }

  if (!isObject(parsed.plots)) {
    throw new Error('Invalid save plots.');
  }

  if (!Array.isArray(parsed.villagers)) {
    throw new Error('Invalid save villagers.');
  }
  for (const v of parsed.villagers) {
    if (
      !isObject(v) ||
      typeof v.id !== 'string' ||
      typeof v.name !== 'string' ||
      typeof v.role !== 'string' ||
      typeof v.tx !== 'number' ||
      typeof v.ty !== 'number'
    ) {
      throw new Error('Corrupt villager record in save.');
    }
  }

  if (!isObject(parsed.journal) || !isObject(parsed.journal.current)) {
    throw new Error('Invalid save journal.');
  }

  const rawSettings = isObject(parsed.settings) ? parsed.settings : {};
  const popSoftCapRaw =
    typeof rawSettings.popSoftCap === 'number' && Number.isFinite(rawSettings.popSoftCap)
      ? Math.max(12, Math.min(80, Math.round(rawSettings.popSoftCap)))
      : DEFAULT_WORLD_SETTINGS.popSoftCap;
  const fpsCapRaw = rawSettings.fpsCap === 8 ? 8 : 30;
  const autoDirectorRaw =
    typeof rawSettings.autoDirectorInCompact === 'boolean'
      ? rawSettings.autoDirectorInCompact
      : DEFAULT_WORLD_SETTINGS.autoDirectorInCompact;

  const events = Array.isArray(parsed.events) ? parsed.events.slice(-60) : [];
  const unlockedBridges = Array.isArray(parsed.unlockedBridges)
    ? parsed.unlockedBridges.filter((id): id is string => typeof id === 'string')
    : [];

  return {
    version: 4,
    seed: parsed.seed,
    clock: parsed.clock,
    day: parsed.day,
    resources,
    plots: parsed.plots as Record<string, PlotState>,
    villagers: parsed.villagers as WorldSave['villagers'],
    activePlan: (parsed.activePlan ?? null) as WorldSave['activePlan'],
    journal: parsed.journal as unknown as WorldSave['journal'],
    incident: (parsed.incident ?? null) as WorldSave['incident'],
    events: events as WorldSave['events'],
    settings: {
      popSoftCap: popSoftCapRaw,
      autoDirectorInCompact: autoDirectorRaw,
      fpsCap: fpsCapRaw,
    },
    unlockedBridges,
  };
}
