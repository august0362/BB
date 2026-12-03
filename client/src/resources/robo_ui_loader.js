import {M6Assets} from './battle_catalog_loader.js';
import {fetchCatalogJson, fetchCatalogWithSha256} from './catalog_cache.ts';
import {isBattleMap as isPKMap} from '../gameplay/game_modes.js';
import {loadPveCatalog} from './loaders/pve_companion_assets.js';
import {loadM81319Tanks,mergeM81319Hud} from './loaders/tanks.js';
import {hydrateM6Catalog,imageAssets} from './battle_catalog_loader.js';
import {loadPvePresentation,mergePveHud} from './loaders/pve_presentation.js';
import {isPveMap} from '../network/codecs/pve_companion_protocol.js';
import {loadM81328Icons,mergeM81328Hud} from './loaders/extra_icons.js';
import {loadWorldBossCatalog,mergeWorldBossHud} from './loaders/world_boss_assets.js';
import {isWorldBossScene} from '../network/codecs/world_boss_protocol.js';
import {loadM81331Locale,mergeM81331HudLocale} from './loaders/locale.js';
import {loadM81333LacSkin,mergeM81333LacHud} from './loaders/lac_skin.js';
import {loadM81334Skins,mergeM81334Hud} from './loaders/skin_pack_2.js';
import {loadM81335Skins,mergeM81335Hud} from './loaders/skin_pack_3.js';
import {loadM81338LevelLooks,mergeM81338LevelLooksHud,m81338VisualExternal} from './loaders/level_looks.js';
import {loadOrganizedAssetOverrides,applyOrganizedAssetOverrides} from './loaders/custom_tanks.js';

const LEGACY_HIT_LOGICAL = 'zh_CN/sound/tank/hitbody.mp3';
const NATIVE_HIT_LOGICAL = 'zh_CN/sound/death/hitbody.mp3';

// M7 adds original Flash presentation dependencies for Robo only. M6's
// source catalog, native server, map geometry and gameplay remain unchanged.
export class M7Assets extends M6Assets {
  constructor(options = {}) {
    super(options);
    this.roboCatalog = null; this.roboCatalogTask = null;
    this.roboCatalogSha256 = null; this.roboCatalogBytes = 0;
    this.roboActive = false;
    this.roboLazyPages = new Set(); this.roboCssUrls = new Map(); this.roboPageUsedAt = new Map();
    this.roboHudFramePages = null;
    this.roboExtensionTask = null; this.roboExtensionHashes = {};
    this.roboNativeHitSound = null;
    this.pveBossCatalogTask = null;
  }

  source(resource) {
    const source = super.source(resource);
    const logical = typeof source === 'string' ? source : source?.logical ?? source?.assetRef;
    if (this.roboActive && this.roboNativeHitSound && logical === LEGACY_HIT_LOGICAL)
      return this.roboNativeHitSound.asset;
    return source;
  }

  async prepareNativeHitSound(binding, generation = this.sceneGeneration) {
    if (generation !== this.sceneGeneration) throw new Error('Âm thanh thuộc trận trước đã đóng.');
    this.roboNativeHitSound = null;
    const asset = {...binding?.asset};
    if (binding?.replacesLogical !== LEGACY_HIT_LOGICAL || asset.logical !== NATIVE_HIT_LOGICAL
        || asset.url !== `/rez/${NATIVE_HIT_LOGICAL}` || asset.exists !== true
        || !/^[a-f0-9]{64}$/.test(asset.sha256 || '') || !(asset.bytes > 0))
      throw new Error('Đường dẫn âm trúng đạn chưa khớp source gốc.');
    try {
      if (typeof this.decodeAudio !== 'function')
        throw new DOMException('Chưa có bộ giải mã âm thanh.', 'EncodingError');
      // The inherited catalog remains immutable. Only publish this binding
      // after the native /sound/death/ bytes pass SHA verification and decode.
      // An older URL-only audio cache is not proof of this descriptor's hash.
      const previous = this.audio.get(asset.url);
      if (previous) {
        const bytes = previous.numberOfChannels ? previous.length * previous.numberOfChannels * 4
          : previous.byteLength || 0;
        this.audioBytes = Math.max(0, this.audioBytes - bytes);
        this.audio.delete(asset.url);
      }
      const encoded = await this.binary(asset);
      if (generation !== this.sceneGeneration) throw new Error('Âm thanh thuộc trận trước đã đóng.');
      if (encoded.byteLength !== asset.bytes) throw new Error('Kích thước âm trúng đạn không khớp source.');
      const buffer = await this.decodeAudio(encoded);
      if (generation !== this.sceneGeneration) throw new Error('Âm thanh thuộc trận trước đã đóng.');
      if (!buffer || typeof buffer.getChannelData !== 'function' || !(buffer.numberOfChannels > 0)
          || !(buffer.length > 0) || !(buffer.duration > 0))
        throw new DOMException('Âm trúng đạn chưa giải mã thành AudioBuffer.', 'EncodingError');
      this.audio.set(asset.url, buffer);
      this.audioBytes += buffer.length * buffer.numberOfChannels * 4;
      this.roboNativeHitSound = Object.freeze({replacesLogical: LEGACY_HIT_LOGICAL,
        asset: Object.freeze(asset)});
      this.activeLogical.add(asset.logical);
      this.missing.delete(LEGACY_HIT_LOGICAL);
      this.missing.delete(asset.logical);
      return this.roboNativeHitSound;
    } catch (error) {
      if (generation === this.sceneGeneration && error.name !== 'AbortError') this.recordMissing(asset,
        this.missing.get(asset.logical)?.reason || (error.name === 'EncodingError'
          ? 'audio_decode_failed' : 'audio_load_failed'));
      throw error;
    }
  }

  async loadRoboExtensions() {
    if (!this.roboExtensionTask) this.roboExtensionTask = (async () => {
      const files = ['m71_kill_banner_catalog.json', 'm71_skill_name_catalog.json',
        'm72_status_catalog.json', 'm72_buff_texts.json'];
      const values = await Promise.all(files.map(async file => {
        const {data, sha256} = await fetchCatalogWithSha256(`./${file}`, {
          errorMessage: 'Không tải được phần hiển thị bổ sung cho Robo.'});
        this.roboExtensionHashes[file] = sha256;
        return data;
      }));
      return {killBannerCatalog: values[0], skillNameCatalog: values[1],
        statusCatalog: values[2], buffTextCatalog: values[3]};
    })().catch(error => { this.roboExtensionTask = null; throw error; });
    return this.roboExtensionTask;
  }

  async loadRoboCatalog() {
    if (!this.roboCatalogTask) this.roboCatalogTask = (async () => {
      const [
        baseRobo,
        extra,
        tanks,
        icons,
        boss,
        localeExtra,
        lac,
        skins34,
        skins35,
        levelLooks,
        organizedOverrides,
      ] = await Promise.all([
        fetchCatalogWithSha256('./m7_robo_ui_catalog.json', {
          errorMessage: 'Không tải được tài nguyên giao diện Robo.'}),
        loadPveCatalog().then(async pve => ({pve, presentation: await loadPvePresentation(pve.sha256)})),
        loadM81319Tanks(),
        loadM81328Icons(),
        loadWorldBossCatalog(),
        loadM81331Locale(),
        loadM81333LacSkin(),
        loadM81334Skins(),
        loadM81335Skins(),
        loadM81338LevelLooks(),
        loadOrganizedAssetOverrides(undefined, globalThis.fetch),
      ]);
      this.roboCatalogSha256 = baseRobo.sha256;
      this.roboCatalogBytes = baseRobo.bytes;
      this.roboCatalog = baseRobo.data;
      const pve = extra.pve;
      const presentation = extra.presentation;
      mergePveHud(this.roboCatalog, hydrateM6Catalog(pve.catalog), presentation.catalog);
      mergeM81319Hud(this.roboCatalog, hydrateM6Catalog(tanks.catalog), pve.catalog.source.m6CatalogSha256);
      mergeM81328Hud(this.roboCatalog, icons.catalog, pve.catalog.source.m6CatalogSha256);
      mergeWorldBossHud(this.roboCatalog, hydrateM6Catalog(boss.catalog), pve.catalog.source.m6CatalogSha256);
      mergeM81331HudLocale(this.roboCatalog, localeExtra);
      await mergeM81333LacHud(this.roboCatalog, hydrateM6Catalog(lac.catalog), {
        'm7_robo_ui_catalog.json': this.roboCatalogSha256, 'm81314_assets_catalog.json': pve.sha256, 'm81319_tanks_catalog.json': tanks.sha256});
      await mergeM81334Hud(this.roboCatalog, hydrateM6Catalog(skins34.catalog), {
        'm7_robo_ui_catalog.json': this.roboCatalogSha256, 'm81314_assets_catalog.json': pve.sha256,
        'm81319_tanks_catalog.json': tanks.sha256, 'm81333_lac_skin_catalog.json': lac.sha256});
      await mergeM81335Hud(this.roboCatalog, hydrateM6Catalog(skins35.catalog), {
        'm7_robo_ui_catalog.json': this.roboCatalogSha256, 'm81314_assets_catalog.json': pve.sha256,
        'm81319_tanks_catalog.json': tanks.sha256, 'm81333_lac_skin_catalog.json': lac.sha256,
        'm81334_skins_catalog.json': skins34.sha256});
      await mergeM81338LevelLooksHud(this.roboCatalog, levelLooks.catalog, {
        'm7_robo_ui_catalog.json': this.roboCatalogSha256, 'm81319_tanks_catalog.json': tanks.sha256,
        'm81335_skins_catalog.json': skins35.sha256});
      applyOrganizedAssetOverrides(this.roboCatalog, organizedOverrides, {surface: 'hud'});
      const inspected = new WeakSet();
      const inspect = value => {
        if (!value || typeof value !== 'object' || inspected.has(value)) return;
        inspected.add(value);
        if (value.lazyPages) for (const page of value.pages || []) this.roboLazyPages.add(page.url);
        for (const [key, child] of Object.entries(value)) if (key !== 'frames' && child && typeof child === 'object') inspect(child);
      };
      inspect(this.roboCatalog.effects);
      inspect(this.roboCatalog.portraits);
      return this.roboCatalog;
    })().catch(error => { this.roboCatalogTask = null; throw error; });
    return this.roboCatalogTask;
  }

  async loadRoboImages(value, {pin = false, scenePreload = false} = {}) {
    const images = new Map(), seen = new WeakSet();
    const visit = item => {
      if (!item || typeof item !== 'object' || seen.has(item)) return;
      seen.add(item);
      if (typeof item.url === 'string' && /\.(png|jpe?g|webp)$/i.test(item.url)
          && /^[a-f0-9]{64}$/i.test(item.sha256 || '')) images.set(item.url, item);
      if (item.lazyPages) {
        // Keep the encoded pages in the HTTP cache. The HUD manages which
        // pages of a long portrait stay decoded during play.
        if (scenePreload) for (const page of item.pages || []) this.sceneAtlasPages.set(page.url, page);
        visit(item.pages?.[0] || item.asset);
        return;
      }
      for (const [key, child] of Object.entries(item)) {
        if (key !== 'frames' && child && typeof child === 'object') visit(child);
      }
    };
    visit(value);
    const queue = [...images.values()];
    await Promise.all(Array.from({length: Math.min(8, queue.length)}, async () => {
      while (queue.length) {
        const asset = queue.shift();
        if (pin && !this.roboLazyPages.has(asset.url)) this.pinnedUrls.add(asset.url);
        await this.loadImage(asset);
      }
    }));
  }

  async loadImage(asset) {
    if (!this.roboLazyPages?.has(asset?.url)) return super.loadImage(asset);
    const old = this.imageMeta.get(asset.url);
    if (old && old.sha256 !== asset.sha256) this.evictImage(asset.url);
    if (this.images.has(asset.url)) return this.images.get(asset.url);
    if (this.imageTasks.has(asset.url)) return this.imageTasks.get(asset.url);
    const generation = this.sceneGeneration;
    const task = (async () => {
      this.pending += 1;
      const data = await this.binary(asset);
      if (generation !== this.sceneGeneration) throw new Error('Chân dung thuộc trận trước đã đóng.');
      const reservation = Number(asset.width) * Number(asset.height) * 4;
      if (!(reservation > 0) || !this.makeRoom(reservation)) throw new Error('Chưa đủ bộ nhớ trang chân dung; sẽ thử lại.');
      this.reservedDecodedBytes += reservation;
      let reserved = true;
      let url = null;
      try {
        url = URL.createObjectURL(new Blob([data], {type: 'image/png'}));
        const image = new Image(); image.decoding = 'async';
        await new Promise((resolve, reject) => {
          image.onload = resolve; image.onerror = () => reject(new Error(`Không giải mã được ${asset.logical || asset.url}.`));
          image.src = url;
        });
        await image.decode();
        if (generation !== this.sceneGeneration) throw new Error('Chân dung thuộc trận trước đã đóng.');
        const decoded = image.naturalWidth * image.naturalHeight * 4;
        this.reservedDecodedBytes = Math.max(0, this.reservedDecodedBytes - reservation);
        reserved = false;
        if (!this.makeRoom(decoded)) throw new Error('Chưa đủ bộ nhớ trang chân dung; sẽ thử lại.');
        this.images.set(asset.url, image); this.roboCssUrls.set(asset.url, url);
        this.imageMeta.set(asset.url, {sha256: asset.sha256, decodedBytes: decoded, bytes: data.byteLength,
          lastFrame: this.frameIndex, loadedAt: performance.now()});
        this.roboPageUsedAt.set(asset.url, performance.now());
        this.decodedBytes += decoded; this.bytesLoaded += data.byteLength;
        this.peakDecodedBytes = Math.max(this.peakDecodedBytes, this.decodedBytes);
        this.missing.delete(asset.logical || asset.url);
        // Retain this verified blob URL for CSS as well. Both consumers use
        // the identical decoded resource; no second unverified URL fetch.
        return image;
      } catch (error) {
        if (url) URL.revokeObjectURL(url);
        throw error;
      } finally {
        if (reserved && generation === this.sceneGeneration) this.reservedDecodedBytes = Math.max(0,
          this.reservedDecodedBytes - reservation);
      }
    })();
    this.imageTasks.set(asset.url, task);
    try { return await task; }
    catch (error) {
      if (generation === this.sceneGeneration && error.name !== 'AbortError') this.recordMissing(asset, error.message);
      throw error;
    } finally {
      if (generation === this.sceneGeneration) this.pending = Math.max(0, this.pending - 1);
      if (this.imageTasks.get(asset.url) === task) this.imageTasks.delete(asset.url);
    }
  }

  resolveRoboFrameAsset(asset) {
    if (!asset?.url) return false;
    if (!this.roboLazyPages.has(asset.url)) return true;
    this.roboHudFramePages?.add(asset.url);
    const old = this.imageMeta.get(asset.url);
    if (old && old.sha256 !== asset.sha256) this.evictImage(asset.url);
    const now = performance.now();
    this.roboPageUsedAt.set(asset.url, now);
    const image = this.image(asset);
    if (!image) this.requestImage(asset);
    // Multiple HUD instances can show the same portrait at different phases.
    // Retain their actual current/prefetch pages, not an arbitrary global two.
    if (!this.roboHudFramePages)
      for (const [url, usedAt] of this.roboPageUsedAt) if (now - usedAt > 1500) this.evictImage(url);
    return image ? this.roboCssUrls.get(asset.url) || false : false;
  }

  beginRoboHudFrame() { this.roboHudFramePages = new Set(); }

  endRoboHudFrame() {
    const pages = this.roboHudFramePages; this.roboHudFramePages = null;
    if (!pages) return;
    // All HUD instances have now named their actual current and next page.
    // Revoke pages no instance uses after its DOM has moved to the new page.
    for (const url of this.roboCssUrls.keys()) if (!pages.has(url)) this.evictImage(url);
  }

  evictImage(url) {
    const blob = this.roboCssUrls?.get(url);
    if (blob) URL.revokeObjectURL(blob);
    this.roboCssUrls?.delete(url); this.roboPageUsedAt?.delete(url);
    super.evictImage(url);
  }

  async prepareScene(scene, accountId) {
    this.roboActive = false;
    const isPk = isPKMap(scene.mapId);
    const roboPreloadTask = isPk ? Promise.all([this.loadRoboCatalog(), this.loadRoboExtensions()]) : null;
    const prepared = await super.prepareScene(scene, accountId);
    if (!prepared.supported || !isPk) return prepared;
    const generation = this.sceneGeneration;
    const [catalog, extensions] = await roboPreloadTask;
    const maps = {...catalog.maps,...prepared.catalog.pkPresentation?.maps,...prepared.catalog.modePresentation?.maps,
      ...prepared.catalog.pvePresentation?.maps,...prepared.catalog.worldBossPresentation?.maps};
    const map = maps[String(scene.mapId)];
    if (!map?.minimap) throw new Error('Thiếu minimap gốc của bản đồ PK.');
    const roster = new Set((scene.characters || []).map(character => character.tankId));
    const nameResources = Object.values(extensions.skillNameCatalog.skills || {})
      .filter(binding => binding.tankIds?.some(id => roster.has(id)))
      .map(binding => extensions.skillNameCatalog.resources[binding.logical]);
    const portraits = (scene.characters || []).map(character => catalog.portraits?.[String(m81338VisualExternal(character,character.externalId))])
      .filter(Boolean);
    const portraitAnimations = portraits.map(row => row.animation || catalog.effects?.[row.effect]).filter(Boolean);
    const mapId = Number(scene.mapId);
    const showModeGauges = [7, 9, 10, 12, 14, 37, 50, 70, 169, 170].includes(mapId);
    const isPveOrBoss = (Number(scene.roomType) === 4 && isPveMap(scene.mapId)) || isWorldBossScene(scene);
    const hasM81319 = [10000094, 10000097, 10000113].some(id => roster.has(id));
    const openingWorldEffects = ['self_tank_arrow', 'self_mark', 'life_green', 'life_yellow', 'life_red', 'life_blue', 'life_warn'];
    const worldImages = openingWorldEffects.flatMap(name => {
      const effect = catalog.effects?.[name];
      return imageAssets(effect, effect);
    });
    const worldAssets = [map.airMarker, map.minimap, ...worldImages,
      ...['img_mp_bg.png', 'img_mp_bar.png'].map(name => catalog.assets?.[`zh_CN/gui_summer/controls/gameplay/${name}`]),
      ...nameResources.flatMap(row => imageAssets(row, row?.derived || row))].filter(Boolean);
    await Promise.all([
      this.loadRoboImages({
        bitmaps: catalog.bitmaps,
        namedBitmaps: catalog.namedBitmaps,
        effects: Object.fromEntries(Object.entries(catalog.effects || {}).filter(([name]) =>
          !name.startsWith('zh_CN/avatar/') && (showModeGauges || !name.startsWith('m8134_')))),
        map,
        worldAssets,
        portraits,
        portraitAnimations,
        skillIcons: prepared.skillIds.map(id => catalog.skills?.[String(id)]).filter(Boolean),
        resources: catalog.resources,
        ...(isPveOrBoss ? {supplementIcons: catalog.pveSupplementIcons} : {}),
        ...(hasM81319 ? {tanksSupplementIcons: catalog.m81319SupplementIcons} : {}),
        auditedNativeIcons: catalog.m81328SupplementIcons,
        ...(isWorldBossScene(scene) ? {worldBossIcons: catalog.m81330SupplementIcons} : {}),
        microHeads: (scene.characters || []).map(character =>
          prepared.catalog.tanks?.[String(character.tankId)]?.hudIcon).filter(Boolean),
      }, {pin: true, scenePreload: true}),
      this.loadRoboImages({
        banner: extensions.killBannerCatalog.bitmaps,
        nameResources,
        speedTrail: extensions.statusCatalog.speedTrail,
      }, {pin: true}),
      this.prepareNativeHitSound(extensions.statusCatalog.nativeHitSound, generation),
    ]);
    let pveBossCatalog = null;
    if (isPveOrBoss) {
      if (!this.pveBossCatalogTask) this.pveBossCatalogTask = (async () => {
        const value = await fetchCatalogJson('./m81315_pve_hud_catalog.json', {
          errorMessage: 'Không tải được thanh HP boss PvE gốc.'});
        if (value.schemaVersion !== 1 || value.scope !== 'native-solo-pve-boss-hud'
          || value.bossBar?.frames?.length !== 100 || value.bossBar.width !== 458
          || value.bossBar.height !== 33 || value.source?.swf?.sha256 !==
            'c01969c0c558bba3f9d1794e0ab1243ae493fe26dc027423fb4b0ec99917aafd')
          throw new Error('Thanh HP boss PvE không khớp nguồn đã kiểm.');
        return value;
      })().catch(error => { this.pveBossCatalogTask = null; throw error; });
      pveBossCatalog = await this.pveBossCatalogTask;
      if (generation !== this.sceneGeneration) throw new Error('Giao diện thuộc trận trước đã đóng.');
      await this.loadRoboImages(pveBossCatalog.bossBar, {pin: true});
    }
    if (generation !== this.sceneGeneration) throw new Error('Giao diện thuộc trận trước đã đóng.');
    this.roboActive = true;
    const graphicsWarmUrls = [...new Set([...(prepared.graphicsWarmUrls || []),
      ...worldAssets.map(asset => asset.url), ...(pveBossCatalog?.bossBar.assets || []).map(asset => asset.url)])];
    const graphicsPriorityUrls = [...(prepared.graphicsPriorityUrls || []), ...worldAssets.map(asset => asset.url)];
    return {...prepared, graphicsWarmUrls, graphicsPriorityUrls, roboHudCatalog: {...catalog, maps, localizedText: {
      ...catalog.localizedText, ...extensions.buffTextCatalog.localizedText}}, pveBossCatalog, ...extensions};
  }

  preparePacket(packet) {
    const nativeTask = super.preparePacket(packet);
    if (!this.roboActive || !this.roboCatalog) return nativeTask;
    const ids = new Set();
    if (['skillChanged', 'skillCooldown'].includes(packet.type)) ids.add(packet.skill?.skillId);
    if (packet.type === 'sceneSelf') for (const skill of packet.skills || []) ids.add(skill.skillId);
    const icons = [...ids].map(id => this.roboCatalog.skills?.[String(id)]).filter(Boolean);
    return Promise.all([nativeTask, this.loadRoboImages(icons).catch(error => {
      this.recordMissing('M7:skill-icons', error.message);
    })]);
  }

  stats() {
    return {...super.stats(), roboCatalogSha256: this.roboCatalogSha256,
      roboCatalogBytes: this.roboCatalogBytes, roboActive: this.roboActive,
      roboExtensionHashes: {...this.roboExtensionHashes},
      roboNativeHitSound: this.roboNativeHitSound ? {
        logical: this.roboNativeHitSound.asset.logical, sha256: this.roboNativeHitSound.asset.sha256,
        bytes: this.roboNativeHitSound.asset.bytes} : null,
      roboResidentPortraitPages: this.roboCssUrls.size};
  }

  releaseScene() {
    this.roboActive = false;
    this.roboNativeHitSound = null;
    super.releaseScene();
    this.roboCssUrls?.clear(); this.roboPageUsedAt?.clear();
    this.roboHudFramePages = null;
  }
}
