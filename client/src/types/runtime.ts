export type GraphicsQualityPreference = 'auto' | 'high' | 'low';

export type RendererPreference = 'auto' | 'canvas';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface CatalogFetchOptions {
  refresh?: boolean;
  errorMessage?: string | null;
}

export interface CatalogFetchResult<T = unknown> {
  data: T;
  sha256: string;
  bytes: number;
}

export interface RendererMetrics {
  backend: 'webgl' | 'canvas';
  width: number;
  height: number;
  drawCalls: number;
  batchedSprites: number;
  flushes: number;
  textureBytes: number;
}
