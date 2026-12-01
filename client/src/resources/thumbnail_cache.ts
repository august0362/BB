/**
 * Dedicated lightweight thumbnail cache & lazy-loading helper for Shop, Garage,
 * Tank Selection, Skin Selection, Inventory, and Profile views.
 *
 * Strictly decoupled from battle/combat resource loaders (M6/M7 BattleAssets)
 * so browsing UI thumbnails never triggers combat spritesheet preloads.
 */
import { resolveAssetUrl } from '../core/runtime_paths.ts';

export type ThumbnailStatus = 'loading' | 'loaded' | 'error';

export interface ThumbnailCacheEntry {
  url: string;
  status: ThumbnailStatus;
  width: number;
  height: number;
  hits: number;
  lastUsed: number;
  image: HTMLImageElement | null;
}

export interface BindCachedImageOptions {
  lazy?: boolean;
  label?: string;
  baseHref?: string;
  fallbackOnError?: boolean;
  onMissing?: (img: HTMLImageElement) => void;
}

export interface ThumbnailCacheStats {
  size: number;
  maxEntries: number;
  loaded: number;
  loading: number;
  error: number;
  hits: number;
}

const DEFAULT_MAX_ENTRIES = 512;

/**
 * Clean inline SVG fallback used ONLY when an asset is genuinely missing on disk
 * (HTTP 404 / decode error) or has no backing image in any catalog.
 */
export const MISSING_ASSET_FALLBACK_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">' +
      '<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0%" stop-color="#15476e"/><stop offset="100%" stop-color="#0c2c47"/>' +
      '</linearGradient></defs>' +
      '<rect x="4" y="4" width="112" height="112" rx="12" fill="url(#bg)" stroke="#5cb9e8" stroke-width="2" stroke-dasharray="6 4"/>' +
      '<path d="M34 74h52l6 10H28l6-10zm8-18h36v14H42V56zm16-14h28v8H58v-8z" fill="#7fd0f5" opacity="0.55"/>' +
      '<circle cx="44" cy="84" r="5" fill="#7fd0f5" opacity="0.7"/>' +
      '<circle cx="60" cy="84" r="5" fill="#7fd0f5" opacity="0.7"/>' +
      '<circle cx="76" cy="84" r="5" fill="#7fd0f5" opacity="0.7"/>' +
      '</svg>'
  );

const cache = new Map<string, ThumbnailCacheEntry>();
let maxEntries = DEFAULT_MAX_ENTRIES;
let totalHits = 0;

function touchEntry(url: string, entry: ThumbnailCacheEntry): ThumbnailCacheEntry {
  entry.lastUsed = Date.now();
  cache.delete(url);
  cache.set(url, entry);
  while (cache.size > maxEntries) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  return entry;
}

function getOrCreateEntry(url: string): { entry: ThumbnailCacheEntry; cached: boolean } {
  const existing = cache.get(url);
  if (existing) {
    existing.hits += 1;
    totalHits += 1;
    return { entry: touchEntry(url, existing), cached: true };
  }
  const entry: ThumbnailCacheEntry = {
    url,
    status: 'loading',
    width: 0,
    height: 0,
    hits: 0,
    lastUsed: Date.now(),
    image: null,
  };
  return { entry: touchEntry(url, entry), cached: false };
}

export function applyMissingAssetFallback(img: HTMLImageElement, label = ''): void {
  img.hidden = false;
  img.dataset.assetMissing = 'true';
  img.dataset.assetFallback = 'missing-on-disk';
  img.classList?.add?.('m9-asset-fallback');
  if (label && !img.alt) img.alt = label;
  if (img.src !== MISSING_ASSET_FALLBACK_DATA_URI) {
    img.src = MISSING_ASSET_FALLBACK_DATA_URI;
  }
}

export function bindCachedImage(
  img: HTMLImageElement,
  rawUrl: string | null | undefined,
  options: BindCachedImageOptions = {}
): string {
  const resolvedUrl = resolveAssetUrl(rawUrl, options.baseHref);
  img.decoding = 'async';
  if (options.lazy) {
    img.loading = 'lazy';
  }
  if (!resolvedUrl || /\.swf(?:$|[?#])/i.test(resolvedUrl)) {
    if (options.fallbackOnError) {
      applyMissingAssetFallback(img, options.label || img.alt || '');
    } else {
      img.hidden = true;
      img.dataset.assetMissing = 'true';
    }
    options.onMissing?.(img);
    return '';
  }

  const { entry, cached } = getOrCreateEntry(resolvedUrl);
  img.dataset.thumbnailUrl = resolvedUrl;
  img.dataset.thumbnailCache = cached && entry.status === 'loaded' ? 'hit' : 'miss';

  if (entry.status === 'error') {
    if (options.fallbackOnError) {
      applyMissingAssetFallback(img, options.label || img.alt || '');
    } else {
      img.hidden = true;
      img.dataset.assetMissing = 'true';
    }
    options.onMissing?.(img);
    return resolvedUrl;
  }

  const handleLoad = () => {
    entry.status = 'loaded';
    entry.width = img.naturalWidth || entry.width;
    entry.height = img.naturalHeight || entry.height;
    delete img.dataset.assetMissing;
    delete img.dataset.assetFallback;
    img.classList?.remove?.('m9-asset-fallback');
  };

  const handleError = () => {
    if (img.src === MISSING_ASSET_FALLBACK_DATA_URI) return;
    entry.status = 'error';
    entry.image = null;
    if (options.fallbackOnError) {
      applyMissingAssetFallback(img, options.label || img.alt || '');
    } else {
      img.hidden = true;
      img.dataset.assetMissing = 'true';
    }
    options.onMissing?.(img);
  };

  if (typeof img.addEventListener === 'function') {
    img.addEventListener('load', handleLoad, { once: true });
    img.addEventListener('error', handleError, { once: true });
  }

  img.src = resolvedUrl;
  if (img.complete && img.naturalWidth > 0) {
    handleLoad();
  }
  return resolvedUrl;
}

export function prefetchThumbnail(rawUrl: string | null | undefined, baseHref?: string): Promise<boolean> {
  const resolvedUrl = resolveAssetUrl(rawUrl, baseHref);
  if (!resolvedUrl || /\.swf(?:$|[?#])/i.test(resolvedUrl)) {
    return Promise.resolve(false);
  }
  const { entry } = getOrCreateEntry(resolvedUrl);
  if (entry.status === 'loaded') return Promise.resolve(true);
  if (entry.status === 'error') return Promise.resolve(false);
  if (typeof globalThis.Image === 'undefined') {
    return Promise.resolve(true);
  }
  return new Promise<boolean>((resolve) => {
    const img = new globalThis.Image();
    img.decoding = 'async';
    img.onload = () => {
      entry.status = 'loaded';
      entry.width = img.naturalWidth || 0;
      entry.height = img.naturalHeight || 0;
      entry.image = img;
      resolve(true);
    };
    img.onerror = () => {
      entry.status = 'error';
      entry.image = null;
      resolve(false);
    };
    img.src = resolvedUrl;
  });
}

export function invalidateThumbnail(rawUrl?: string, baseHref?: string): void {
  if (!rawUrl) {
    clearThumbnailCache();
    return;
  }
  const resolvedUrl = resolveAssetUrl(rawUrl, baseHref);
  cache.delete(resolvedUrl);
  cache.delete(rawUrl);
}

export function clearThumbnailCache(): void {
  cache.clear();
  totalHits = 0;
}

export function setThumbnailCacheLimit(limit: number): void {
  if (Number.isInteger(limit) && limit >= 16) {
    maxEntries = limit;
    while (cache.size > maxEntries) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey === undefined) break;
      cache.delete(oldestKey);
    }
  }
}

export function thumbnailCacheStats(): ThumbnailCacheStats {
  let loaded = 0;
  let loading = 0;
  let error = 0;
  for (const entry of cache.values()) {
    if (entry.status === 'loaded') loaded += 1;
    else if (entry.status === 'error') error += 1;
    else loading += 1;
  }
  return {
    size: cache.size,
    maxEntries,
    loaded,
    loading,
    error,
    hits: totalHits,
  };
}
