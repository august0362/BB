/**
 * Centralized, reversible tank retirement policy (M10).
 * Keeps original tank assets and definitions intact while excluding retired
 * tanks from player-facing UI, selection, and recommendation pools.
 * Synchronizes dynamically from GET /api/roster_policy when served live.
 */
import {resolveAppRoute} from '../core/runtime_paths.ts';

export const RETIREMENT_ENABLED = true;

export const RETIRED_TANK_IDS = Object.freeze(
  RETIREMENT_ENABLED
    ? [
        10000001, // Iron Man
        10000032, // Teddy Bear
        10000033, // Pea Shooter
        10000040, // Werewolf
        10000053, // Superman
        10000060, // Minion
        10000072, // Apocalypse / Strike
        10000073, // Baymax
        10000109, // Stone God
        10000111, // Tsubasa
      ]
    : []
);

let activeRetirementEnabled = RETIREMENT_ENABLED;
let activeRetiredIds = [...RETIRED_TANK_IDS];
const retiredSet = new Set(RETIRED_TANK_IDS);
let syncedPolicy = false;
let syncPromise = null;

export function isRetirementEnabled() {
  return activeRetirementEnabled;
}

export function getRetiredTankIds() {
  return [...activeRetiredIds];
}

export function applyServerRosterPolicy(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (typeof payload.retirementEnabled === 'boolean') {
    activeRetirementEnabled = payload.retirementEnabled;
  }
  const ids = Array.isArray(payload.retiredTankIds)
    ? payload.retiredTankIds.map(Number).filter(Number.isInteger)
    : activeRetirementEnabled
      ? [...RETIRED_TANK_IDS]
      : [];
  activeRetiredIds = activeRetirementEnabled ? ids : [];
  retiredSet.clear();
  for (const id of activeRetiredIds) retiredSet.add(id);
  syncedPolicy = true;
  return true;
}

export async function syncRosterPolicy(fetchImpl = globalThis.fetch, route = '/api/roster_policy') {
  if (typeof fetchImpl !== 'function') return false;
  if (syncedPolicy) return true;
  if (!syncPromise) {
    syncPromise = (async () => {
      try {
        const url = route.startsWith('/') ? resolveAppRoute(route) : route;
        const response = await fetchImpl(url, {cache: 'no-store'});
        if (!response?.ok) return false;
        const payload = await response.json();
        return applyServerRosterPolicy(payload);
      } catch {
        return false;
      } finally {
        syncPromise = null;
      }
    })();
  }
  return syncPromise;
}

export function isRetiredTank(tankId) {
  return retiredSet.has(Number(tankId));
}
