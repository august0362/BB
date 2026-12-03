export type GraphicsQualityPreference = 'auto' | 'low' | 'medium' | 'high';

export type RendererPreference = 'auto' | 'canvas';

export type FpsLimitPreference = 30 | 60 | 120 | 0;

export type QualityTier = 'low' | 'medium' | 'high';

export type HudDisplayMode = 'full' | 'compact' | 'minimal';

export interface MovementKeyBindings {
  up: string;
  down: string;
  left: string;
  right: string;
}

export interface GraphicsSettings {
  preset: GraphicsQualityPreference;
  renderer: RendererPreference;
  fpsLimit: FpsLimitPreference;
  renderScale: number;
  textureQuality: QualityTier;
  effectsQuality: QualityTier;
  particleDensity: number;
  screenShake: boolean;
  damageNumbers: boolean;
}

export interface AudioSettings {
  muted: boolean;
  masterVolume: number;
  musicOn: boolean;
  musicVolume: number;
  effectsOn: boolean;
  effectsVolume: number;
}

export interface ControlsSettings {
  movementKeys: MovementKeyBindings;
  aimSensitivity: number;
}

export interface GameplaySettings {
  hudMode: HudDisplayMode;
  autoFire: boolean;
}

export interface GameSettings {
  version: 3;
  graphics: GraphicsSettings;
  audio: AudioSettings;
  controls: ControlsSettings;
  gameplay: GameplaySettings;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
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
