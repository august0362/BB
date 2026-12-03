/**
 * Resolves runtime URLs relative to the served HTML page (/html5/ or /bangbang/html5/)
 * rather than module file depth, so unbundled dev and Vite-bundled builds behave identically.
 */
export function runtimeBaseUrl(fallbackMetaUrl?: string): URL {
  const pageHref =
    (typeof globalThis.document !== 'undefined' && globalThis.document.baseURI) ||
    (typeof globalThis.location !== 'undefined' && globalThis.location.href) ||
    '';
  if (pageHref && !pageHref.startsWith('about:')) {
    return new URL('./', pageHref);
  }
  if (fallbackMetaUrl) {
    return new URL('./', fallbackMetaUrl);
  }
  return new URL('../../../assets/html5/', import.meta.url);
}

/**
 * Returns the reverse-proxy deployment prefix before `/html5/` (e.g. `""` at `/html5/`
 * or `"/bangbang"` at `/bangbang/html5/`). Safe in both browser and Node.js runtimes.
 */
export function appRootPrefix(baseHref?: string): string {
  const href =
    baseHref ??
    ((typeof globalThis.document !== 'undefined' && globalThis.document.baseURI) ||
      (typeof globalThis.location !== 'undefined' && globalThis.location.href) ||
      '');
  if (!href || href.startsWith('about:') || href.startsWith('file:')) {
    return '';
  }
  try {
    const pathname = new URL(href).pathname;
    const match = /^(.*?)(?:\/html5|\/dev\/tank-studio)(?:\/|$)/.exec(pathname);
    if (!match) return '';
    return match[1].replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * Prefixes root-absolute asset URLs (`/rez/...`, `/html5/...`) with the active subpath
 * prefix (e.g. `/bangbang`) when deployed under a subpath. Idempotent and leaves
 * external/data/blob/relative URLs unchanged.
 */
export function resolveAssetUrl(rawUrl: string | null | undefined, baseHref?: string): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  if (!rawUrl.startsWith('/') || rawUrl.startsWith('//')) return rawUrl;
  const prefix = appRootPrefix(baseHref);
  if (!prefix) return rawUrl;
  if (rawUrl === prefix || rawUrl.startsWith(`${prefix}/`)) return rawUrl;
  return `${prefix}${rawUrl}`;
}

/**
 * Resolves an application API/WebSocket route (with or without leading slash) under the
 * active deployment prefix so `/api/...`, `/capi/...`, and `/html5/ws` work at both `/`
 * and `/bangbang/`.
 */
export function resolveAppRoute(route: string, baseHref?: string): string {
  if (!route || typeof route !== 'string') return '';
  if (/^(?:https?|wss?):/i.test(route)) return route;
  const normalized = route.startsWith('/') ? route : `/${route}`;
  return resolveAssetUrl(normalized, baseHref);
}

/**
 * Strips the active deployment prefix (e.g. `/bangbang`) from a pathname so strict
 * allowlist validators can inspect the canonical `/html5/...` or `/rez/...` path.
 */
export function stripAppRootPrefix(pathname: string, baseHref?: string): string {
  if (!pathname || typeof pathname !== 'string') return '';
  const prefix = appRootPrefix(baseHref);
  if (prefix && pathname.startsWith(`${prefix}/`)) {
    return pathname.slice(prefix.length);
  }
  return pathname;
}

export function ruffleRootUrl(fallbackMetaUrl?: string): URL {
  return new URL('vendor_m82/ruffle-0.7.1/', runtimeBaseUrl(fallbackMetaUrl));
}

export function catalogUrl(filename: string, fallbackMetaUrl?: string): URL {
  return new URL(filename.replace(/^\/+/, ''), runtimeBaseUrl(fallbackMetaUrl));
}
