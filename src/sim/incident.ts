import { getBlueprint } from '../blueprints';
import { COLS, ROWS, TILE, type RaiderState } from '../types';
import type { VillageSim } from './village';

/**
 * Triggers a non-destructive raid/fire incident on 1..3 built plots (requires >= 2 built plots).
 */
export function triggerIncident(sim: VillageSim, severity = 1): boolean {
  if (sim.incident?.active) return false;

  const builtPlots = sim.map.plots.filter((def) => {
    const st = sim.plots[def.id];
    if (!st || st.stage !== 'built' || !st.blueprintId) return false;
    const bp = getBlueprint(st.blueprintId);
    return bp.category !== 'bridge';
  });

  if (builtPlots.length < 2) return false;

  const clampedSeverity = Math.max(1, Math.min(3, Math.round(severity)));
  const targetCount = Math.min(builtPlots.length, clampedSeverity);

  // Pick deterministic targets based on seed + clock
  const chosen: typeof builtPlots = [];
  const pool = [...builtPlots];
  let cursor = Math.abs(Math.floor(sim.seed + sim.clock * 13)) % pool.length;
  for (let i = 0; i < targetCount && pool.length > 0; i += 1) {
    cursor = (cursor + 3) % pool.length;
    const picked = pool.splice(cursor, 1)[0];
    chosen.push(picked);
  }

  const firePlotIds: string[] = [];
  for (const def of chosen) {
    const st = sim.plots[def.id];
    if (!st) continue;
    st.fireLevel = Math.min(100, 55 + clampedSeverity * 15);
    st.damaged = false;
    firePlotIds.push(def.id);
  }

  const primary = chosen[0];
  const primaryPxX = (primary.tx + primary.w * 0.5) * TILE;
  const primaryPxY = (primary.ty + primary.h * 0.5) * TILE;

  // Spawn raiders along a nearby edge approaching primary plot
  const raiderCount = 2 + clampedSeverity;
  const raiders: RaiderState[] = [];
  for (let i = 0; i < raiderCount; i += 1) {
    const angle = (i / raiderCount) * Math.PI * 1.4 - 0.7;
    const dist = 160 + i * 28;
    const rx = Math.max(TILE * 2, Math.min((COLS - 2) * TILE, primaryPxX - Math.cos(angle) * dist));
    const ry = Math.max(TILE * 2, Math.min((ROWS - 2) * TILE, primaryPxY - Math.sin(angle) * dist));
    raiders.push({
      x: rx,
      y: ry,
      kind: clampedSeverity >= 2 && i % 2 === 1 ? 'skeleton' : 'goblin',
      retreating: false,
    });
  }

  sim.incident = {
    active: true,
    severity: clampedSeverity,
    firePlotIds,
    responding: false,
    startedTick: Math.floor(sim.clock * 4),
    raiders,
  };

  sim.logEvent(
    `林间窜出捣乱小队，${primary.name}附近燃起火情！村民正赶往扑救`,
    'incident',
    primary.doorTx,
    primary.doorTy,
  );

  return true;
}

/**
 * Dispatches rescue aid (e.g. from completing a task or clicking rescue) to repel raiders and boost firefighting.
 */
export function requestAid(sim: VillageSim): boolean {
  if (!sim.incident?.active) return false;

  sim.incident.responding = true;
  for (const raider of sim.incident.raiders) {
    raider.retreating = true;
  }
  for (const plotId of sim.incident.firePlotIds) {
    const st = sim.plots[plotId];
    if (st && (st.fireLevel ?? 0) > 0) {
      st.fireLevel = Math.max(0, (st.fireLevel ?? 0) - 25);
      if (st.fireLevel <= 0) {
        st.fireLevel = 0;
        st.damaged = true;
      }
    }
  }

  const firstDef = sim.map.getPlotDef(sim.incident.firePlotIds[0] ?? '');
  sim.logEvent(
    '救援号角吹响！捣乱者四散逃离，全村加速扑灭余火',
    'incident',
    firstDef?.doorTx,
    firstDef?.doorTy,
  );
  return true;
}

/**
 * Advances active incident state by one simulation tick (0.25s).
 */
export function stepIncident(sim: VillageSim): void {
  const inc = sim.incident;
  if (!inc || !inc.active) return;

  const firstFireId = inc.firePlotIds.find((id) => (sim.plots[id]?.fireLevel ?? 0) > 0) ?? inc.firePlotIds[0];
  const targetDef = firstFireId ? sim.map.getPlotDef(firstFireId) : undefined;
  const targetX = targetDef ? (targetDef.tx + targetDef.w * 0.5) * TILE : sim.map.campTile.tx * TILE;
  const targetY = targetDef ? (targetDef.ty + targetDef.h * 0.5) * TILE : sim.map.campTile.ty * TILE;

  const anyFireBurning = inc.firePlotIds.some((id) => (sim.plots[id]?.fireLevel ?? 0) > 0);
  const currentTick = Math.floor(sim.clock * 4);
  const elapsedTicks = Math.max(0, currentTick - inc.startedTick);

  // Advance raiders
  const remainingRaiders: RaiderState[] = [];
  for (const raider of inc.raiders) {
    if (!anyFireBurning || elapsedTicks > 180) {
      raider.retreating = true;
    }

    if (raider.retreating) {
      // Retreat toward nearest horizontal/vertical edge
      const dx = raider.x < (COLS * TILE) / 2 ? -1 : 1;
      const dy = raider.y < (ROWS * TILE) / 2 ? -0.45 : 0.45;
      raider.x += dx * 14;
      raider.y += dy * 14;
      if (raider.x > 0 && raider.x < COLS * TILE && raider.y > 0 && raider.y < ROWS * TILE) {
        remainingRaiders.push(raider);
      }
    } else {
      const dx = targetX - raider.x;
      const dy = targetY - raider.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 26) {
        raider.x += (dx / dist) * 6;
        raider.y += (dy / dist) * 6;
      }
      remainingRaiders.push(raider);
    }
  }
  inc.raiders = remainingRaiders;

  // Natural decay when aid is responding or rain is falling
  const weatherBoost = sim.climate.weather === '雨' || sim.climate.weather === '雪' ? 0.9 : 0;
  const aidDecay = inc.responding ? 2.2 : 0.15;

  for (const plotId of inc.firePlotIds) {
    const st = sim.plots[plotId];
    if (!st) continue;
    if ((st.fireLevel ?? 0) > 0) {
      st.fireLevel = Math.max(0, (st.fireLevel ?? 0) - (aidDecay + weatherBoost));
      if (st.fireLevel <= 0) {
        st.fireLevel = 0;
        st.damaged = true;
      }
    }
  }

  // Check if all fires are doused and all damaged plots repaired
  const allFiresOut = inc.firePlotIds.every((id) => (sim.plots[id]?.fireLevel ?? 0) <= 0);
  const allRepaired = inc.firePlotIds.every((id) => !sim.plots[id]?.damaged);

  if (allFiresOut && allRepaired) {
    sim.incident = null;
    sim.logEvent(
      '火情已全部扑灭并修缮完毕，村庄恢复往日宁静！',
      'incident',
      targetDef?.doorTx,
      targetDef?.doorTy,
    );
  }
}
