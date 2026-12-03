/**
 * Shared Tank Studio renderer & effect inspector built on top of M8BattleAssets
 * and existing client sprite/effect sequence utilities (no duplicate engine).
 */
import {
  NORMAL_TICK_MS,
  bulletExhibit,
  exhibitLifecycle,
  resourceSequence,
} from '../../rendering/battle_effects.js';
import { M8BattleAssets } from '../../resources/ui_asset_registry.js';
import { nativeCannonFrame } from '../../rendering/battle_timeline.js';
import { nativeSequenceAdditive } from '../../rendering/visual_fixes.js';
import { resolveAssetUrl } from '../../core/runtime_paths.ts';

const radians = (deg) => (deg * Math.PI) / 180;

export function buildPngSheetFromMeta(asset) {
  if (!asset?.url || !asset?.animationMeta || !Array.isArray(asset.animationMeta.frames)) {
    return null;
  }
  const meta = asset.animationMeta;
  const ticks = Number(meta.animation?.ticksPerFrame) || 1;
  const nominal = Number(meta.animation?.nominalTickMs) || NORMAL_TICK_MS;
  return {
    asset: {
      url: resolveAssetUrl(asset.url),
      sha256: asset.sha256,
      bytes: asset.bytes,
      width: asset.width,
      height: asset.height,
      logical: asset.logical,
      exists: true,
    },
    source: {
      url: resolveAssetUrl(asset.url),
      sha256: asset.sha256,
      bytes: asset.bytes,
      width: asset.width,
      height: asset.height,
      logical: asset.logical,
      exists: true,
    },
    frames: meta.frames.map((f) => ({ ...f })),
    frameMs: nominal * ticks,
    directionLayout: meta.directionLayout || null,
    animation: meta.animation || null,
  };
}

export class StudioAssetHost {
  constructor() {
    this.assets = new M8BattleAssets();
    // Pre-mark sceneGeneration so M8BattleAssets.loadImage accepts lazy requests without throwing stale scene errors.
    this.assets.sceneGeneration = 1;
    this.catalog = null;
    this.catalogPromise = null;
    this.extraImages = new Map();
    this.extraTasks = new Map();
    this.requestedResources = new Set();
    this.failedUrls = new Set();
    this._persistentPinnedUrls = new Set();
    this._partCache = new Map();
    this._seqCache = new Map();
    this.audioPools = new Map();
  }

  beginFrame() {
    this.assets.beginFrame?.();
  }

  pinPersistentUrl(url) {
    if (!url) return;
    this._persistentPinnedUrls.add(url);
    this.assets.pinnedUrls?.add(url);
  }

  clearTankCaches() {
    this._partCache.clear();
    this._seqCache.clear();
  }

  async ensureCatalog({ refresh = false } = {}) {
    if (this.catalog && !refresh) return this.catalog;
    if (!this.catalogPromise || refresh) {
      this.catalogPromise = this.assets
        .loadCatalog({ refresh })
        .then((cat) => {
          this.catalog = cat;
          return cat;
        })
        .catch((err) => {
          this.catalogPromise = null;
          throw err;
        });
    }
    return this.catalogPromise;
  }

  getCachedImage(asset) {
    if (!asset?.url) return null;
    const url = resolveAssetUrl(asset.url);
    if (this.assets.images.has(asset.url)) {
      return this.assets.image(asset) || this.assets.images.get(asset.url);
    }
    if (this.assets.images.has(url)) {
      const img = this.assets.images.get(url);
      const meta = this.assets.imageMeta?.get(url);
      if (meta) meta.lastFrame = this.assets.frameIndex;
      return img;
    }
    return this.extraImages.get(resolvedKey(url)) || null;
  }

  requestImage(asset) {
    if (!asset?.url) return null;
    const url = resolveAssetUrl(asset.url);
    if (this.failedUrls.has(url)) return null;
    const cached = this.getCachedImage(asset);
    if (cached) return cached;

    if (asset.sha256 && /^[a-f0-9]{64}$/i.test(asset.sha256) && (url.startsWith('/') || asset.url.startsWith('./'))) {
      const normalized = { ...asset, url, exists: true };
      this.assets.loadImage(normalized).catch(() => {
        this.failedUrls.add(url);
        return null;
      });
      return null;
    }

    if (this.extraTasks.has(url)) return null;
    const task = new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        this.extraImages.set(resolvedKey(url), img);
        resolve(img);
      };
      img.onerror = () => {
        this.failedUrls.add(url);
        this.extraTasks.delete(url);
        resolve(null);
      };
      img.src = url;
    });
    this.extraTasks.set(url, task);
    return null;
  }

  ensureResourceLoaded(resource) {
    if (!resource) return;
    const source = this.assets.source(resource);
    if (!source) return;
    const key = source.logical || source.url;
    if (!key || this.requestedResources.has(key)) return;
    this.requestedResources.add(key);
    this.assets.loadResource(resource).catch(() => null);
  }

  playSound(resource, volume = 0.55) {
    if (!resource || typeof Audio === 'undefined') return;
    const source = this.assets.source(resource);
    if (!source?.url || !/\.(mp3|ogg|wav)$/i.test(source.url)) return;
    const url = resolveAssetUrl(source.url);
    try {
      let base = this.audioPools.get(url);
      if (!base) {
        base = new Audio(url);
        base.preload = 'auto';
        this.audioPools.set(url, base);
      }
      const inst = base.paused ? base : base.cloneNode();
      inst.volume = Math.max(0, Math.min(1, volume));
      inst.currentTime = 0;
      const playPromise = inst.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => null);
      }
    } catch {
      // Ignore autoplay / unsupported audio errors in headless environments.
    }
  }

  async preloadTankAppearance(externalId, detail) {
    this.clearTankCaches();
    if (this.assets.pinnedUrls) {
      this.assets.pinnedUrls.clear();
      for (const u of this._persistentPinnedUrls) {
        this.assets.pinnedUrls.add(u);
      }
    }
    const cat = await this.ensureCatalog().catch(() => null);
    const app = cat?.appearances?.[String(externalId)];
    if (app) {
      for (const part of [app.body, app.cannon, app.engine]) {
        if (!part) continue;
        this.assets.loadPart(part).catch(() => null);
      }
      const cannonExId = app.cannon?.raw?.iReuseA || 1;
      const cannonEx = cat?.exhibits?.[String(cannonExId)];
      if (cannonEx?.resources) {
        this.ensureResourceLoaded(cannonEx.resources.szBulletImage);
        this.ensureResourceLoaded(cannonEx.resources.szFireEffectSwf);
        this.ensureResourceLoaded(cannonEx.resources.szExplodeFileName);
      }
    } else if (detail?.assets) {
      // Custom M11 packages lack catalog appearances; preload only body & cannon sheets.
      for (const item of detail.assets) {
        if (item.mediaKind === 'image' && item.group === 'body_cannon') {
          this.requestImage(item);
        }
      }
    }
    this.preloadTankSkillExhibits(cat, detail);
  }

  preloadTankSkillExhibits(cat, detail) {
    if (!cat || !detail?.skills) return;
    const activeSlots = new Set(['basic', 'e', 'space', 'r']);
    for (const sk of detail.skills) {
      const skKey = String(sk.slotKey || sk.slot || '').toLowerCase();
      if (!activeSlots.has(skKey)) continue;
      const srow = cat.skills?.[String(sk.skillId)];
      if (!srow) continue;
      for (const eid of [srow.iChargeEffectId, srow.iSkillEffectId, srow.iSkillEffectId2, srow.iBulletEffectId]) {
        if (!eid) continue;
        const ex = cat.exhibits?.[String(eid)];
        if (!ex?.resources) continue;
        if (ex.resources.szBulletImage) this.ensureResourceLoaded(ex.resources.szBulletImage);
        if (ex.resources.szFireEffectSwf) this.ensureResourceLoaded(ex.resources.szFireEffectSwf);
        if (ex.resources.szExplodeFileName) this.ensureResourceLoaded(ex.resources.szExplodeFileName);
      }
    }
  }
}

function resolvedKey(url) {
  return String(url || '');
}

const _backdropCache = { key: '', canvas: null };

function paintBackdropRaw(ctx, width, height, mode) {
  ctx.clearRect(0, 0, width, height);
  if (mode === 'transparent') {
    const cell = 16;
    for (let y = 0; y < height; y += cell) {
      for (let x = 0; x < width; x += cell) {
        ctx.fillStyle = ((x / cell + y / cell) & 1) === 0 ? '#18202c' : '#10161f';
        ctx.fillRect(x, y, cell, cell);
      }
    }
    return;
  }
  ctx.fillStyle = mode === 'neutral' ? '#17202b' : '#090e14';
  ctx.fillRect(0, 0, width, height);
  const cx = width / 2;
  const cy = height / 2;
  const rad = Math.max(width, height) * 0.45;
  const glow = ctx.createRadialGradient(cx, cy, 4, cx, cy, rad);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.08)');
  glow.addColorStop(0.6, 'rgba(56, 189, 248, 0.025)');
  glow.addColorStop(1, 'rgba(9, 14, 20, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  if (mode === 'grid') {
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    const step = 32;
    for (let x = 0; x <= width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.moveTo(0, cy);
    ctx.lineTo(width, cy);
    ctx.stroke();
  }
}

export function drawBackdrop(ctx, width, height, mode = 'grid') {
  if (typeof document === 'undefined') {
    paintBackdropRaw(ctx, width, height, mode);
    return;
  }
  const key = `${width}x${height}:${mode}`;
  if (_backdropCache.key !== key || !_backdropCache.canvas) {
    const off = _backdropCache.canvas || document.createElement('canvas');
    off.width = width;
    off.height = height;
    const octx = off.getContext('2d');
    if (octx) {
      paintBackdropRaw(octx, width, height, mode);
      _backdropCache.key = key;
      _backdropCache.canvas = off;
    } else {
      paintBackdropRaw(ctx, width, height, mode);
      return;
    }
  }
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(_backdropCache.canvas, 0, 0);
}

export function drawFrame2D(ctx, host, asset, frame, cx, cy, rotation = 0, zoom = 1, alpha = 1, placement = null, additive = false) {
  if (!asset || !frame || frame.empty) return false;
  const drawW = frame.drawWidth ?? frame.w;
  const drawH = frame.drawHeight ?? frame.h;
  if (!(drawW > 0) || !(drawH > 0)) return false;
  const img = host.getCachedImage(asset);
  if (!img) {
    host.requestImage(asset);
    return false;
  }
  ctx.save();
  ctx.globalAlpha = alpha;
  if (additive) ctx.globalCompositeOperation = 'lighter';
  ctx.translate(cx, cy);
  ctx.scale(zoom, zoom);
  if (placement) {
    ctx.translate(placement.x || 0, placement.y || 0);
    if (rotation) ctx.rotate(rotation);
    if (placement.preserveMatrix) {
      const { a = 1, b = 0, c = 0, d = 1 } = placement;
      ctx.transform(a, b, c, d, 0, 0);
    } else {
      const sx = Math.hypot(placement.a ?? 1, placement.b ?? 0);
      const det = (placement.a ?? 1) * (placement.d ?? 1) - (placement.b ?? 0) * (placement.c ?? 0);
      const sy = Math.hypot(placement.c ?? 0, placement.d ?? 1) * (det < 0 ? -1 : 1);
      ctx.scale(sx, sy);
    }
  } else if (rotation) {
    ctx.rotate(rotation);
  }
  if ([0x42, 0x43].includes(frame.sourceFillType)) {
    ctx.imageSmoothingEnabled = false;
  }
  const ox = frame.offsetX || 0;
  const oy = frame.offsetY || 0;
  ctx.drawImage(img, frame.sx || 0, frame.sy || 0, frame.w, frame.h, ox, oy, drawW, drawH);
  ctx.restore();
  return true;
}

/** Draw one frame from a derived/catalog/sprite sequence matching battle_view drawSequence. */
export function drawSequence2D(ctx, host, sequence, frameIndex, cx, cy, rotation = 0, zoom = 1, alpha = 1, { autoCenter = false, prefetchAhead = 4 } = {}) {
  if (!sequence?.frames?.length) return { drawn: false, box: null };
  const idx = ((frameIndex % sequence.frames.length) + sequence.frames.length) % sequence.frames.length;
  let frame = sequence.frames[idx];
  if (!frame) return { drawn: false, box: null };

  // Pre-warm upcoming atlas pages cleanly.
  if (prefetchAhead > 0 && sequence.derived?.mode !== 'distance-frames') {
    for (let aheadIdx = 1; aheadIdx <= prefetchAhead; aheadIdx += 1) {
      const nextFrame = sequence.frames[(idx + aheadIdx) % sequence.frames.length];
      if (!nextFrame) continue;
      const nextAsset = nextFrame.asset || (nextFrame.assetIndex != null ? sequence.assets?.[nextFrame.assetIndex] : null) || sequence.asset;
      if (nextAsset) host.requestImage(nextAsset);
    }
  }

  const additive = nativeSequenceAdditive(sequence);

  if (frame.nativeLayers) {
    let ox = 0;
    let oy = 0;
    if (autoCenter && sequence.derived) {
      const offset = sequence.derived.autoCenterOffset;
      const rect = sequence.derived.originalStageRect;
      if (offset) {
        ox = offset.x ?? offset[0] ?? 0;
        oy = offset.y ?? offset[1] ?? 0;
      } else if (rect) {
        if (rect[2] - rect[0] > 1) ox = Math.floor(-(rect[2] - rect[0]) / 2);
        if (rect[3] - rect[1] > 1) oy = Math.floor(-(rect[3] - rect[1]) / 2);
      }
    }
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    let anyDrawn = false;
    for (const layer of frame.nativeLayers) {
      if (layer.empty || layer.nativeAlpha === 0) continue;
      const matrix = layer.nativeAffineMatrix || { a: 1, b: 0, c: 0, d: 1, x: 0, y: 0 };
      const tx = ox + matrix.x;
      const ty = oy + matrix.y;
      const placement = {
        a: matrix.a,
        b: matrix.b,
        c: matrix.c,
        d: matrix.d,
        x: cos * tx - sin * ty,
        y: sin * tx + cos * ty,
        preserveMatrix: true,
      };
      const asset = layer.asset || (layer.assetIndex != null ? sequence.assets?.[layer.assetIndex] : null) || sequence.asset;
      const ok = drawFrame2D(ctx, host, asset, layer, cx, cy, rotation, zoom, alpha * (layer.nativeAlpha ?? 1), placement, additive);
      if (ok) anyDrawn = true;
    }
    return { drawn: anyDrawn, box: { w: 120, h: 120, ox: -60, oy: -60 } };
  }

  const affine = frame.nativeAffineMatrix;
  if (sequence.derived?.mode === 'm81335-static-affine' && frame.empty === true) {
    return { drawn: false, box: null };
  }

  let offsetX = 0;
  let offsetY = 0;
  if (autoCenter && sequence.derived) {
    const offset = sequence.derived.autoCenterOffset;
    if (offset) {
      offsetX = offset.x ?? offset[0] ?? 0;
      offsetY = offset.y ?? offset[1] ?? 0;
    } else {
      const rect = sequence.derived.originalStageRect;
      const width = rect ? rect[2] - rect[0] : 1;
      const height = rect ? rect[3] - rect[1] : 1;
      if (width > 1) offsetX = Math.floor(-width / 2);
      if (height > 1) offsetY = Math.floor(-height / 2);
    }
    if (!affine) {
      frame = { ...frame, offsetX: (frame.offsetX || 0) + offsetX, offsetY: (frame.offsetY || 0) + offsetY };
    }
  }

  let placement = null;
  if (affine) {
    const cos = Math.cos(rotation);
    const sin = Math.sin(rotation);
    const tx = offsetX + affine.x;
    const ty = offsetY + affine.y;
    placement = {
      a: affine.a,
      b: affine.b,
      c: affine.c,
      d: affine.d,
      x: cos * tx - sin * ty,
      y: sin * tx + cos * ty,
      preserveMatrix: true,
    };
  }

  const asset = frame.asset || (frame.assetIndex != null ? sequence.assets?.[frame.assetIndex] : null) || sequence.asset;
  const drawn = drawFrame2D(ctx, host, asset, frame, cx, cy, rotation, zoom, alpha, placement, additive);
  return {
    drawn,
    box: {
      w: frame.drawWidth ?? frame.w ?? 0,
      h: frame.drawHeight ?? frame.h ?? 0,
      ox: frame.offsetX || 0,
      oy: frame.offsetY || 0,
    },
  };
}

export function drawTankPart(ctx, host, part, cx, cy, angleDeg, nowMs, {
  moving = false,
  fireAgeMs = null,
  zoom = 1,
  alpha = 1,
} = {}) {
  if (!part) return { drawn: false, w: 0, h: 0, frameIndex: 0 };
  const rotRad = radians(angleDeg);

  if (part.format === 'png-sheet') {
    const animation = part.animation || {};
    const layout = part.directionLayout || {};
    let index = 0;
    let residual = rotRad;
    if (layout.mode === 'eight-groups') {
      const group = ((Math.round(angleDeg / 45) % 8) + 8) % 8;
      const count = layout.framesPerDirection || 1;
      const tickMs = (animation.nominalTickMs || NORMAL_TICK_MS) * (animation.ticksPerFrame || 1);
      const frame = moving || animation.idleAnimated
        ? Math.floor(nowMs / tickMs) % count
        : 0;
      index = group * count + frame;
      residual = rotRad - Math.round(rotRad / (Math.PI / 4)) * (Math.PI / 4);
    } else if (part.kind === 'cannon' && fireAgeMs != null && fireAgeMs >= 0) {
      const seq = animation.fireFrames || [0];
      const tickMs = (animation.nominalTickMs || NORMAL_TICK_MS) * (animation.ticksPerFrame || 1);
      const f = Math.floor(fireAgeMs / tickMs);
      index = f < seq.length ? seq[f] : (animation.idleFrame || 0);
    } else if (animation.idleAnimated && part.frames?.length) {
      const tickMs = (animation.nominalTickMs || NORMAL_TICK_MS) * (animation.ticksPerFrame || 1);
      index = Math.floor(nowMs / tickMs) % part.frames.length;
    }
    if (Number(layout.fixedAngle)) residual = radians(layout.fixedAngle);
    const frame = part.frames?.[index];
    if (!frame) return { drawn: false, w: 0, h: 0, frameIndex: index };
    const asset = part.atlasFrames
      ? frame.asset || part.derived?.assets?.[frame.assetIndex]
      : part.source;
    const drawn = drawFrame2D(ctx, host, asset, frame, cx, cy, residual, zoom, alpha);
    return { drawn, w: frame.w || 0, h: frame.h || 0, frameIndex: index, ox: frame.offsetX || 0, oy: frame.offsetY || 0 };
  }

  const derived = part.derived;
  if (!derived) return { drawn: false, w: 0, h: 0, frameIndex: 0 };

  if (derived.mode === 'm81335-cannon-clips') {
    const tickMs = (derived.timing?.nominalTickMs || NORMAL_TICK_MS) * (derived.animation?.ticksPerFrame || 1);
    const fIdx = fireAgeMs == null ? -1 : Math.floor(fireAgeMs / tickMs);
    const firing = fIdx >= 0 && fIdx < (derived.clips?.fire?.frames?.length || 0);
    const clip = firing ? derived.clips.fire : derived.clips.idle;
    const phase = firing ? fIdx : Math.floor(nowMs / tickMs) % Math.max(1, clip.frames.length);
    const idx = clip.frames[phase];
    const frame = derived.frames?.[idx];
    const asset = frame?.asset || derived.assets?.[frame?.assetIndex] || derived.asset;
    const drawn = drawFrame2D(ctx, host, asset, frame, cx, cy, rotRad, zoom, alpha, clip.placement);
    return { drawn, w: frame?.w || 0, h: frame?.h || 0, frameIndex: idx };
  }

  const layers = derived.layers?.length ? derived.layers : [{ ...derived, name: part.kind }];
  let maxW = 0;
  let maxH = 0;
  let anyDrawn = false;
  let chosenIdx = 0;
  for (const layer of layers) {
    const anim = layer.animation || derived.animation || part.animation || {};
    const frameMs = (derived.timing?.nominalTickMs || NORMAL_TICK_MS) * (anim.ticksPerFrame || 1);
    const frames = layer.frames || derived.frames || [];
    if (!frames.length) continue;
    let index = 0;
    if (part.kind === 'cannon' && anim.idleFrames?.length) {
      index = nativeCannonFrame(anim, nowMs, fireAgeMs, frameMs);
    } else if (anim.idleAnimated !== false || moving || part.kind === 'cannon') {
      index = Math.floor(nowMs / frameMs) % frames.length;
    }
    const frame = frames[index];
    const asset = frame?.asset || (frame?.assetIndex != null ? layer.assets?.[frame.assetIndex] || derived.assets?.[frame.assetIndex] : null) || layer.asset || derived.asset;
    const drawn = drawFrame2D(ctx, host, asset, frame, cx, cy, rotRad, zoom, alpha, layer.placement);
    if (drawn) anyDrawn = true;
    maxW = Math.max(maxW, frame?.w || 0);
    maxH = Math.max(maxH, frame?.h || 0);
    chosenIdx = index;
  }
  return { drawn: anyDrawn, w: maxW, h: maxH, frameIndex: chosenIdx };
}

/** Resolve appearance part descriptors from catalog or fallback custom/organized assets. */
export function resolveAppearanceParts(catalog, detail, externalId, host = null) {
  const extKey = String(externalId || detail?.appearances?.default || '');
  const cacheKey = `${extKey}:${detail?.tank?.slug || ''}:${Boolean(catalog)}`;
  if (host?._partCache?.has(cacheKey)) {
    return host._partCache.get(cacheKey);
  }
  const catApp = catalog?.appearances?.[extKey];
  if (catApp?.body || catApp?.cannon) {
    const out = { body: catApp.body || null, cannon: catApp.cannon || null, source: 'catalog' };
    host?._partCache?.set(cacheKey, out);
    return out;
  }
  const assets = detail?.assets || [];
  let bodyAsset = null;
  let cannonAsset = null;
  for (const item of assets) {
    if (item.mediaKind !== 'image') continue;
    if (item.semanticKey === 'body.default' || item.semanticKey === 'body' || (item.associatedAppearance === extKey && item.semanticKey.endsWith('.body'))) {
      bodyAsset = item;
    }
    if (item.semanticKey === 'body.cannon' || item.semanticKey === 'cannon' || (item.associatedAppearance === extKey && item.semanticKey.endsWith('.cannon'))) {
      cannonAsset = item;
    }
  }
  const makePart = (item, kind) => {
    if (!item?.url || !item.width || !item.height) return null;
    const url = resolveAssetUrl(item.url);
    const meta = item.animationMeta || {};
    const gridW = meta.grid?.width || 200;
    const gridH = meta.grid?.height || 200;
    const cols = Math.max(1, Math.floor(item.width / gridW));
    const rows = kind === 'body' ? Math.max(1, Math.floor(item.height / gridH)) : 1;
    const frames = [];
    if (Array.isArray(meta.frames) && meta.frames.length) {
      for (const f of meta.frames) frames.push({ ...f });
    } else {
      for (let r = 0; r < rows; r += 1) {
        for (let c = 0; c < cols; c += 1) {
          frames.push({
            sx: c * gridW,
            sy: r * gridH,
            w: gridW,
            h: gridH,
            offsetX: -Math.trunc(gridW / 2),
            offsetY: -Math.trunc(gridH / 2),
          });
        }
      }
    }
    return {
      kind,
      format: 'png-sheet',
      source: { url, sha256: item.sha256, bytes: item.bytes, width: item.width, height: item.height, logical: item.logical, exists: true },
      directionLayout: meta.directionLayout || (kind === 'body' ? { mode: 'eight-groups', groups: 8, framesPerDirection: cols } : { mode: 'rotate', framesPerDirection: cols }),
      animation: meta.animation || { ticksPerFrame: 2, nominalTickMs: NORMAL_TICK_MS },
      frames,
    };
  };
  const out = {
    body: makePart(bodyAsset, 'body'),
    cannon: makePart(cannonAsset, 'cannon'),
    source: 'manifest',
  };
  host?._partCache?.set(cacheKey, out);
  return out;
}

function resolveCatalogSequence(host, catalog, resource, { kind = 'movie', exhibit = null, preload = true } = {}) {
  if (!resource || !catalog) return null;
  const store = host?.assets || {
    source: (r) => (r?.logical && catalog?.assets?.[r.logical]) || r,
    derived: (r) => r?.derived || (r?.logical && catalog?.assets?.[r.logical]?.derived) || null,
    recordMissing: () => {},
  };
  if (preload) host?.ensureResourceLoaded?.(resource);
  return resourceSequence(store, resource, { kind, exhibit });
}

export function resolveProjectileSequence(host, catalog, bulletTemplateId, casterExternalId) {
  if (!catalog) return null;
  const cacheKey = `proj:${bulletTemplateId}:${casterExternalId || ''}`;
  if (host?._seqCache?.has(cacheKey)) return host._seqCache.get(cacheKey);
  let exhibit = bulletExhibit(catalog, { templateId: bulletTemplateId, casterExternalId });
  if (!exhibit?.resources?.szBulletImage) {
    const skill = catalog.skills?.[String(bulletTemplateId)];
    const exId = skill?.iBulletEffectId;
    if (exId) exhibit = catalog.exhibits?.[String(exId)] || null;
  }
  const res = exhibit?.resources?.szBulletImage;
  if (!res) {
    host?._seqCache?.set(cacheKey, null);
    return null;
  }
  const sequence = resolveCatalogSequence(host, catalog, res, { kind: 'bullet', exhibit });
  const out = sequence ? { sequence, exhibit, lifecycle: exhibitLifecycle(exhibit) } : null;
  host?._seqCache?.set(cacheKey, out);
  return out;
}

export function resolveExhibitSequence(host, catalog, exhibitId, field = 'szFireEffectSwf', kind = 'movie') {
  if (!catalog || !exhibitId) return null;
  const cacheKey = `ex:${exhibitId}:${field}:${kind}`;
  if (host?._seqCache?.has(cacheKey)) return host._seqCache.get(cacheKey);
  const exhibit = catalog.exhibits?.[String(exhibitId)];
  const res = exhibit?.resources?.[field];
  if (!res) {
    host?._seqCache?.set(cacheKey, null);
    return null;
  }
  const sequence = resolveCatalogSequence(host, catalog, res, { kind, exhibit });
  const out = sequence ? { sequence, exhibit, lifecycle: exhibitLifecycle(exhibit) } : null;
  host?._seqCache?.set(cacheKey, out);
  return out;
}

export function resolveBuffSequence(host, catalog, buffTemplateId) {
  if (!catalog || !buffTemplateId) return null;
  const cacheKey = `buff:${buffTemplateId}`;
  if (host?._seqCache?.has(cacheKey)) return host._seqCache.get(cacheKey);
  const row = catalog.buffs?.[String(buffTemplateId)];
  const res = row?.resources?.szBuffSwf;
  if (!res) {
    host?._seqCache?.set(cacheKey, null);
    return null;
  }
  const sequence = resolveCatalogSequence(host, catalog, res, { kind: 'movie' });
  const out = sequence ? { sequence, row } : null;
  host?._seqCache?.set(cacheKey, out);
  return out;
}

function classifyEffectCategory(group, semanticKey, filename) {
  const g = String(group || '').toLowerCase();
  const s = String(semanticKey || '').toLowerCase();
  const f = String(filename || '').toLowerCase();
  if (g === 'buffs' || g === 'appearances' || s.includes('transform') || s.includes('buff')) return 'buffs';
  if (f.includes('bullet') || s.includes('projectile') || g === 'projectiles') return 'projectiles';
  return 'skills';
}

/** Build inspectable Animation & Effect entries automatically for any selected tank. */
export function buildTankEffectItems(detail, catalog, externalId, host = null) {
  const items = [];
  const seenKeys = new Set();
  const seenLogicals = new Set();
  const pushItem = (entry) => {
    if (!entry?.id || seenKeys.has(entry.id)) return;
    seenKeys.add(entry.id);
    if (entry.asset?.logical) seenLogicals.add(entry.asset.logical);
    items.push(entry);
  };

  const parts = resolveAppearanceParts(catalog, detail, externalId);
  if (parts.body) {
    pushItem({
      id: `part:body:${externalId}`,
      label: `[Body] Tank Movement & Idle (${externalId})`,
      category: 'body',
      filterGroup: 'body',
      kind: 'part',
      part: parts.body,
      supported: true,
      note: `Format: ${parts.body.format} · Layout: ${parts.body.directionLayout?.mode || 'derived'}`,
    });
  }
  if (parts.cannon) {
    pushItem({
      id: `part:cannon:${externalId}`,
      label: `[Cannon] Fire & Idle Strip (${externalId})`,
      category: 'cannon',
      filterGroup: 'body',
      kind: 'part',
      part: parts.cannon,
      supported: true,
      note: `Format: ${parts.cannon.format} · Layout: ${parts.cannon.directionLayout?.mode || 'rotate'}`,
    });
  }

  for (const item of detail?.assets || []) {
    if (item.mediaKind === 'audio') {
      pushItem({
        id: `audio:${item.semanticKey}`,
        label: `[Audio] ${item.filename} (${item.semanticKey})`,
        category: 'audio',
        filterGroup: 'audio',
        kind: 'audio',
        url: resolveAssetUrl(item.url),
        asset: item,
        supported: Boolean(item.url),
        note: `Relative: ${item.relativePath}`,
      });
      continue;
    }
    if (item.mediaKind !== 'image') continue;
    if (['body_cannon', 'portraits'].includes(item.group) && !item.semanticKey.includes('effect')) continue;

    let seq = null;
    const catRes = item.logical && catalog?.assets?.[item.logical] ? catalog.assets[item.logical] : null;
    if (catRes) {
      const targetParts = String(item.runtimeTarget || '').split(':');
      const exId = targetParts[0] === 'exhibit' ? targetParts[1] : null;
      const exRow = exId ? catalog?.exhibits?.[exId] : null;
      const seqKind = item.category === 'projectiles' || item.filename.includes('bullet')
        ? 'bullet'
        : item.filename.includes('explode') || item.filename.includes('impact')
          ? 'explode'
          : 'movie';
      seq = resolveCatalogSequence(host, catalog, catRes, { kind: seqKind, exhibit: exRow, preload: false });
    }

    if (!seq) {
      seq = buildPngSheetFromMeta(item);
    }
    if (!seq && item.url && item.width && item.height) {
      const cols = item.semanticKey === 'explode' ? 2 : 1;
      const fw = Math.max(1, Math.floor(item.width / cols));
      seq = {
        asset: { url: resolveAssetUrl(item.url), sha256: item.sha256, bytes: item.bytes, width: item.width, height: item.height, logical: item.logical, exists: true },
        source: { url: resolveAssetUrl(item.url), sha256: item.sha256, bytes: item.bytes, width: item.width, height: item.height, logical: item.logical, exists: true },
        frames: Array.from({ length: cols }, (_, idx) => ({
          sx: idx * fw,
          sy: 0,
          w: fw,
          h: item.height,
          offsetX: -Math.trunc(fw / 2),
          offsetY: -Math.trunc(item.height / 2),
        })),
        frameMs: NORMAL_TICK_MS,
      };
    }

    const filterGroup = classifyEffectCategory(item.group, item.semanticKey, item.filename);
    const titleName = item.displayName || item.filename;
    pushItem({
      id: `asset:${item.semanticKey}`,
      label: `[${item.group}] ${titleName} (${item.filename})`,
      category: item.group,
      filterGroup,
      kind: 'sequence',
      autoCenter: filterGroup === 'buffs',
      sequence: seq,
      asset: item,
      supported: Boolean(seq && seq.frames?.length),
      note: seq
        ? `${seq.frames.length} frame(s) · ${Math.round(seq.frameMs || NORMAL_TICK_MS)} ms/frame · ${item.width || '?'}x${item.height || '?'}`
        : `Unsupported / unconverted SWF or missing metadata (${item.logical || item.filename})`,
    });
  }

  // Also include converted catalog skill exhibits & buff effects linked from skills if not already in manifest items.
  if (catalog && detail?.skills) {
    for (const sk of detail.skills) {
      const srow = catalog.skills?.[String(sk.skillId)];
      if (!srow) continue;
      const refs = [
        [srow.iChargeEffectId, 'szFireEffectSwf', 'movie', 'skills', 'Charge'],
        [srow.iSkillEffectId, 'szFireEffectSwf', 'movie', 'skills', 'Cast FX'],
        [srow.iSkillEffectId, 'szExplodeFileName', 'explode', 'skills', 'Impact'],
        [srow.iSkillEffectId2, 'szFireEffectSwf', 'movie', 'skills', 'Follow-up FX'],
        [srow.iSkillEffectId2, 'szExplodeFileName', 'explode', 'skills', 'Follow-up Impact'],
        [srow.iBulletEffectId, 'szBulletImage', 'bullet', 'projectiles', 'Projectile'],
        [srow.iBulletEffectId, 'szExplodeFileName', 'explode', 'projectiles', 'Bullet Impact'],
      ];
      for (const [eid, field, seqKind, filterGroup, roleLabel] of refs) {
        if (!eid) continue;
        const ex = catalog.exhibits?.[String(eid)];
        const res = ex?.resources?.[field];
        if (!res?.logical || seenLogicals.has(res.logical)) continue;
        const seq = resolveCatalogSequence(host, catalog, res, { kind: seqKind, exhibit: ex, preload: false });
        if (!seq?.frames?.length) continue;
        seenLogicals.add(res.logical);
        pushItem({
          id: `skill:${sk.skillId}:${eid}:${field}`,
          label: `[${sk.slotKey?.toUpperCase() || 'SKILL'} · ${roleLabel}] ${sk.name} (Ex ${eid})`,
          category: 'skills',
          filterGroup,
          kind: 'sequence',
          autoCenter: false,
          sequence: seq,
          asset: { logical: res.logical },
          skillId: sk.skillId,
          supported: true,
          note: `${seq.frames.length} frame(s) · ${Math.round(seq.frameMs || NORMAL_TICK_MS)} ms/frame · ${res.logical}`,
        });
      }
    }
  }

  for (const unres of detail?.unresolved || []) {
    pushItem({
      id: `unresolved:${unres.semanticKey || unres.logical || items.length}`,
      label: `[Missing] ${unres.semanticKey || unres.logical || 'Resource'}`,
      category: 'missing',
      filterGroup: 'skills',
      kind: 'missing',
      supported: false,
      note: `Unresolved resource: ${unres.reason || 'missing upstream'}`,
    });
  }

  return items;
}

export function effectTotalFrames(item) {
  if (!item || !item.supported) return 0;
  if (item.kind === 'sequence') return item.sequence?.frames?.length || 0;
  if (item.kind === 'part') {
    if (item.part.format === 'png-sheet') return item.part.frames?.length || 0;
    const layers = item.part.derived?.layers?.length ? item.part.derived.layers : [item.part.derived];
    return layers[0]?.frames?.length || 0;
  }
  return 0;
}

export function renderEffectStage(ctx, host, w, h, item, frameIndex, {
  backdrop = 'grid',
  zoom = 1.5,
  showPivot = true,
  showBbox = false,
  showTankUnder = false,
  tankParts = null,
  bodyAngle = 0,
  cannonAngle = 0,
  nowMs = 0,
} = {}) {
  drawBackdrop(ctx, w, h, backdrop);
  const cx = w / 2;
  const cy = h / 2;
  let lastBox = null;

  if (showTankUnder && item?.kind === 'sequence' && (tankParts?.body || tankParts?.cannon)) {
    if (tankParts.body) drawTankPart(ctx, host, tankParts.body, cx, cy, bodyAngle, nowMs, { zoom, alpha: 0.92 });
    if (tankParts.cannon) drawTankPart(ctx, host, tankParts.cannon, cx, cy, cannonAngle, nowMs, { zoom, alpha: 0.92 });
  }

  if (item?.supported && item.kind === 'sequence' && item.sequence?.frames?.length) {
    const res = drawSequence2D(ctx, host, item.sequence, frameIndex, cx, cy, 0, zoom, 1, {
      autoCenter: item.autoCenter !== false,
    });
    lastBox = res.box;
  } else if (item?.supported && item.kind === 'part') {
    const part = item.part;
    if (part.format === 'png-sheet' && part.frames?.length) {
      const idx = ((frameIndex % part.frames.length) + part.frames.length) % part.frames.length;
      const frame = part.frames[idx];
      const asset = part.atlasFrames ? frame?.asset || part.derived?.assets?.[frame?.assetIndex] : part.source;
      drawFrame2D(ctx, host, asset, frame, cx, cy, 0, zoom, 1);
      lastBox = { w: frame.w, h: frame.h, ox: frame.offsetX || 0, oy: frame.offsetY || 0 };
    } else if (part.derived) {
      const derived = part.derived;
      const layers = derived.layers?.length ? derived.layers : [derived];
      for (const layer of layers) {
        const frames = layer.frames || [];
        if (!frames.length) continue;
        const idx = ((frameIndex % frames.length) + frames.length) % frames.length;
        const frame = frames[idx];
        const asset = frame?.asset || (frame?.assetIndex != null ? layer.assets?.[frame.assetIndex] || derived.assets?.[frame.assetIndex] : null) || layer.asset || derived.asset;
        drawFrame2D(ctx, host, asset, frame, cx, cy, 0, zoom, 1, layer.placement);
        lastBox = { w: frame?.w || 0, h: frame?.h || 0, ox: frame?.offsetX || 0, oy: frame?.offsetY || 0 };
      }
    }
  }

  if (showBbox && lastBox && lastBox.w > 0 && lastBox.h > 0) {
    ctx.save();
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(cx + lastBox.ox * zoom, cy + lastBox.oy * zoom, lastBox.w * zoom, lastBox.h * zoom);
    ctx.restore();
  }
  if (showPivot) {
    drawPivotCrosshair(ctx, cx, cy);
  }
}

export function drawPivotCrosshair(ctx, cx, cy) {
  ctx.save();
  ctx.strokeStyle = '#ef4444';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 10, cy);
  ctx.lineTo(cx + 10, cy);
  ctx.moveTo(cx, cy - 10);
  ctx.lineTo(cx, cy + 10);
  ctx.stroke();
  ctx.restore();
}

export function drawCollisionCircle(ctx, cx, cy, radius = 36, zoom = 1) {
  ctx.save();
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 1.5;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(cx, cy, radius * zoom, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

export function renderEffectThumbnail(canvas, host, item, { allowFetch = true } = {}) {
  if (!canvas || !item) return false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;
  const w = canvas.width || 56;
  const h = canvas.height || 56;
  const cx = w / 2;
  const cy = h / 2;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0c131c';
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(cx, cy, 2, cx, cy, Math.max(w, h) * 0.55);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.14)');
  glow.addColorStop(1, 'rgba(12, 19, 28, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  if (item.kind === 'audio') {
    ctx.fillStyle = '#38bdf8';
    const bars = [0.35, 0.72, 0.95, 0.55, 0.8, 0.4];
    const bw = 4;
    const gap = 3;
    const startX = cx - (bars.length * bw + (bars.length - 1) * gap) / 2;
    bars.forEach((ratio, idx) => {
      const bh = Math.max(6, Math.round(h * 0.52 * ratio));
      ctx.fillRect(startX + idx * (bw + gap), cy - bh / 2, bw, bh);
    });
    return true;
  }

  if (!item.supported) {
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy - 10);
    ctx.lineTo(cx + 10, cy + 10);
    ctx.moveTo(cx + 10, cy - 10);
    ctx.lineTo(cx - 10, cy + 10);
    ctx.stroke();
    return false;
  }

  if (item.kind === 'sequence' && item.sequence?.frames?.length) {
    const seq = item.sequence;
    const frames = seq.frames;
    let pickIdx = Math.floor(frames.length / 2);
    if (frames[pickIdx]?.empty) {
      const nonEmptyIdx = frames.findIndex((f) => f && !f.empty);
      if (nonEmptyIdx >= 0) pickIdx = nonEmptyIdx;
    }
    const f = frames[pickIdx] || {};
    if (!allowFetch) {
      if (f.nativeLayers) {
        const allReady = f.nativeLayers.every((layer) => {
          if (layer.empty || layer.nativeAlpha === 0) return true;
          const a = layer.asset || (layer.assetIndex != null ? seq.assets?.[layer.assetIndex] : null) || seq.asset;
          return !a || Boolean(host.getCachedImage(a));
        });
        if (!allReady) return false;
      } else {
        const a = f.asset || (f.assetIndex != null ? seq.assets?.[f.assetIndex] : null) || seq.asset;
        if (a && !host.getCachedImage(a)) return false;
      }
    }
    const fw = f.drawWidth ?? f.w ?? seq.derived?.originalStageRect?.[2] - seq.derived?.originalStageRect?.[0] ?? 96;
    const fh = f.drawHeight ?? f.h ?? seq.derived?.originalStageRect?.[3] - seq.derived?.originalStageRect?.[1] ?? 96;
    const maxDim = Math.max(48, fw || 0, fh || 0);
    const thumbZoom = Math.max(0.18, Math.min(1.1, (Math.min(w, h) * 0.78) / maxDim));
    const res = drawSequence2D(ctx, host, seq, pickIdx, cx, cy, 0, thumbZoom, 1, {
      autoCenter: item.autoCenter !== false,
      prefetchAhead: 0,
    });
    return Boolean(res?.drawn);
  }

  if (item.kind === 'part' && item.part) {
    const part = item.part;
    let fw = 96;
    let fh = 96;
    let partAsset = null;
    if (part.format === 'png-sheet' && part.frames?.length) {
      const f = part.frames[0];
      fw = f?.w || 96;
      fh = f?.h || 96;
      partAsset = part.atlasFrames ? f?.asset || part.derived?.assets?.[f?.assetIndex] : part.source;
    } else if (part.derived) {
      const layers = part.derived.layers?.length ? part.derived.layers : [part.derived];
      const f = layers[0]?.frames?.[0];
      fw = f?.drawWidth ?? f?.w ?? 96;
      fh = f?.drawHeight ?? f?.h ?? 96;
      partAsset = f?.asset || (f?.assetIndex != null ? layers[0]?.assets?.[f.assetIndex] || part.derived.assets?.[f.assetIndex] : null) || layers[0]?.asset || part.derived.asset;
    }
    if (!allowFetch && partAsset && !host.getCachedImage(partAsset)) return false;
    const maxDim = Math.max(48, fw || 0, fh || 0);
    const thumbZoom = Math.max(0.22, Math.min(1.0, (Math.min(w, h) * 0.78) / maxDim));
    const res = drawTankPart(ctx, host, part, cx, cy, 0, 0, { zoom: thumbZoom, alpha: 1 });
    return Boolean(res?.drawn);
  }

  return false;
}
