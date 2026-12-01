import type { CatalogFetchOptions, CatalogFetchResult } from '../types/runtime.ts';

// Shared deduplicated JSON & SHA-256 catalog loader with HTTP ETag revalidation (`cache: 'no-cache'`).
const jsonCache = new Map<string, Promise<unknown>>();
const verifiedCache = new Map<string, Promise<CatalogFetchResult<unknown>>>();

export async function fetchCatalogJson<T = unknown>(
  url: string,
  { refresh = false, errorMessage = null }: CatalogFetchOptions = {},
): Promise<T> {
  if (refresh) jsonCache.delete(url);
  let pending = jsonCache.get(url);
  if (!pending) {
    pending = (async () => {
      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(errorMessage || `Không tải được catalog (${url}: ${response.status}).`);
      }
      return response.json() as Promise<T>;
    })().catch((error: unknown) => {
      if (jsonCache.get(url) === pending) jsonCache.delete(url);
      throw error;
    });
    jsonCache.set(url, pending);
  }
  return pending as Promise<T>;
}

export async function fetchCatalogWithSha256<T = unknown>(
  url: string,
  { refresh = false, errorMessage = null }: CatalogFetchOptions = {},
): Promise<CatalogFetchResult<T>> {
  if (refresh) verifiedCache.delete(url);
  let pending = verifiedCache.get(url);
  if (!pending) {
    pending = (async (): Promise<CatalogFetchResult<T>> => {
      const response = await fetch(url, { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(errorMessage || `Không tải được catalog (${url}: ${response.status}).`);
      }
      const buffer = await response.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const sha256 = [...new Uint8Array(digest)]
        .map((value) => value.toString(16).padStart(2, '0'))
        .join('');
      const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer)) as T;
      return { data, sha256, bytes: buffer.byteLength };
    })().catch((error: unknown) => {
      if (verifiedCache.get(url) === pending) verifiedCache.delete(url);
      throw error;
    });
    verifiedCache.set(url, pending as Promise<CatalogFetchResult<unknown>>);
  }
  return pending as Promise<CatalogFetchResult<T>>;
}

export function clearCatalogCache(url: string | null = null): void {
  if (url == null) {
    jsonCache.clear();
    verifiedCache.clear();
  } else {
    jsonCache.delete(url);
    verifiedCache.delete(url);
  }
}
