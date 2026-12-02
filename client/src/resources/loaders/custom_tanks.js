/**
 * Post-chain loader for validated original / custom tank packages (M11).
 *
 * Strictly additive: runs only after all SHA-256-pinned baseline catalogs have
 * loaded and hydrated. Rejects SWF/Ruffle assets, invalid SHA-256 digests, and
 * any collision with existing legacy tank IDs.
 */
import {resolveAppRoute, resolveAssetUrl} from '../../core/runtime_paths.ts';
import {registerCustomTankContract} from '../../gameplay/tank_registry.js';

const EMPTY_BATTLE = Object.freeze({
  schemaVersion: 1,
  assets: {},
  tanks: {},
  bindings: {appearances: {}, skills: {}, buffs: {}, exhibits: {}},
  dependencyManifests: {tanks: {}, runtime: {skill: {}, buff: {}, appearance: {}}},
  tankContracts: {},
});

const EMPTY_UI = Object.freeze({
  schemaVersion: 1,
  assets: {},
  tanks: {},
  levels: {},
  portraits: {},
  selectionHeads: {},
  skills: {},
  recommendations: {},
  tankContracts: {},
});

function isSha256(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
}

function validateAssetRecord(logical, rec) {
  const url = String(rec?.url || '');
  if (!url || /\.swf(?:$|[?#])/i.test(url) || /ruffle/i.test(url)) {
    throw new Error(`Tài nguyên tank tùy chỉnh không hợp lệ (SWF/Ruffle bị cấm): ${logical}`);
  }
  if (!rec?.exists || !isSha256(rec?.sha256)) {
    throw new Error(`Tài nguyên tank tùy chỉnh thiếu sha256 hợp lệ: ${logical}`);
  }
}

function resolveAssetUrlsDeep(rec) {
  if (!rec || typeof rec !== 'object') return rec;
  const copy = structuredClone(rec);
  const patch = (node) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.url === 'string' && node.url.startsWith('/')) {
      node.url = resolveAssetUrl(node.url);
    }
    if (typeof node.stillUrl === 'string' && node.stillUrl.startsWith('/')) {
      node.stillUrl = resolveAssetUrl(node.stillUrl);
    }
    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') patch(val);
    }
  };
  patch(copy);
  return copy;
}

export async function loadCustomBattleCatalog(
  url = '/api/custom_tanks/battle_catalog.json',
  fetchImpl = globalThis.fetch,
) {
  if (typeof fetchImpl !== 'function') return EMPTY_BATTLE;
  try {
    const resolved = url.startsWith('/') ? resolveAppRoute(url) : url;
    const response = await fetchImpl(resolved, {cache: 'no-store'});
    if (!response?.ok) return EMPTY_BATTLE;
    const data = await response.json();
    return data && typeof data === 'object' ? data : EMPTY_BATTLE;
  } catch {
    return EMPTY_BATTLE;
  }
}

export async function loadCustomUiCatalog(
  url = '/api/custom_tanks/ui_catalog.json',
  fetchImpl = globalThis.fetch,
) {
  if (typeof fetchImpl !== 'function') return EMPTY_UI;
  try {
    const resolved = url.startsWith('/') ? resolveAppRoute(url) : url;
    const response = await fetchImpl(resolved, {cache: 'no-store'});
    if (!response?.ok) return EMPTY_UI;
    const data = await response.json();
    return data && typeof data === 'object' ? data : EMPTY_UI;
  } catch {
    return EMPTY_UI;
  }
}

export function mergeCustomBattleCatalog(catalog, extra) {
  if (!extra || !Object.keys(extra.tanks || {}).length) return catalog;
  if (extra.schemaVersion !== 1) {
    throw new Error('Danh mục trận tank tùy chỉnh sai schemaVersion.');
  }
  for (const [logical, rec] of Object.entries(extra.assets || {})) {
    validateAssetRecord(logical, rec);
  }
  catalog.assets ||= {};
  catalog.tanks ||= {};
  catalog.appearances ||= {};
  catalog.skills ||= {};
  catalog.buffs ||= {};
  catalog.exhibits ||= {};
  catalog.dependencyManifests ||= {tanks: {}, runtime: {}};
  catalog.dependencyManifests.tanks ||= {};
  catalog.dependencyManifests.runtime ||= {};

  for (const [tid, tank] of Object.entries(extra.tanks || {})) {
    if (Object.hasOwn(catalog.tanks, tid)) {
      throw new Error(`Tank tùy chỉnh ${tid} trùng ID với dữ liệu gốc.`);
    }
    catalog.tanks[tid] = structuredClone(tank);
  }
  for (const [logical, rec] of Object.entries(extra.assets || {})) {
    catalog.assets[logical] = resolveAssetUrlsDeep(rec);
  }
  for (const table of ['appearances', 'skills', 'buffs', 'exhibits']) {
    for (const [id, row] of Object.entries(extra.bindings?.[table] || {})) {
      catalog[table][id] = resolveAssetUrlsDeep(row);
    }
  }
  for (const [tid, manifest] of Object.entries(extra.dependencyManifests?.tanks || {})) {
    catalog.dependencyManifests.tanks[tid] = structuredClone(manifest);
  }
  for (const [kind, entries] of Object.entries(extra.dependencyManifests?.runtime || {})) {
    catalog.dependencyManifests.runtime[kind] ||= {};
    for (const [id, row] of Object.entries(entries || {})) {
      catalog.dependencyManifests.runtime[kind][id] = structuredClone(row);
    }
  }
  const extraIds = Object.keys(extra.tanks || {}).map(Number).filter(Number.isInteger);
  catalog.botPool = [...new Set([...(catalog.botPool || []), ...extraIds])];
  for (const contract of Object.values(extra.tankContracts || {})) {
    registerCustomTankContract(contract);
  }
  return catalog;
}

export function mergeCustomUiCatalog(ui, extra) {
  if (!extra || !Object.keys(extra.tanks || {}).length) return ui;
  if (extra.schemaVersion !== 1) {
    throw new Error('Danh mục UI tank tùy chỉnh sai schemaVersion.');
  }
  for (const [logical, rec] of Object.entries(extra.assets || {})) {
    validateAssetRecord(logical, rec);
    ui.resources?.set?.(logical, resolveAssetUrlsDeep(rec));
  }
  if (ui.garage) {
    ui.garage.tanks ||= {};
    ui.garage.levels ||= {};
    for (const [tid, tank] of Object.entries(extra.tanks || {})) {
      if (Object.hasOwn(ui.garage.tanks, tid)) {
        throw new Error(`UI tank tùy chỉnh ${tid} trùng ID với garage gốc.`);
      }
      ui.garage.tanks[tid] = resolveAssetUrlsDeep(tank);
    }
    for (const [key, row] of Object.entries(extra.levels || {})) {
      ui.garage.levels[key] = structuredClone(row);
    }
  }
  if (ui.hud) {
    ui.hud.portraits ||= {};
    ui.hud.skills ||= {};
    for (const [ext, portrait] of Object.entries(extra.portraits || {})) {
      ui.hud.portraits[ext] = resolveAssetUrlsDeep(portrait);
    }
    for (const [sid, skill] of Object.entries(extra.skills || {})) {
      ui.hud.skills[sid] = resolveAssetUrlsDeep(skill);
    }
  }
  if (ui.m3) {
    ui.m3.tanks ||= {};
    for (const [tid, tank] of Object.entries(extra.tanks || {})) {
      ui.m3.tanks[tid] = {
        tankId: tank.tankId,
        name: tank.name,
        icon: resolveAssetUrlsDeep(tank.icon),
        iconMissingReason: null,
      };
    }
  }
  if (ui.panels) {
    ui.panels.selectionHeads ||= {};
    for (const [ext, head] of Object.entries(extra.selectionHeads || {})) {
      ui.panels.selectionHeads[ext] = resolveAssetUrlsDeep(head);
    }
  }
  if (ui.crystalPresentation) {
    ui.crystalPresentation.recommendations ||= {};
    for (const [tid, ids] of Object.entries(extra.recommendations || {})) {
      ui.crystalPresentation.recommendations[tid] = [...ids];
    }
  }
  for (const contract of Object.values(extra.tankContracts || {})) {
    registerCustomTankContract(contract);
  }
  return ui;
}
