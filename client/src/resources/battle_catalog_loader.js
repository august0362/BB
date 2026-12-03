import {BattleAssets} from './asset_store.js';
import {fetchCatalogJson, fetchCatalogWithSha256} from './catalog_cache.ts';
import {loadNativeGuildCatalog, mergeNativeGuildCatalog, guildSceneManifests} from './loaders/guild_assets.js';
import {loadPKCatalog, mergePKCatalog} from '../gameplay/pk_maps.js';
import {isBattleMap,loadModeCatalog,mergeModeCatalog} from '../gameplay/game_modes.js';
import {isDeathMap,loadDeathCatalog,mergeDeathCatalog} from '../rendering/death.js';
import {loadPveCatalog,mergePveCatalog,companionSceneManifests} from './loaders/pve_companion_assets.js';
import {loadM81319Tanks,mergeM81319Tanks} from './loaders/tanks.js';
import {loadWorldBossCatalog,mergeWorldBossCatalog} from './loaders/world_boss_assets.js';
import {isWorldBossScene,WORLD_BOSS_MAP} from '../network/codecs/world_boss_protocol.js';
import {loadM81331Locale,mergeM81331BattleLocale} from './loaders/locale.js';
import {loadM81333Skins,mergeM81333BattleSkins} from './loaders/skin_pack_1.js';
import {loadM81333LacSkin,mergeM81333LacBattle} from './loaders/lac_skin.js';
import {loadM81334Skins,mergeM81334Battle} from './loaders/skin_pack_2.js';
import {loadM81335Skins,mergeM81335Battle} from './loaders/skin_pack_3.js';
import {loadM81336TimegoddessFx,mergeM81336TimegoddessFx} from './loaders/timegoddess_fx.js';
import {loadM81336MagnetoFx,mergeM81336MagnetoFx} from './loaders/magneto_fx.js';
import {loadM81338LevelLooks,mergeM81338LevelLooksBattle,m81338VisualExternal} from './loaders/level_looks.js';
import {loadCustomBattleCatalog,mergeCustomBattleCatalog,loadOrganizedAssetOverrides,applyOrganizedAssetOverrides} from './loaders/custom_tanks.js';

/** Restore shared descriptors without copying atlas frame arrays per consumer. */
export function hydrateM6Catalog(catalog) {
  const sources = catalog.assets || {}, derived = catalog.derivedAssets || {};
  const seen = new WeakSet();
  function hydrate(value) {
    if (!value || typeof value !== 'object' || seen.has(value)) return value;
    if (value.assetRef) {
      const source = sources[value.assetRef];
      if (!source) throw new Error(`Tham chiếu tài nguyên không hợp lệ: ${value.assetRef}.`);
      return hydrate(source);
    }
    seen.add(value);
    if (value.derivedRef && !value.derived) {
      if (!derived[value.derivedRef]) throw new Error(`Thiếu descriptor atlas ${value.derivedRef}.`);
      value.derived = derived[value.derivedRef];
    }
    if (value.framesRef && !value.frames) {
      if (!derived[value.framesRef]?.frames) throw new Error(`Thiếu khung hình ${value.framesRef}.`);
      value.frames = derived[value.framesRef].frames;
    }
    for (const [key, child] of Object.entries(value)) {
      // The serialization block documents the reference syntax; it is not a
      // resource binding. Actual dangling assetRef/derivedRef still fail closed.
      if (['derived', 'derivedAssets', 'frames', 'serialization'].includes(key)) continue;
      if (child && typeof child === 'object') value[key] = hydrate(child);
    }
    return value;
  }
  return hydrate(catalog);
}

// The three optional bridgehead allies never occur in the original spawn
// list. Register their source rows after the existing, hash-pinned catalogs
// have merged; no old catalog/artwork or combat row is replaced.
export function mergeLocalPveSupport(catalog, extra, sourceHashes) {
  const expected = {3140311:4040201,3140312:2010301,3140313:2200101};
  const donors = {3140311:521,3140312:237,3140313:2679};
  const ids = Object.keys(expected), rows = extra?.bindings?.aiNPCs;
  const runtime = extra?.runtime?.npc, addition = extra?.maps?.['31403'];
  const sameKeys = (object, keys) => Object.keys(object || {}).sort().join(',') === [...keys].sort().join(',');
  const sameValues = (left,right) => Array.isArray(left) && Array.isArray(right)
    && JSON.stringify([...new Set(left)].sort())===JSON.stringify([...new Set(right)].sort());
  if (extra?.schemaVersion !== 1 || !sameKeys(rows,ids) || !sameKeys(runtime,ids)
      || !sameKeys(extra.bindings,['aiNPCs']) || !sameKeys(extra.runtime,['npc'])
      || !sameKeys(extra.maps,['31403']) || !sameKeys(extra.source,Object.keys(sourceHashes))
      || Object.entries(sourceHashes).some(([name,sha])=>extra.source[name]!==sha)
      || !addition || !catalog.dependencyManifests?.maps?.['31403'])
    throw new Error('Danh mục quân hỗ trợ PvE không khớp dữ liệu gốc.');
  const typed={}, resources=[];
  for (const id of ids) {
    const row=rows[id], manifest=runtime[id];
    const donor=catalog.dependencyManifests.runtime.npc[String(donors[id])];
    const donorTypes={...donor?.typedIds,npc:[Number(id)]};
    if (row.nTemplateId!==Number(id) || row.nArmsId!==expected[id] || row.nOpCampArmsId
        || !catalog.aiArms?.[String(row.nArmsId)] || manifest.missing?.length
        || catalog.aiNPCs[String(donors[id])]?.nArmsId!==row.nArmsId || !donor || donor.missing?.length
        || !sameKeys(manifest.typedIds,Object.keys(donorTypes))
        || Object.entries(donorTypes).some(([kind,values])=>!sameValues(manifest.typedIds[kind],values))
        || !sameValues(manifest.logicalResources,donor.logicalResources)
        || manifest.typedIds?.npc?.length!==1 || manifest.typedIds.npc[0]!==Number(id)
        || (catalog.aiNPCs[id] && JSON.stringify(catalog.aiNPCs[id])!==JSON.stringify(row))
        || (catalog.dependencyManifests.runtime.npc[id]
          && JSON.stringify(catalog.dependencyManifests.runtime.npc[id])!==JSON.stringify(manifest))
        || !Array.isArray(manifest.logicalResources)
        || manifest.logicalResources.some(logical=>!catalog.assets?.[logical]?.exists))
      throw new Error(`Thiếu liên kết tài nguyên gốc của quân hỗ trợ ${id}.`);
    resources.push(...manifest.logicalResources);
    for(const [kind,values] of Object.entries(manifest.typedIds)) {
      if(!Array.isArray(values) || values.some(value=>!Number.isInteger(value)))
        throw new Error('Liên kết quân hỗ trợ PvE không hợp lệ.');
      (typed[kind] ||= []).push(...values);
    }
  }
  if(!sameKeys(addition.typedIds,Object.keys(typed)) || !sameValues(addition.logicalResources,resources)
      || Object.entries(typed).some(([kind,values])=>!sameValues(addition.typedIds[kind],values)))
    throw new Error('Phụ thuộc tải trước không khớp ba quân hỗ trợ PvE.');
  // The scene preload receives the same closure as runtime NPC arrivals.
  // Clone additions so repeat loads do not mutate the source document cache.
  for (const id of ids) {
    catalog.aiNPCs[id]=structuredClone(rows[id]);
    catalog.dependencyManifests.runtime.npc[id]=structuredClone(runtime[id]);
  }
  // mergePveCatalog may share this node with its cached source document.
  // Copy the target map as well as the additions before extending it.
  const map=structuredClone(catalog.dependencyManifests.maps['31403']);
  for (const [kind,values] of Object.entries(addition.typedIds || {}))
    map.typedIds[kind]=[...new Set([...(map.typedIds[kind] || []),...values])];
  map.logicalResources=[...new Set([...map.logicalResources,...addition.logicalResources])];
  catalog.dependencyManifests.maps['31403']=map;
  return catalog;
}

async function loadLocalPveSupport(catalog, sourceHashes) {
  const extra = await fetchCatalogJson('./m81342_local_pve_catalog.json',
    {errorMessage: 'Không tải được danh mục quân hỗ trợ PvE.'});
  return mergeLocalPveSupport(catalog, extra, sourceHashes);
}

function imageAssets(source, descriptor) {
  if (!source) return [];
  if (/\.(png|jpe?g|webp)$/i.test(source.url || '')) return [source];
  const images = new Map();
  for (const layer of [descriptor, ...(descriptor?.layers || [])].filter(Boolean)) {
    const add = asset => { if (asset?.url) images.set(asset.url, asset); };
    add(layer.asset);
    for (const asset of layer.assets || []) add(asset);
    for (const asset of layer.pages || []) add(asset);
    for (const frame of layer.frames || []) add(frame?.asset);
  }
  return [...images.values()];
}

export function sceneDependencies(catalog, scene, accountId) {
  const map = catalog.maps?.[String(scene.mapId)];
  const self = scene.characters.find(actor => actor.accountId === accountId);
  const manifests = catalog.dependencyManifests;
  if(Number(scene.mapId)===WORLD_BOSS_MAP&&!isWorldBossScene(scene))
    return {supported:false,map,manifests:[],message:'Map boss không khớp loại phòng native.'};
  if (!map || !isBattleMap(scene.mapId) || !self || !manifests?.tanks?.[self.tankId]
      || !manifests.maps?.[String(scene.mapId)]) {
    return {supported: false, map, manifests: [],
      message: 'Bản đồ hoặc tank này chưa có tài nguyên đã đối chiếu.'};
  }
  const selected = [manifests.maps[String(scene.mapId)]];
  for (const actor of scene.characters) {
    const tank = manifests.tanks[String(actor.tankId)];
    const visualExternal=m81338VisualExternal(actor,actor.externalId);
    const dependency = tank?.levelLooks?.[String(visualExternal)]
      || tank?.baseByExternal?.[String(visualExternal)] || tank?.skins?.[String(visualExternal)];
    if (!dependency || dependency.nativeSupport !== 'ready') {
      return {supported: false, map, manifests: [],
        message: `Ngoại hình ${actor.externalId} của tank ${actor.tankId} chưa được hỗ trợ trong M6.`};
    }
    selected.push(dependency);
  }
  selected.push(...guildSceneManifests(catalog, scene));
  selected.push(...companionSceneManifests(catalog, scene));
  return {supported: true, map, manifests: selected.filter(Boolean)};
}

const ENERGY_FIRE_EXHIBITS = new Set([
  490, 502, 543, 15001, 54001, 61001, 64001, 65001, 66001, 67001, 69001,
  70001, 71001, 72001, 74001, 76001, 79001, 82001, 90401, 90501, 90601,
  90701, 108701, 109001,
]);

/** Bind missing exhibit szFireSound descriptors from catalog.assets post-chain. */
export function hydrateMissingFireSounds(catalog) {
  const assets = catalog?.assets || {};
  const exhibits = catalog?.exhibits || {};
  if (!Object.keys(assets).length || !Object.keys(exhibits).length) return catalog;

  const findSoundAsset = (rawName) => {
    if (!rawName || typeof rawName !== 'string') return null;
    const trimmed = rawName.trim();
    if (!trimmed) return null;
    const candidates = [
      `zh_CN/sound/bullet/${trimmed}`,
      trimmed,
      `zh_CN/sound/${trimmed}`,
    ];
    for (const key of candidates) {
      const asset = assets[key];
      if (asset?.exists) return asset;
    }
    return null;
  };

  // Pass 1: restore exhibits whose szFireSound string already names an existing asset.
  for (const exhibit of Object.values(exhibits)) {
    if (!exhibit || exhibit.resources?.szFireSound) continue;
    const asset = findSoundAsset(exhibit.szFireSound);
    if (asset) {
      (exhibit.resources ||= {}).szFireSound = asset;
    }
  }

  // Pass 2: assign an appropriate shared firing sound for basic bullet exhibits that lack one.
  const laserFallback = assets['zh_CN/sound/bullet/paodan_laser.mp3']?.exists
    ? assets['zh_CN/sound/bullet/paodan_laser.mp3']
    : null;
  const cannonFallback = assets['zh_CN/sound/bullet/paodan_putong.mp3']?.exists
    ? assets['zh_CN/sound/bullet/paodan_putong.mp3']
    : assets['zh_CN/sound/bullet/paodan_dapao.mp3']?.exists
      ? assets['zh_CN/sound/bullet/paodan_dapao.mp3']
      : null;

  const basicIds = new Set();
  for (const tank of Object.values(catalog.tanks || {})) {
    const basicSkillId = tank?.basicSkillId ?? tank?.nBullet;
    if (basicSkillId) basicIds.add(String(basicSkillId));
  }
  for (const skill of Object.values(catalog.skills || {})) {
    if (!skill?.iBulletEffectId) continue;
    const eid = Number(skill.iBulletEffectId);
    const idStr = String(skill.nId ?? '');
    if (basicIds.has(idStr) || Number(skill.iSType) === 1 || ENERGY_FIRE_EXHIBITS.has(eid)) {
      const exhibit = exhibits[String(eid)];
      if (!exhibit || exhibit.resources?.szFireSound) continue;
      const chosen = ENERGY_FIRE_EXHIBITS.has(eid) ? (laserFallback || cannonFallback) : cannonFallback;
      if (chosen) (exhibit.resources ||= {}).szFireSound = chosen;
    }
  }
  for (const eid of ENERGY_FIRE_EXHIBITS) {
    const exhibit = exhibits[String(eid)];
    if (exhibit && !exhibit.resources?.szFireSound) {
      const chosen = laserFallback || cannonFallback;
      if (chosen) (exhibit.resources ||= {}).szFireSound = chosen;
    }
  }
  if (exhibits['1'] && !exhibits['1'].resources?.szFireSound && cannonFallback) {
    (exhibits['1'].resources ||= {}).szFireSound = cannonFallback;
  }
  return catalog;
}

/** M6 scene cache. The native server still owns every game-state transition. */
export class M6Assets extends BattleAssets {
  constructor({catalogUrl = './m6_asset_catalog.json', maxDecodedBytes = 768 * 1024 * 1024,
    guildCatalogUrl = './m88_guild_catalog.json', pkCatalogUrl = './m89_pk_catalog.json',modeCatalogUrl='./m810_modes_catalog.json',deathCatalogUrl='./m811_death_catalog.json',pveCatalogUrl='./m81314_assets_catalog.json',tanksCatalogUrl='./m81319_tanks_catalog.json',worldBossCatalogUrl='./m81330_worldboss_catalog.json'} = {}) {
    super({catalogUrl});
    this.guildCatalogUrl = guildCatalogUrl; this.guildCatalogSha256 = null; this.guildCatalogBytes = 0;
    this.pkCatalogUrl = pkCatalogUrl; this.pkCatalogSha256 = null;
    this.modeCatalogUrl=modeCatalogUrl;this.deathCatalogUrl=deathCatalogUrl;
    this.pveCatalogUrl=pveCatalogUrl;this.pveCatalogSha256=null;
    this.tanksCatalogUrl=tanksCatalogUrl;this.tanksCatalogSha256=null;
    this.worldBossCatalogUrl=worldBossCatalogUrl;this.worldBossCatalogSha256=null;
    this.maxDecodedBytes = maxDecodedBytes;
    this.imageMeta = new Map(); this.audioTasks = new Map(); this.binaryTasks = new Map();
    this.runtimeTasks = new Map(); this.sceneGeneration = 0; this.sceneId = null;
    this.decodedBytes = 0; this.audioBytes = 0; this.peakDecodedBytes = 0;
    this.integrityChecks = 0; this.integrityFailures = 0; this.releases = 0;
    this.decodeAudio = null; this.onEvictImage = () => {};
    this.activeLogical = new Set(); this.pending = 0;
    this.pinnedUrls = new Set(); this.frameIndex = 0; this.evictions = 0;
    this.sceneAtlasPages = new Map();
    this.reservedDecodedBytes = 0; this.imageMisses = 0; this.retryAt = new Map();
    this.abortController = new AbortController();
    this.catalogSha256 = null; this.catalogBytes = 0;
  }

  async loadCatalog({refresh = false} = {}) {
    if (refresh) { this.catalogGeneration += 1; this.catalogPromise = null; }
    const generation = this.catalogGeneration;
    if (!this.catalogPromise) {
      this.catalogPromise = (async () => {
        const hasPve = Boolean(this.pveCatalogUrl);
        const hasTanks = Boolean(this.tanksCatalogUrl);
        const [
          {data: rawCatalog, sha256, bytes},
          guild,
          pk,
          modeExtra,
          deathExtra,
          pve,
          tanks,
          boss,
          localeExtra,
          skins,
          lac,
          skins34,
          skins35,
          timeFx,
          magnetoFx,
          levelLooks,
          localPveExtra,
          customBattle,
          organizedOverrides,
        ] = await Promise.all([
          fetchCatalogWithSha256(this.catalogUrl, {refresh, errorMessage: 'Không tải được danh mục tài nguyên trận.'}),
          this.guildCatalogUrl ? loadNativeGuildCatalog(this.guildCatalogUrl, {refresh}) : null,
          this.pkCatalogUrl ? loadPKCatalog(this.pkCatalogUrl, {refresh}) : null,
          this.modeCatalogUrl ? loadModeCatalog(this.modeCatalogUrl, {refresh}) : null,
          this.deathCatalogUrl ? loadDeathCatalog(this.deathCatalogUrl, {refresh}) : null,
          hasPve ? loadPveCatalog(this.pveCatalogUrl, {refresh}) : null,
          hasTanks ? loadM81319Tanks(this.tanksCatalogUrl, {refresh}) : null,
          this.worldBossCatalogUrl ? loadWorldBossCatalog(this.worldBossCatalogUrl, {refresh}) : null,
          loadM81331Locale(undefined, {refresh}),
          hasPve ? loadM81333Skins(undefined, {refresh}) : null,
          hasPve && hasTanks ? loadM81333LacSkin(undefined, {refresh}) : null,
          hasPve && hasTanks ? loadM81334Skins(undefined, {refresh}) : null,
          hasPve && hasTanks ? loadM81335Skins(undefined, {refresh}) : null,
          hasPve && hasTanks ? loadM81336TimegoddessFx(undefined, {refresh}) : null,
          hasPve && hasTanks ? loadM81336MagnetoFx(undefined, {refresh}) : null,
          hasPve && hasTanks ? loadM81338LevelLooks(undefined, {refresh}) : null,
          hasPve ? fetchCatalogJson('./m81342_local_pve_catalog.json', {refresh, errorMessage: 'Không tải được danh mục quân hỗ trợ PvE.'}) : null,
          loadCustomBattleCatalog(undefined, globalThis.fetch, {refresh}),
          loadOrganizedAssetOverrides(undefined, globalThis.fetch, {refresh}),
        ]);
        if (guild) mergeNativeGuildCatalog(rawCatalog, guild.catalog, sha256);
        if (pk) mergePKCatalog(rawCatalog, pk.catalog, sha256);
        if (modeExtra) mergeModeCatalog(rawCatalog, modeExtra, sha256);
        if (deathExtra) mergeDeathCatalog(rawCatalog, deathExtra, sha256);
        if (pve) mergePveCatalog(rawCatalog, hydrateM6Catalog(pve.catalog), sha256);
        if (tanks) mergeM81319Tanks(rawCatalog, hydrateM6Catalog(structuredClone(tanks.catalog)), sha256);
        if (boss) mergeWorldBossCatalog(rawCatalog, hydrateM6Catalog(boss.catalog), sha256);
        const catalog = hydrateM6Catalog(rawCatalog);
        mergeM81331BattleLocale(catalog, localeExtra);
        if (pve && skins) {
          await mergeM81333BattleSkins(catalog, skins.catalog, sha256, pve.sha256);
          if (tanks && lac && skins34 && skins35 && timeFx && magnetoFx && levelLooks) {
            await mergeM81333LacBattle(catalog, hydrateM6Catalog(lac.catalog), {
              'm6_asset_catalog.json': sha256, 'm81314_assets_catalog.json': pve.sha256, 'm81319_tanks_catalog.json': tanks.sha256});
            await mergeM81334Battle(catalog, hydrateM6Catalog(skins34.catalog), {
              'm6_asset_catalog.json': sha256, 'm81314_assets_catalog.json': pve.sha256, 'm81319_tanks_catalog.json': tanks.sha256,
              'm81333_skins_catalog.json': skins.sha256, 'm81333_lac_skin_catalog.json': lac.sha256});
            await mergeM81335Battle(catalog, hydrateM6Catalog(skins35.catalog), {
              'm6_asset_catalog.json': sha256, 'm81314_assets_catalog.json': pve.sha256, 'm81319_tanks_catalog.json': tanks.sha256,
              'm81333_skins_catalog.json': skins.sha256, 'm81333_lac_skin_catalog.json': lac.sha256,
              'm81334_skins_catalog.json': skins34.sha256});
            await mergeM81336TimegoddessFx(catalog, timeFx.catalog, {
              'm6_asset_catalog.json': sha256, 'm81319_tanks_catalog.json': tanks.sha256,
              'm81335_skins_catalog.json': skins35.sha256});
            await mergeM81336MagnetoFx(catalog, magnetoFx.catalog, {
              'm6_asset_catalog.json': sha256, 'm81319_tanks_catalog.json': tanks.sha256,
              'm81335_skins_catalog.json': skins35.sha256});
            await mergeM81338LevelLooksBattle(catalog, levelLooks.catalog, {
              'm6_asset_catalog.json': sha256, 'm81319_tanks_catalog.json': tanks.sha256,
              'm81335_skins_catalog.json': skins35.sha256,
              'm81336_timegoddess_fx_catalog.json': timeFx.sha256,
              'm81336_magneto_fx_catalog.json': magnetoFx.sha256});
          }
        }
        if (pve && localPveExtra) {
          mergeLocalPveSupport(catalog, localPveExtra, {
            'm6_asset_catalog.json': sha256, 'm81314_assets_catalog.json': pve.sha256});
        }
        mergeCustomBattleCatalog(catalog, customBattle);
        applyOrganizedAssetOverrides(catalog, organizedOverrides, {surface: 'battle'});
        catalog.mapPings = organizedOverrides.battleFeatures?.mapPings === true;
        if (organizedOverrides.songokuV2) catalog.songokuV2 = organizedOverrides.songokuV2;
        const kit = organizedOverrides.songokuCombat;
        if (kit && catalog.skills[kit.space]) {
          catalog.songokuCombat = kit;
          if (kit.teleport && catalog.skills[kit.teleport]) {
            catalog.skills[kit.teleport] = {
              ...catalog.skills[kit.teleport], iRange: kit.teleportRange ?? catalog.skills[kit.teleport].iRange,
              hybridTarget: true, iSelectLimit: 11, songokuV2: true,
            };
          }
          const oldSpace = catalog.skills[kit.space];
          catalog.skills[kit.space] = {
            ...oldSpace, iSType: 1, iRange: kit.stages[0].beamRange, iReadyTime: kit.chargeMs,
            iSRangeType: 1, iSRangeParam: kit.stages[0].beamWidth, songokuV2: true,
            iSkillEffectId: 0, iSkillEffectId2: 0, iChargeEffectId: 0,
          };
          catalog.skills[kit.evolution] = {
            nId: kit.evolution, iSType: 0, iCoolTime: 1000, iSkillEffectId: oldSpace.iSkillEffectId, songokuV2: true,
          };
          if (kit.burst) {
            catalog.skills[kit.burst] = {
              nId: kit.burst, iSType: 0, iCoolTime: kit.burstCooldownMs ?? 5000,
              iRange: kit.burstRadius ?? 168, iSelectRange: kit.burstRadius ?? 168,
              iSkillEffectId: 0, songokuV2: true,
            };
          }
          for (const id of kit.kiTemplates.slice(1)) catalog.skills[id] = {...catalog.skills[kit.kiTemplates[0]], nId: id};
          for (const [id, text] of Object.entries(kit.skills)) {
            if (catalog.skills[id]) Object.assign(catalog.skills[id], {szName: text.name, szDesc: text.description, szDesc2: text.description});
          }
        }
        const luffy = organizedOverrides.luffyCombat;
        if (luffy && catalog.skills[luffy.punch]) {
          catalog.luffyCombat = luffy;
          catalog.skills[luffy.gatlingHit] = {nId: luffy.gatlingHit, iSType: 0};
          if (organizedOverrides.luffyV2) catalog.luffyV2 = organizedOverrides.luffyV2;
          const dash = catalog.skills[luffy.punch];
          catalog.skills[luffy.dash] = {...dash, nId: luffy.dash, iSType: 1, iCoolTime: luffy.rushCooldown,
            iRange: luffy.stages[0].dashRange, iSelectRange: luffy.stages[0].dashRange,
            iSRangeType: 1, iSRangeParam: 0, iSkillEffectId: 0, iSkillEffectId2: 0};
          for (const id of [luffy.evolution, luffy.haki]) {
            catalog.skills[id] = {nId: id, iSType: 0, iCoolTime: id === luffy.haki ? luffy.hakiCooldown : 0};
          }
          for (const id of [...luffy.basicVariants.slice(1), ...luffy.hakiBasics]) {
            catalog.skills[id] = {...catalog.skills[luffy.basic], nId: id};
          }
          const maxChannel = Math.max(...luffy.stages.map(stage => stage.channelMs));
          const readyMoveBuffs = luffy.markers.filter((id, gear) => id && luffy.stages[gear].channelMovement > 0);
          catalog.skills[luffy.space] = {...catalog.skills[luffy.space], iReadyTime: maxChannel, readyMoveBuffs};
          for (const id of [...luffy.markers.slice(1), ...luffy.hakiMarkers, luffy.channelMarker, luffy.stun]) {
            catalog.buffs[id] = {nBuffId: id, nEffectType: id === luffy.stun ? 30 : 0};
          }
          for (const [id, copy] of Object.entries(luffy.skills)) {
            if (catalog.skills[id]) Object.assign(catalog.skills[id], {szName: copy.name, szDesc: copy.description, szDesc2: copy.description});
          }
        }
        hydrateMissingFireSounds(catalog);
        Object.defineProperty(catalog, 'm6Hydrated', {value: true});
        if (generation === this.catalogGeneration) {
          this.catalog = catalog; this.catalogSha256 = sha256; this.catalogBytes = bytes;
          this.guildCatalogSha256 = guild?.sha256 || null; this.guildCatalogBytes = guild?.bytes || 0;
          this.pkCatalogSha256 = pk?.sha256 || null;
          this.pveCatalogSha256=pve?.sha256||null;
          this.tanksCatalogSha256=tanks?.sha256||null;
          this.worldBossCatalogSha256=boss?.sha256||null;
        }
        return catalog;
      })().catch(error => { if (generation === this.catalogGeneration) this.catalogPromise = null; throw error; });
    }
    return this.catalogPromise;
  }

  async binary(asset) {
    if (!asset?.url || !/^[a-f0-9]{64}$/i.test(asset.sha256 || '')) {
      throw new Error(`Tài nguyên chưa có hash xác minh: ${asset?.logical || asset?.url || 'unknown'}.`);
    }
    const key = `${asset.url}:${asset.sha256}`;
    if (this.binaryTasks.has(key)) return this.binaryTasks.get(key);
    const signal = this.abortController.signal;
    const requestUrl = `${asset.url}${asset.url.includes('?') ? '&' : '?'}v=${asset.sha256}`;
    const task = (async () => {
      const response = await fetch(requestUrl, {cache: 'force-cache', signal});
      if (!response.ok) throw new Error(`Không tải được ${asset.logical || asset.url} (${response.status}).`);
      const data = await response.arrayBuffer();
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))]
        .map(value => value.toString(16).padStart(2, '0')).join('');
      if (hash !== asset.sha256) {
        this.integrityFailures += 1;
        this.recordMissing(asset, 'hash_mismatch');
        throw new Error(`Hash tài nguyên không khớp: ${asset.logical || asset.url}.`);
      }
      this.integrityChecks += 1;
      return data;
    })();
    this.binaryTasks.set(key, task);
    try { return await task; }
    finally { if (this.binaryTasks.get(key) === task) this.binaryTasks.delete(key); }
  }

  async loadImage(asset) {
    if (!asset?.url) throw new Error('Ảnh chưa có đường dẫn đã đối chiếu.');
    const old = this.imageMeta.get(asset.url);
    if (old && old.sha256 !== asset.sha256) this.evictImage(asset.url);
    if (this.images.has(asset.url)) return this.images.get(asset.url);
    if (this.imageTasks.has(asset.url)) return this.imageTasks.get(asset.url);
    const generation = this.sceneGeneration;
    const task = (async () => {
      this.pending += 1;
      const data = await this.binary(asset);
      if (generation !== this.sceneGeneration) throw new Error('Tài nguyên thuộc scene cũ.');
      const reservation = Math.max(0, Number(asset.width) * Number(asset.height) * 4) || 0;
      if (!this.makeRoom(reservation)) throw new Error('Chưa đủ chỗ giải mã atlas đang cần; sẽ thử lại sau khi hiệu ứng cũ kết thúc.');
      this.reservedDecodedBytes += reservation;
      const image = new Image(); image.decoding = 'async';
      const url = URL.createObjectURL(new Blob([data]));
      try {
        await new Promise((resolve, reject) => {
          image.onload = resolve;
          image.onerror = () => reject(new Error(`Không giải mã được ${asset.logical || asset.url}.`));
          image.src = url;
        });
        await image.decode();
      } finally {
        URL.revokeObjectURL(url);
        if (generation === this.sceneGeneration) this.reservedDecodedBytes = Math.max(0, this.reservedDecodedBytes - reservation);
      }
      if (generation !== this.sceneGeneration) throw new Error('Tài nguyên thuộc scene cũ.');
      const bytes = (image.naturalWidth || image.width) * (image.naturalHeight || image.height) * 4;
      if (!this.makeRoom(bytes)) {
        this.recordMissing(asset, 'decoded_memory_limit');
        throw new Error('Đội hình cần nhiều bộ nhớ ảnh hơn giới hạn hiện tại. Hãy đóng trận và tải lại.');
      }
      this.images.set(asset.url, image);
      this.imageMeta.set(asset.url, {sha256: asset.sha256, decodedBytes: bytes, bytes: data.byteLength,
        lastFrame: -1, loadedAt: performance.now()});
      this.decodedBytes += bytes; this.bytesLoaded += data.byteLength;
      this.peakDecodedBytes = Math.max(this.peakDecodedBytes, this.decodedBytes);
      return image;
    })();
    this.imageTasks.set(asset.url, task);
    try { return await task; }
    catch (error) {
      if (generation === this.sceneGeneration && error.name !== 'AbortError') this.recordMissing(asset,
        this.missing.get(asset.logical || asset.url)?.reason || 'load_or_decode_failed');
      throw error;
    } finally {
      if (generation === this.sceneGeneration) this.pending = Math.max(0, this.pending - 1);
      if (this.imageTasks.get(asset.url) === task) this.imageTasks.delete(asset.url);
    }
  }

  evictImage(url) {
    const image = this.images.get(url), meta = this.imageMeta.get(url);
    if (image) this.onEvictImage(image);
    this.decodedBytes = Math.max(0, this.decodedBytes - (meta?.decodedBytes || 0));
    this.images.delete(url); this.imageMeta.delete(url);
    if (image) this.evictions += 1;
  }

  makeRoom(bytes) {
    const candidates = [...this.imageMeta.entries()].filter(([url, meta]) =>
      !this.pinnedUrls.has(url) && (meta.lastFrame < 0 || meta.lastFrame < this.frameIndex - 1))
      .sort((a, b) => a[1].lastFrame - b[1].lastFrame || a[1].loadedAt - b[1].loadedAt);
    while (this.decodedBytes + this.reservedDecodedBytes + bytes > this.maxDecodedBytes && candidates.length) {
      this.evictImage(candidates.shift()[0]);
    }
    return this.decodedBytes + this.reservedDecodedBytes + bytes <= this.maxDecodedBytes;
  }

  beginFrame() { this.frameIndex += 1; }

  image(asset) {
    const value = super.image(asset);
    if (value) {
      const meta = this.imageMeta.get(asset.url);
      if (meta) meta.lastFrame = this.frameIndex;
    }
    return value;
  }

  requestImage(asset) {
    if (!asset?.url || this.images.has(asset.url) || this.imageTasks.has(asset.url)
        || (this.retryAt.get(asset.url) || 0) > performance.now()) return;
    this.imageMisses += 1;
    this.loadImage(asset).catch(() => { this.retryAt.set(asset.url, performance.now() + 250); });
  }

  async loadPart(part) {
    if (!part) return;
    const assets = imageAssets(this.source(part.source), part.derived || this.derived(part.source));
    for (const asset of assets) this.pinnedUrls.add(asset.url);
    await Promise.all(assets.map(asset => this.loadImage(asset)));
  }

  openingTextureUrls(selected, scene) {
    const {map} = selected, catalog = this.catalog;
    const urls = new Set([map.background.url, map.sky?.url]);
    const add = (resource, derived) => {
      for (const asset of imageAssets(this.source(resource), derived || this.derived(resource))) {
        if (this.images.has(asset.url)) urls.add(asset.url);
      }
    };
    for (const character of scene.characters) {
      const appearance = catalog.appearances[String(m81338VisualExternal(character, character.externalId))];
      for (const part of [appearance?.body, appearance?.engine, appearance?.cannon]) {
        if (part) add(part.source, part.derived);
      }
      if (appearance?.szAppearMovie) add(appearance.szAppearMovie);
    }
    for (const id of selected.manifests[0]?.typedIds?.mapNpc || []) {
      const row = map.npcTemplates?.[id] || catalog.mapNPCs?.[id];
      for (const resource of [row?.resources?.szImageFile, row?.resources?.szImageFileGun]) {
        if (resource) add(resource);
      }
    }
    return [...urls].filter(Boolean);
  }

  async loadAudio(resource) {
    const source = this.source(resource);
    if (this.audio.has(source.url)) return this.audio.get(source.url);
    if (this.audioTasks.has(source.url)) return this.audioTasks.get(source.url);
    const generation = this.sceneGeneration;
    const task = (async () => {
      const encoded = await this.binary(source);
      const buffer = this.decodeAudio ? await this.decodeAudio(encoded) : encoded;
      if (generation !== this.sceneGeneration) return null;
      this.audio.set(source.url, buffer);
      this.audioBytes += buffer.numberOfChannels ? buffer.length * buffer.numberOfChannels * 4 : encoded.byteLength;
      return buffer;
    })();
    this.audioTasks.set(source.url, task);
    try { return await task; }
    finally { if (this.audioTasks.get(source.url) === task) this.audioTasks.delete(source.url); }
  }

  async loadResource(resource, required = false, {scenePreload = false} = {}) {
    if (!resource) return;
    const source = this.source(resource);
    if (source?.exists && (/\.swf$/i.test(source.url || '')
        || (['m81335-atlas-metadata','m81338-atlas-metadata'].includes(source.category) && /\.json$/i.test(source.url || '')))) {
      const descriptor = this.derived(resource);
      if (scenePreload) {
        for (const asset of imageAssets(source, descriptor)) this.sceneAtlasPages.set(asset.url, asset);
      }
      // Resolve the first page now. Scene preparation handles the rest after
      // the required map, vehicle, interface and halo images have reserved memory.
      const first = (descriptor?.layers || [descriptor]).filter(Boolean)
        .map(layer => layer.frames?.[0]?.asset || layer.asset || layer.assets?.[0] || layer.pages?.[0]).filter(Boolean);
      if (!first.length) return super.loadResource(resource, required);
      const loaded = await Promise.allSettled(first.map(asset => this.loadImage(asset)));
      const failed = loaded.find((result, index) =>
        result.status === 'rejected' && required && this.pinnedUrls.has(first[index].url));
      if (failed) throw failed.reason;
      return;
    }
    if (source?.exists && /\.(mp3|ogg|wav)$/i.test(source.url || '')) {
      try { return await this.loadAudio(source); }
      catch (error) {
        this.recordMissing(source, error.name === 'EncodingError' ? 'audio_decode_failed' : 'audio_load_failed');
        if (required) throw error;
        return;
      }
    }
    return super.loadResource(resource, required);
  }

  async loadLogicalResources(logicals, {strict = true, scenePreload = false} = {}) {
    const generation = this.sceneGeneration;
    const resources = [...new Set(logicals)].map(name => this.catalog.assets[name]).filter(Boolean);
    const queue = resources.slice();
    await Promise.all(Array.from({length: Math.min(8, queue.length)}, async () => {
      while (queue.length && generation === this.sceneGeneration) {
        const resource = queue.shift(); this.activeLogical.add(resource.logical);
        // The four resources absent from the original source stay classified
        // and visible in diagnostics. They are never silently substituted.
        await this.loadResource(resource, strict && resource.exists, {scenePreload});
      }
    }));
  }

  async prepareSceneAtlasPages(streamedUrls = new Set()) {
    const generation = this.sceneGeneration;
    const urls = [], decode = [], download = [];
    // Leave one eighth of the decoded budget for late summons or an active
    // page streamed by a long portrait.
    let remaining = Math.max(0, Math.floor(this.maxDecodedBytes * .875)
      - this.decodedBytes - this.reservedDecodedBytes);
    for (const asset of this.sceneAtlasPages.values()) {
      if (this.images.has(asset.url)) {
        if (!streamedUrls.has(asset.url)) urls.push(asset.url);
        continue;
      }
      const bytes = Number(asset.width) * Number(asset.height) * 4;
      if (!streamedUrls.has(asset.url) && bytes > 0 && bytes <= remaining) {
        remaining -= bytes;
        decode.push(asset);
        this.pinnedUrls.add(asset.url);
      } else {
        download.push(asset);
      }
    }
    this.sceneAtlasPages.clear();
    let downloaded = 0;
    const queue = [...decode.map(asset => ({asset, image: true})), ...download.map(asset => ({asset, image: false}))];
    await Promise.all(Array.from({length: Math.min(4, queue.length)}, async () => {
      while (queue.length && generation === this.sceneGeneration) {
        const {asset, image} = queue.shift();
        try {
          if (image) {
            await this.loadImage(asset);
            urls.push(asset.url);
          } else {
            await this.binary(asset);
            downloaded++;
          }
        } catch (error) {
          if (generation !== this.sceneGeneration || error.name === 'AbortError') return;
          if (image) this.pinnedUrls.delete(asset.url);
          this.recordMissing(asset, this.missing.get(asset.logical || asset.url)?.reason || 'effect_preload_failed');
        }
      }
    }));
    if (generation !== this.sceneGeneration) throw new DOMException('Đợt tải trận đã thay đổi.','AbortError');
    return {urls, downloaded};
  }

  async prepareScene(scene, accountId) {
    const begun = performance.now();
    // A release drops decoded images, buffers and GPU textures; the browser's
    // hash-versioned HTTP cache can still serve identical verified bytes.
    this.releaseScene(); this.sceneId = scene.sceneId; this.missing.clear();
    const catalog = await this.loadCatalog();
    const selected = sceneDependencies(catalog, scene, accountId);
    if (!selected.supported) return {...selected, catalog};
    this.pinnedUrls.add(selected.map.background.url);
    const criticalLoads = [this.loadResource(selected.map.background, true)];
    if (selected.map.sky) {
      this.pinnedUrls.add(selected.map.sky.url);
      criticalLoads.push(this.loadResource(selected.map.sky, true));
    }
    for (const character of scene.characters) {
      const appearance = catalog.appearances[String(m81338VisualExternal(character, character.externalId))];
      for (const part of [appearance?.body, appearance?.engine, appearance?.cannon]) {
        if (part) criticalLoads.push(this.loadPart(part));
      }
    }
    const hasSongoku = catalog.songokuV2 && scene.characters.some(actor => Number(actor.tankId) === catalog.songokuCombat?.tankId);
    if (hasSongoku) {
      // The four phases share one atlas. Decode it before the first short windup.
      const sources = new Map(Object.values(catalog.songokuV2.beam).map(({source}) => [source.url, source]));
      for (const source of sources.values()) criticalLoads.push(this.loadResource(source, false, {scenePreload: true}));
      for (const aura of catalog.songokuV2.auras) this.sceneAtlasPages.set(aura.source.url, aura.source);
    }
    await Promise.all(criticalLoads);
    if (catalog.luffyV2 && scene.characters.some(actor => Number(actor.tankId) === catalog.luffyCombat?.tankId)) {
      const [base, ...gears] = catalog.luffyV2.forms;
      const warm = [base.e1_dash, base.e2_punch, base.haki_activation,
        ...gears.map(form => form.e2_punch)];
      for (const form of catalog.luffyV2.forms) {
        for (const [role,item] of Object.entries(form)) {
          if (!role.endsWith('space_gatling') && item?.source?.url) this.sceneAtlasPages.set(item.source.url, item.source);
        }
      }
      await Promise.all([...warm.map(item => this.loadResource(item.source)),
        ...gears.flatMap(form => [this.loadPart(form.body), this.loadPart(form.cannon)])]);
    }
    for (const manifest of selected.manifests) {
      for (const missing of manifest.missing || []) {
        if (missing.logical) this.recordMissing(missing.logical, missing.reason);
      }
    }
    const logicals = selected.manifests.flatMap(item => item.logicalResources || []);
    for (const character of scene.characters) {
      const appearance = catalog.appearances?.[String(m81338VisualExternal(character, character.externalId))];
      const cannonEx = catalog.exhibits?.[String(appearance?.cannon?.raw?.iReuseA || 1)];
      if (cannonEx?.resources?.szFireSound?.logical) logicals.push(cannonEx.resources.szFireSound.logical);
      const tankRow = catalog.tanks?.[String(character.tankId)];
      const basicSkill = tankRow?.basicSkillId != null ? catalog.skills?.[String(tankRow.basicSkillId)] : null;
      const basicEx = basicSkill?.iBulletEffectId ? catalog.exhibits?.[String(basicSkill.iBulletEffectId)] : null;
      if (basicEx?.resources?.szFireSound?.logical) logicals.push(basicEx.resources.szFireSound.logical);
    }
    if (catalog.songokuCombat && scene.characters.some(c => Number(c.tankId) === catalog.songokuCombat.tankId)) {
      for (const sfx of ['zh_CN/sound/bullet/paodan_laser.mp3', 'zh_CN/sound/bullet/leishedapao_xuli.mp3', 'zh_CN/sound/bullet/leishedapao_fashe.mp3']) {
        if (catalog.assets?.[sfx]?.exists) logicals.push(sfx);
      }
    }
    const luffy = catalog.luffyCombat;
    if (luffy && catalog.assets?.[luffy.punchSound]?.exists
        && scene.characters.some(character => Number(character.tankId) === luffy.tankId)) {
      logicals.push(luffy.punchSound);
    }
    const targetShapeKeys = new Set(['select_arrow', 'select_circle', 'select_rect', 'select_vertical_dir']);
    const objectiveMapIds = new Set([7, 9, 10, 12, 14, 37, 50, 70, 169, 170]);
    const mapId = Number(scene.mapId);
    const isObjective = objectiveMapIds.has(mapId);
    const isDeath = isDeathMap(mapId);
    for (const [key, row] of Object.entries(catalog.modePresentation?.resources || {})) {
      if (!row?.logical) continue;
      if (targetShapeKeys.has(key)) { logicals.push(row.logical); continue; }
      const isFlagOrBase = key.startsWith('flag_') || key.startsWith('capture_') || key.startsWith('small_');
      if (isFlagOrBase) {
        if (isObjective) logicals.push(row.logical);
      } else if (isDeath) {
        logicals.push(row.logical);
      }
    }
    await this.loadLogicalResources(logicals, {scenePreload: true});
    this.loadDurationMs = performance.now() - begun;
    return {supported: true, map: selected.map, catalog, sceneId: scene.sceneId,
      skillIds: [...new Set(selected.manifests.flatMap(manifest => manifest.typedIds?.skill || []))],
      graphicsWarmUrls:[...this.images.keys()],
      graphicsPriorityUrls:this.openingTextureUrls(selected, scene),
      message: 'Đã tải tài nguyên của bản đồ và đội hình; đang nhận snapshot trận.'};
  }

  ensureRuntime(kind, id) {
    const key = `${kind}:${id}`, manifest = this.catalog?.dependencyManifests?.runtime?.[kind]?.[String(id)];
    if (!manifest) return Promise.resolve(false);
    if (this.runtimeTasks.has(key)) return this.runtimeTasks.get(key);
    const task = this.loadLogicalResources(manifest.logicalResources || [], {strict: false})
      .then(() => true).catch(error => { this.recordMissing(key, error.message); return false; });
    this.runtimeTasks.set(key, task);
    return task;
  }

  preparePacket(packet) {
    if (!this.catalog || this.sceneId == null) return;
    const tasks = [], ensure = (kind, id) => { if (id != null) tasks.push(this.ensureRuntime(kind, id)); };
    if (packet.type === 'skillChanged' || packet.type === 'skillCooldown') ensure('skill', packet.skill?.skillId);
    if (packet.type === 'sceneSelf') for (const skill of packet.skills || []) ensure('skill', skill.skillId);
    if (packet.type === 'buffAdd') {
      ensure('buff', packet.buff?.templateId);
      const kit = this.catalog.luffyCombat, art = this.catalog.luffyV2;
      const gear = art ? kit.markers.indexOf(packet.buff?.templateId) : -1;
      if (gear > 0) for (const [role, item] of Object.entries(art.forms[gear])) {
        if (!role.endsWith('space_gatling')) this.requestImage(item.source);
      }
      const tier = art ? kit.hakiMarkers.indexOf(packet.buff?.templateId) : -1;
      if (tier >= 0) for (const [role, item] of Object.entries(art.forms[tier])) {
        if (role.startsWith('haki_') && role !== 'haki_space_gatling') this.requestImage(item.source);
      }
    }
    if (packet.type === 'sceneObjectAdd') {
      const object = packet.object, kind = ({3: 'mapNpc', 4: 'scene', 5: 'npc'})[object?.objectId >>> 26];
      if (kind) ensure(kind, object.templateId);
      for (const buff of object?.buffs || []) ensure('buff', buff.templateId);
    }
    if (packet.type === 'sceneUpdate') {
      for (const skill of packet.skills || []) ensure('skill', skill.skillId);
      for (const bullet of packet.fires || []) ensure('skill', bullet.templateId);
    }
    return Promise.all(tasks);
  }

  releaseScene() {
    this.sceneGeneration += 1; this.sceneId = null;
    this.abortController.abort(); this.abortController = new AbortController();
    for (const url of this.images.keys()) this.evictImage(url);
    this.imageTasks.clear(); this.audioTasks.clear(); this.binaryTasks.clear(); this.runtimeTasks.clear();
    this.audio.clear(); this.audioBytes = 0; this.bytesLoaded = 0; this.activeLogical.clear();
    this.sceneAtlasPages.clear();
    this.reservedDecodedBytes = 0; this.pending = 0;
    this.pinnedUrls.clear(); this.retryAt.clear(); this.frameIndex = 0;
    this.releases += 1;
  }

  stats() {
    return {...super.stats(), decodedImageBytes: this.decodedBytes, decodedAudioBytes: this.audioBytes,
      maxDecodedImageBytes: this.maxDecodedBytes, peakDecodedImageBytes: this.peakDecodedBytes,
      integrityChecks: this.integrityChecks, integrityFailures: this.integrityFailures,
      catalogSha256: this.catalogSha256, catalogBytes: this.catalogBytes,
      guildCatalogSha256: this.guildCatalogSha256, guildCatalogBytes: this.guildCatalogBytes,
      pkCatalogSha256: this.pkCatalogSha256,
      pveCatalogSha256: this.pveCatalogSha256,
      tanksCatalogSha256: this.tanksCatalogSha256,
      sceneId: this.sceneId, sceneGeneration: this.sceneGeneration,
      activeLogicalResources: this.activeLogical.size, pending: this.pending, releases: this.releases,
      cacheEvictions: this.evictions, pageRequests: this.imageMisses,
      reservedDecodedBytes: this.reservedDecodedBytes, pinnedImages: this.pinnedUrls.size};
  }
}

export {imageAssets};
