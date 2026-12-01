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

export function ruffleRootUrl(fallbackMetaUrl?: string): URL {
  return new URL('vendor_m82/ruffle-0.7.1/', runtimeBaseUrl(fallbackMetaUrl));
}

export function catalogUrl(filename: string, fallbackMetaUrl?: string): URL {
  return new URL(filename.replace(/^\/+/, ''), runtimeBaseUrl(fallbackMetaUrl));
}
