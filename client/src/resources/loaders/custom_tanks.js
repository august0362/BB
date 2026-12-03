/**
 * Post-chain loader for validated original / custom tank packages (M11).
 *
 * Strictly additive: runs only after all SHA-256-pinned baseline catalogs have
 * loaded and hydrated. Rejects SWF/Ruffle assets, invalid SHA-256 digests, and
 * any collision with existing legacy tank IDs.
 */
import {resolveAppRoute, resolveAssetUrl, stripAppRootPrefix} from '../../core/runtime_paths.ts';
import {registerCustomTankContract} from '../../gameplay/tank_registry.js';

const EMPTY_ORGANIZED = Object.freeze({
  schemaVersion: 1,
  mode: 'overrides',
  enabledTanks: [],
  bySourceUrl: {},
  byLogical: {},
  diagnostics: {overrideCount: 0, errors: []},
});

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

const customBattleCache = new Map();
const customUiCache = new Map();
const organizedOverridesCache = new Map();

export async function loadCustomBattleCatalog(
  url = '/api/custom_tanks/battle_catalog.json',
  fetchImpl = globalThis.fetch,
  {refresh = false} = {},
) {
  if (typeof fetchImpl !== 'function') return EMPTY_BATTLE;
  const resolved = url.startsWith('/') ? resolveAppRoute(url) : url;
  const useCache = fetchImpl === globalThis.fetch;
  if (useCache && refresh) customBattleCache.delete(resolved);
  if (useCache && customBattleCache.has(resolved)) return customBattleCache.get(resolved);
  const task = (async () => {
    try {
      const response = await fetchImpl(resolved, {cache: 'no-cache'});
      if (!response?.ok) return EMPTY_BATTLE;
      const data = await response.json();
      return data && typeof data === 'object' ? data : EMPTY_BATTLE;
    } catch {
      if (useCache && customBattleCache.get(resolved) === task) customBattleCache.delete(resolved);
      return EMPTY_BATTLE;
    }
  })();
  if (useCache) customBattleCache.set(resolved, task);
  return task;
}

export async function loadCustomUiCatalog(
  url = '/api/custom_tanks/ui_catalog.json',
  fetchImpl = globalThis.fetch,
  {refresh = false} = {},
) {
  if (typeof fetchImpl !== 'function') return EMPTY_UI;
  const resolved = url.startsWith('/') ? resolveAppRoute(url) : url;
  const useCache = fetchImpl === globalThis.fetch;
  if (useCache && refresh) customUiCache.delete(resolved);
  if (useCache && customUiCache.has(resolved)) return customUiCache.get(resolved);
  const task = (async () => {
    try {
      const response = await fetchImpl(resolved, {cache: 'no-cache'});
      if (!response?.ok) return EMPTY_UI;
      const data = await response.json();
      return data && typeof data === 'object' ? data : EMPTY_UI;
    } catch {
      if (useCache && customUiCache.get(resolved) === task) customUiCache.delete(resolved);
      return EMPTY_UI;
    }
  })();
  if (useCache) customUiCache.set(resolved, task);
  return task;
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

function validateOrganizedOverrideRecord(key, rec) {
  const url = String(rec?.url || '');
  if (!url.startsWith('/organized-assets/') || /\.swf(?:$|[?#])/i.test(url) || /ruffle/i.test(url) || url.includes('..')) {
    throw new Error(`Ghi đè tài nguyên có đường dẫn không hợp lệ: ${key}`);
  }
  if (!isSha256(rec?.sha256)) {
    throw new Error(`Ghi đè tài nguyên thiếu sha256 hợp lệ: ${key}`);
  }
}

export async function loadOrganizedAssetOverrides(
  url = '/api/organized_assets/overrides.json',
  fetchImpl = globalThis.fetch,
  {refresh = false} = {},
) {
  if (typeof fetchImpl !== 'function') return EMPTY_ORGANIZED;
  const resolved = url.startsWith('/') ? resolveAppRoute(url) : url;
  const useCache = fetchImpl === globalThis.fetch;
  if (useCache && refresh) organizedOverridesCache.delete(resolved);
  if (useCache && organizedOverridesCache.has(resolved)) return organizedOverridesCache.get(resolved);
  const task = (async () => {
    try {
      const response = await fetchImpl(resolved, {cache: 'no-cache'});
      if (!response?.ok) return EMPTY_ORGANIZED;
      const data = await response.json();
      return data && typeof data === 'object' ? data : EMPTY_ORGANIZED;
    } catch {
      if (useCache && organizedOverridesCache.get(resolved) === task) organizedOverridesCache.delete(resolved);
      return EMPTY_ORGANIZED;
    }
  })();
  if (useCache) organizedOverridesCache.set(resolved, task);
  return task;
}

function matchOverrideForUrl(rawUrl, logical, bySourceUrl, byLogical) {
  if (typeof rawUrl !== 'string' || !rawUrl || /\.swf(?:$|[?#])/i.test(rawUrl)) return null;
  const canonical = stripAppRootPrefix(rawUrl.split('?')[0].split('#')[0]);
  if (canonical && Object.hasOwn(bySourceUrl, canonical)) {
    return bySourceUrl[canonical];
  }
  if (logical && Object.hasOwn(byLogical, logical)) {
    return byLogical[logical];
  }
  return null;
}

export function resolveOrganizedIconDescriptor(descriptor, payload) {
  if (!descriptor || typeof descriptor !== 'object' || !payload) return descriptor;
  const bySourceUrl = payload.bySourceUrl || {};
  const byLogical = payload.byLogical || {};
  const ov = matchOverrideForUrl(descriptor.url, descriptor.logical || descriptor.logicalPath, bySourceUrl, byLogical);
  if (!ov) return descriptor;
  validateOrganizedOverrideRecord(ov.semanticKey || ov.url, ov);
  if (isSha256(descriptor.sha256) && isSha256(ov.expectedLegacySha256) && descriptor.sha256 !== ov.expectedLegacySha256) {
    return descriptor;
  }
  return {
    ...descriptor,
    legacyUrl: descriptor.legacyUrl || descriptor.url,
    legacySha256: descriptor.legacySha256 || descriptor.sha256,
    url: resolveAssetUrl(ov.url),
    sha256: ov.sha256,
    bytes: Number.isFinite(ov.bytes) ? ov.bytes : descriptor.bytes,
    ...(Number.isFinite(ov.width) ? {width: ov.width} : {}),
    ...(Number.isFinite(ov.height) ? {height: ov.height} : {}),
    organizedSemanticKey: ov.semanticKey,
  };
}

export function applyOrganizedAssetOverrides(rootObj, payload, {surface = 'unknown'} = {}) {
  if (!rootObj || typeof rootObj !== 'object' || !payload) return rootObj;
  if (payload.schemaVersion !== 1) {
    throw new Error(`Danh mục ghi đè tài nguyên (${surface}) sai schemaVersion.`);
  }
  const diagnostics = payload.diagnostics || {overrideCount: 0, errors: []};
  rootObj.organizedAssetDiagnostics = diagnostics;
  if (Array.isArray(diagnostics.errors) && diagnostics.errors.length > 0 && typeof console?.warn === 'function') {
    console.warn(`[M11.5] ${diagnostics.errors.length} organized asset override error(s) on ${surface}:`, diagnostics.errors);
  }
  const bySourceUrl = payload.bySourceUrl || {};
  const byLogical = payload.byLogical || {};
  for (const [k, rec] of Object.entries(bySourceUrl)) validateOrganizedOverrideRecord(k, rec);
  for (const [k, rec] of Object.entries(byLogical)) validateOrganizedOverrideRecord(k, rec);
  if (!Object.keys(bySourceUrl).length && !Object.keys(byLogical).length) {
    return rootObj;
  }

  const seen = new WeakSet();
  const patchDescriptor = (node) => {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) patchDescriptor(item);
      return;
    }
    if (node instanceof Map) {
      for (const item of node.values()) patchDescriptor(item);
      return;
    }
    if (typeof node.url === 'string' && !/\.swf(?:$|[?#])/i.test(node.url)) {
      const ov = matchOverrideForUrl(node.url, node.logical || node.logicalPath, bySourceUrl, byLogical);
      if (ov) {
        const hashCompatible = !isSha256(node.sha256)
          || !isSha256(ov.expectedLegacySha256)
          || node.sha256 === ov.expectedLegacySha256
          || node.url === resolveAssetUrl(ov.url);
        if (hashCompatible) {
          node.legacyUrl ||= node.url;
          if (node.sha256 && !node.legacySha256) node.legacySha256 = node.sha256;
          node.url = resolveAssetUrl(ov.url);
          node.sha256 = ov.sha256;
          if (Number.isFinite(ov.bytes)) node.bytes = ov.bytes;
          if (Number.isFinite(ov.width)) node.width = ov.width;
          if (Number.isFinite(ov.height)) node.height = ov.height;
          node.organizedSemanticKey = ov.semanticKey;
        }
      }
    }
    if (typeof node.stillUrl === 'string' && !/\.swf(?:$|[?#])/i.test(node.stillUrl)) {
      const ov = matchOverrideForUrl(node.stillUrl, node.logical || node.logicalPath, bySourceUrl, byLogical);
      if (ov) {
        node.legacyStillUrl ||= node.stillUrl;
        node.stillUrl = resolveAssetUrl(ov.url);
        if (node.stillSha256) node.stillSha256 = ov.sha256;
      }
    }
    for (const [k, child] of Object.entries(node)) {
      if (k === 'frames' || k === 'serialization' || k === 'organizedAssetDiagnostics') continue;
      if (child && typeof child === 'object') patchDescriptor(child);
    }
  };
  patchDescriptor(rootObj);
  return rootObj;
}
