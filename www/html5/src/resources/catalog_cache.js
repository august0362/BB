// Shared deduplicated JSON & SHA-256 catalog loader with HTTP ETag revalidation (`cache: 'no-cache'`).
const jsonCache = new Map();
const verifiedCache = new Map();

export async function fetchCatalogJson(url, {refresh = false, errorMessage = null} = {}) {
  if (refresh) jsonCache.delete(url);
  if (!jsonCache.has(url)) {
    const task = (async () => {
      const response = await fetch(url, {cache: 'no-cache'});
      if (!response.ok) throw new Error(errorMessage || `Không tải được catalog (${url}: ${response.status}).`);
      return response.json();
    })().catch(error => {
      if (jsonCache.get(url) === task) jsonCache.delete(url);
      throw error;
    });
    jsonCache.set(url, task);
  }
  return jsonCache.get(url);
}

export async function fetchCatalogWithSha256(url, {refresh = false, errorMessage = null} = {}) {
  if (refresh) verifiedCache.delete(url);
  if (!verifiedCache.has(url)) {
    const task = (async () => {
      const response = await fetch(url, {cache: 'no-cache'});
      if (!response.ok) throw new Error(errorMessage || `Không tải được catalog (${url}: ${response.status}).`);
      const buffer = await response.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      const sha256 = [...new Uint8Array(digest)]
        .map(value => value.toString(16).padStart(2, '0')).join('');
      const data = JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(buffer));
      return {data, sha256, bytes: buffer.byteLength};
    })().catch(error => {
      if (verifiedCache.get(url) === task) verifiedCache.delete(url);
      throw error;
    });
    verifiedCache.set(url, task);
  }
  return verifiedCache.get(url);
}

export function clearCatalogCache(url = null) {
  if (url == null) {
    jsonCache.clear();
    verifiedCache.clear();
  } else {
    jsonCache.delete(url);
    verifiedCache.delete(url);
  }
}
