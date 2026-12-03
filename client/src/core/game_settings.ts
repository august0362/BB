import type {
  AudioSettings,
  ControlsSettings,
  FpsLimitPreference,
  GameSettings,
  GameplaySettings,
  GraphicsQualityPreference,
  GraphicsSettings,
  HudDisplayMode,
  MovementKeyBindings,
  QualityTier,
  RendererPreference,
  StorageLike,
} from '../types/runtime.ts';
import { graphicsQualityPreference, saveGraphicsQualityPreference } from '../rendering/graphics_quality.ts';

export const SETTINGS_STORAGE_KEY = 'bangbang.html5.settings.v2';
export const LEGACY_AUDIO_STORAGE_KEY = 'bangbang.html5.audio.v1';
export const LEGACY_RENDERER_STORAGE_KEY = 'bb-renderer';
export const LEGACY_QUALITY_STORAGE_KEY = 'bb-graphics-quality';

export const FPS_LIMIT_OPTIONS: ReadonlyArray<FpsLimitPreference> = Object.freeze([30, 60, 120, 0]);
export const RENDER_SCALE_OPTIONS: ReadonlyArray<number> = Object.freeze([0.5, 0.75, 1, 1.25, 1.5]);
export const QUALITY_TIER_OPTIONS: ReadonlyArray<QualityTier> = Object.freeze(['low', 'medium', 'high']);
export const GRAPHICS_PRESET_OPTIONS: ReadonlyArray<GraphicsQualityPreference> = Object.freeze([
  'auto',
  'low',
  'medium',
  'high',
]);
export const PARTICLE_DENSITY_OPTIONS: ReadonlyArray<number> = Object.freeze([0.25, 0.5, 0.75, 1]);
export const HUD_MODE_OPTIONS: ReadonlyArray<HudDisplayMode> = Object.freeze(['full', 'compact', 'minimal']);

export const DEFAULT_MOVEMENT_KEYS: Readonly<MovementKeyBindings> = Object.freeze({
  up: 'KeyW',
  down: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
});

export const GRAPHICS_PRESET_PROFILES: Readonly<
  Record<GraphicsQualityPreference, Omit<GraphicsSettings, 'preset' | 'renderer'>>
> = Object.freeze({
  auto: Object.freeze({
    fpsLimit: 0,
    renderScale: 1,
    textureQuality: 'high',
    effectsQuality: 'high',
    particleDensity: 1,
    screenShake: true,
    damageNumbers: true,
  }),
  low: Object.freeze({
    fpsLimit: 30,
    renderScale: 0.75,
    textureQuality: 'low',
    effectsQuality: 'low',
    particleDensity: 0.25,
    screenShake: false,
    damageNumbers: true,
  }),
  medium: Object.freeze({
    fpsLimit: 60,
    renderScale: 1,
    textureQuality: 'medium',
    effectsQuality: 'medium',
    particleDensity: 0.5,
    screenShake: true,
    damageNumbers: true,
  }),
  high: Object.freeze({
    fpsLimit: 0,
    renderScale: 1,
    textureQuality: 'high',
    effectsQuality: 'high',
    particleDensity: 1,
    screenShake: true,
    damageNumbers: true,
  }),
});

export const DEFAULT_GAME_SETTINGS: Readonly<GameSettings> = Object.freeze({
  version: 3,
  graphics: Object.freeze({
    preset: 'auto',
    renderer: 'auto',
    fpsLimit: 0,
    renderScale: 1,
    textureQuality: 'high',
    effectsQuality: 'high',
    particleDensity: 1,
    screenShake: true,
    damageNumbers: true,
  }),
  audio: Object.freeze({
    muted: false,
    masterVolume: 100,
    musicOn: true,
    musicVolume: 50,
    effectsOn: true,
    effectsVolume: 60,
  }),
  controls: Object.freeze({
    movementKeys: DEFAULT_MOVEMENT_KEYS,
    aimSensitivity: 1,
  }),
  gameplay: Object.freeze({
    hudMode: 'full',
    autoFire: false,
  }),
});

export interface BotSetupLimits {
  alliesMin: number;
  alliesMax: number;
  enemiesMin: number;
  enemiesMax: number;
  levelMin: number;
  levelMax: number;
  fixed: boolean;
}

export function botModeLimits(mode: string | null | undefined): BotSetupLimits {
  if (mode === 'test_desert') {
    return { alliesMin: 0, alliesMax: 0, enemiesMin: 5, enemiesMax: 5, levelMin: 6, levelMax: 6, fixed: true };
  }
  return { alliesMin: 0, alliesMax: 4, enemiesMin: 0, enemiesMax: 5, levelMin: 1, levelMax: 6, fixed: false };
}

export function clampBotSetupCounts(
  mode: string | null | undefined,
  alliesCount: number,
  enemiesCount: number,
  level = 5,
): { alliesCount: number; enemiesCount: number; level: number; limits: BotSetupLimits } {
  const limits = botModeLimits(mode);
  const clampInt = (value: number, low: number, high: number, fallback: number): number => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(low, Math.min(high, Math.trunc(parsed)));
  };
  return {
    alliesCount: clampInt(alliesCount, limits.alliesMin, limits.alliesMax, limits.alliesMin),
    enemiesCount: clampInt(enemiesCount, limits.enemiesMin, limits.enemiesMax, limits.enemiesMax),
    level: clampInt(level, limits.levelMin, limits.levelMax, Math.min(5, limits.levelMax)),
    limits,
  };
}

function clampPercent(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, Math.min(100, Math.round(num))) : fallback;
}

function clampRenderScale(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.max(0.5, Math.min(1.5, Math.round(num * 100) / 100));
  return clamped;
}

function clampParticleDensity(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0.25, Math.min(1, Math.round(num * 100) / 100));
}

function clampSensitivity(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0.5, Math.min(2, Math.round(num * 10) / 10));
}

export function isValidMovementCode(code: unknown): code is string {
  return (
    typeof code === 'string' &&
    (/^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|Arrow(?:Up|Down|Left|Right))$/.test(code) || code === 'Space')
  );
}

export function movementCodeToNativeKey(code: string): number | null {
  if (/^Key[A-Z]$/.test(code)) return code.charCodeAt(3);
  if (/^Digit[0-9]$/.test(code)) return Number(code.slice(5)) + 48;
  if (/^Numpad[0-9]$/.test(code)) return Number(code.slice(6)) + 96;
  if (code === 'Space') return 32;
  return null;
}

export function nativeKeyToDomCode(key: number): string | null {
  if (key >= 65 && key <= 90) return `Key${String.fromCharCode(key)}`;
  if (key >= 48 && key <= 57) return `Digit${key - 48}`;
  if (key >= 96 && key <= 105) return `Numpad${key - 96}`;
  if (key === 32) return 'Space';
  return null;
}

export function formatDomKeyCode(code: string): string {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Num ${code.slice(6)}`;
  if (code === 'Space') return 'Space';
  const arrows: Record<string, string> = {
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
  };
  return arrows[code] || code;
}

export function normalizeMovementKeys(raw?: Partial<MovementKeyBindings> | null): MovementKeyBindings {
  const next: MovementKeyBindings = { ...DEFAULT_MOVEMENT_KEYS };
  if (!raw || typeof raw !== 'object') return next;
  const seen = new Set<string>();
  const dirs: ReadonlyArray<keyof MovementKeyBindings> = ['up', 'down', 'left', 'right'];
  const candidate: MovementKeyBindings = {
    up: isValidMovementCode(raw.up) ? raw.up : DEFAULT_MOVEMENT_KEYS.up,
    down: isValidMovementCode(raw.down) ? raw.down : DEFAULT_MOVEMENT_KEYS.down,
    left: isValidMovementCode(raw.left) ? raw.left : DEFAULT_MOVEMENT_KEYS.left,
    right: isValidMovementCode(raw.right) ? raw.right : DEFAULT_MOVEMENT_KEYS.right,
  };
  for (const dir of dirs) {
    if (seen.has(candidate[dir])) return { ...DEFAULT_MOVEMENT_KEYS };
    seen.add(candidate[dir]);
  }
  return candidate;
}

export function normalizeGameSettings(raw?: Partial<GameSettings> | Record<string, unknown> | null): GameSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const gRaw = (src.graphics && typeof src.graphics === 'object' ? src.graphics : {}) as Record<string, unknown>;
  const aRaw = (src.audio && typeof src.audio === 'object' ? src.audio : {}) as Record<string, unknown>;
  const cRaw = (src.controls && typeof src.controls === 'object' ? src.controls : {}) as Record<string, unknown>;
  const pRaw = (src.gameplay && typeof src.gameplay === 'object' ? src.gameplay : {}) as Record<string, unknown>;

  const preset: GraphicsQualityPreference = GRAPHICS_PRESET_OPTIONS.includes(
    gRaw.preset as GraphicsQualityPreference,
  )
    ? (gRaw.preset as GraphicsQualityPreference)
    : DEFAULT_GAME_SETTINGS.graphics.preset;
  const renderer: RendererPreference = gRaw.renderer === 'canvas' ? 'canvas' : 'auto';
  const fpsNum = Number(gRaw.fpsLimit);
  const fpsLimit: FpsLimitPreference =
    fpsNum === 30 || fpsNum === 60 || fpsNum === 120 || fpsNum === 0
      ? (fpsNum as FpsLimitPreference)
      : DEFAULT_GAME_SETTINGS.graphics.fpsLimit;
  const textureQuality: QualityTier = QUALITY_TIER_OPTIONS.includes(gRaw.textureQuality as QualityTier)
    ? (gRaw.textureQuality as QualityTier)
    : DEFAULT_GAME_SETTINGS.graphics.textureQuality;
  const effectsQuality: QualityTier = QUALITY_TIER_OPTIONS.includes(gRaw.effectsQuality as QualityTier)
    ? (gRaw.effectsQuality as QualityTier)
    : DEFAULT_GAME_SETTINGS.graphics.effectsQuality;
  const hudMode: HudDisplayMode = HUD_MODE_OPTIONS.includes(pRaw.hudMode as HudDisplayMode)
    ? (pRaw.hudMode as HudDisplayMode)
    : DEFAULT_GAME_SETTINGS.gameplay.hudMode;

  return {
    version: DEFAULT_GAME_SETTINGS.version,
    graphics: {
      preset,
      renderer,
      fpsLimit,
      renderScale: clampRenderScale(gRaw.renderScale, DEFAULT_GAME_SETTINGS.graphics.renderScale),
      textureQuality,
      effectsQuality,
      particleDensity: clampParticleDensity(gRaw.particleDensity, DEFAULT_GAME_SETTINGS.graphics.particleDensity),
      screenShake: typeof gRaw.screenShake === 'boolean' ? gRaw.screenShake : DEFAULT_GAME_SETTINGS.graphics.screenShake,
      damageNumbers:
        typeof gRaw.damageNumbers === 'boolean' ? gRaw.damageNumbers : DEFAULT_GAME_SETTINGS.graphics.damageNumbers,
    },
    audio: {
      muted: typeof aRaw.muted === 'boolean' ? aRaw.muted : DEFAULT_GAME_SETTINGS.audio.muted,
      masterVolume: clampPercent(aRaw.masterVolume, DEFAULT_GAME_SETTINGS.audio.masterVolume),
      musicOn: typeof aRaw.musicOn === 'boolean' ? aRaw.musicOn : DEFAULT_GAME_SETTINGS.audio.musicOn,
      musicVolume: clampPercent(aRaw.musicVolume, DEFAULT_GAME_SETTINGS.audio.musicVolume),
      effectsOn: typeof aRaw.effectsOn === 'boolean' ? aRaw.effectsOn : DEFAULT_GAME_SETTINGS.audio.effectsOn,
      effectsVolume: clampPercent(aRaw.effectsVolume, DEFAULT_GAME_SETTINGS.audio.effectsVolume),
    },
    controls: {
      movementKeys: normalizeMovementKeys(cRaw.movementKeys as Partial<MovementKeyBindings> | undefined),
      aimSensitivity: clampSensitivity(cRaw.aimSensitivity, DEFAULT_GAME_SETTINGS.controls.aimSensitivity),
    },
    gameplay: {
      hudMode,
      // V2 saved the enabled default even when the player never opted in.
      autoFire: src.version !== 2 && pRaw.autoFire === true,
    },
  };
}

export function applyGraphicsPreset(
  current: GraphicsSettings,
  preset: GraphicsQualityPreference,
): GraphicsSettings {
  const profile = GRAPHICS_PRESET_PROFILES[preset] || GRAPHICS_PRESET_PROFILES.auto;
  return {
    ...current,
    preset,
    fpsLimit: profile.fpsLimit,
    renderScale: profile.renderScale,
    textureQuality: profile.textureQuality,
    effectsQuality: profile.effectsQuality,
    particleDensity: profile.particleDensity,
    screenShake: profile.screenShake,
    damageNumbers: profile.damageNumbers,
  };
}

export interface EffectiveGraphicsRuntime {
  qualityTier: QualityTier;
  fpsLimit: FpsLimitPreference;
  minFrameIntervalMs: number;
  pixelRatio: number;
  textureFiltering: 'nearest' | 'linear';
  imageSmoothingQuality: 'low' | 'medium' | 'high';
  effectsQuality: QualityTier;
  particleDensity: number;
  maxActiveEffects: number;
  colorFiltersEnabled: boolean;
  screenShake: boolean;
  damageNumbers: boolean;
}

export function resolveEffectiveGraphicsRuntime(
  graphics: GraphicsSettings,
  adaptiveLowQuality: boolean,
  devicePixelRatio = 1,
): EffectiveGraphicsRuntime {
  const baseDpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const qualityTier: QualityTier =
    graphics.preset === 'auto' ? (adaptiveLowQuality ? 'low' : 'high') : graphics.preset;

  const autoAdaptiveLow = graphics.preset === 'auto' && adaptiveLowQuality;
  const effectiveFps: FpsLimitPreference =
    graphics.fpsLimit > 0 ? graphics.fpsLimit : autoAdaptiveLow ? 30 : 0;
  const minFrameIntervalMs = effectiveFps > 0 ? Math.max(0, Math.floor(1000 / effectiveFps) - 1) : 0;

  const maxDpr = qualityTier === 'low' ? 1 : qualityTier === 'medium' ? 1.5 : 2;
  const scaledDpr = Math.min(baseDpr, maxDpr) * graphics.renderScale;
  const pixelRatio = Math.max(0.5, Math.min(2, Math.round(scaledDpr * 100) / 100));

  const effectiveTexture: QualityTier = autoAdaptiveLow ? 'low' : graphics.textureQuality;
  const effectiveEffects: QualityTier = autoAdaptiveLow ? 'low' : graphics.effectsQuality;
  const effectiveParticles = autoAdaptiveLow
    ? Math.min(0.4, graphics.particleDensity)
    : graphics.particleDensity;

  const maxActiveEffects =
    effectiveEffects === 'low'
      ? Math.max(16, Math.round(48 * effectiveParticles))
      : effectiveEffects === 'medium'
        ? Math.max(32, Math.round(96 * effectiveParticles))
        : Math.max(64, Math.round(200 * effectiveParticles));

  return {
    qualityTier,
    fpsLimit: effectiveFps,
    minFrameIntervalMs,
    pixelRatio,
    textureFiltering: effectiveTexture === 'low' ? 'nearest' : 'linear',
    imageSmoothingQuality: effectiveTexture,
    effectsQuality: effectiveEffects,
    particleDensity: effectiveParticles,
    maxActiveEffects,
    colorFiltersEnabled: effectiveEffects !== 'low',
    screenShake: graphics.screenShake,
    damageNumbers: graphics.damageNumbers,
  };
}

export function effectiveMusicGain(audio: AudioSettings): number {
  if (audio.muted || !audio.musicOn || audio.masterVolume <= 0 || audio.musicVolume <= 0) return 0;
  return 0.5 * (audio.masterVolume / 100) * (audio.musicVolume / 100);
}

export function effectiveUiSfxGain(audio: AudioSettings): number {
  if (audio.muted || !audio.effectsOn || audio.masterVolume <= 0 || audio.effectsVolume <= 0) return 0;
  return (audio.masterVolume / 100) * (audio.effectsVolume / 100);
}

export function effectiveBattleGain(audio: AudioSettings): number {
  if (audio.muted || !audio.effectsOn || audio.masterVolume <= 0 || audio.effectsVolume <= 0) return 0;
  return 0.5 * (audio.masterVolume / 100) * (audio.effectsVolume / 100);
}

export function isBattleAudioWanted(audio: AudioSettings): boolean {
  return !audio.muted && audio.effectsOn && audio.masterVolume > 0 && audio.effectsVolume > 0;
}

export type SettingsListener = (settings: GameSettings) => void;

function readStorage(storage?: StorageLike | null): StorageLike | null {
  try {
    return storage ?? globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export class GameSettingsStore {
  private storageOverride: StorageLike | null | undefined;
  private accountId: number | string | null = null;
  private state: GameSettings;
  private listeners = new Set<SettingsListener>();
  public storageSaved = true;

  constructor(storage?: StorageLike | null) {
    this.storageOverride = storage;
    this.state = this.loadFromStorage();
  }

  private storage(): StorageLike | null {
    return readStorage(this.storageOverride);
  }

  private accountStorageKey(): string | null {
    return this.accountId != null ? `${SETTINGS_STORAGE_KEY}:acct:${this.accountId}` : null;
  }

  private loadFromStorage(): GameSettings {
    const store = this.storage();
    if (!store) return normalizeGameSettings();

    let parsed: Record<string, unknown> | null = null;
    try {
      const acctKey = this.accountStorageKey();
      const raw = (acctKey ? store.getItem(acctKey) : null) || store.getItem(SETTINGS_STORAGE_KEY);
      if (raw) parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      parsed = null;
    }

    if (parsed) {
      return normalizeGameSettings(parsed);
    }

    // Migrate legacy keys seamlessly on first load.
    const legacyQuality = graphicsQualityPreference(store);
    let legacyRenderer: RendererPreference = 'auto';
    let legacyAudio: Record<string, unknown> = {};
    try {
      legacyRenderer = store.getItem(LEGACY_RENDERER_STORAGE_KEY) === 'canvas' ? 'canvas' : 'auto';
    } catch {
      legacyRenderer = 'auto';
    }
    try {
      const rawAudio = store.getItem(LEGACY_AUDIO_STORAGE_KEY);
      if (rawAudio) legacyAudio = JSON.parse(rawAudio) as Record<string, unknown>;
    } catch {
      legacyAudio = {};
    }

    const baseGraphics = applyGraphicsPreset(
      { ...DEFAULT_GAME_SETTINGS.graphics, renderer: legacyRenderer },
      legacyQuality,
    );
    return normalizeGameSettings({
      graphics: baseGraphics,
      audio: legacyAudio,
    });
  }

  private persist(): boolean {
    const store = this.storage();
    if (!store) {
      this.storageSaved = false;
      return false;
    }
    try {
      const serialized = JSON.stringify(this.state);
      store.setItem(SETTINGS_STORAGE_KEY, serialized);
      const acctKey = this.accountStorageKey();
      if (acctKey) store.setItem(acctKey, serialized);

      // Keep legacy keys in sync for companion_feedback.js, sprite_surface.js & tests.
      store.setItem(LEGACY_RENDERER_STORAGE_KEY, this.state.graphics.renderer);
      saveGraphicsQualityPreference(this.state.graphics.preset, store);
      const effectiveMusicPct = this.state.audio.muted
        ? 0
        : Math.round((this.state.audio.masterVolume * this.state.audio.musicVolume) / 100);
      const effectiveEffectsPct = this.state.audio.muted
        ? 0
        : Math.round((this.state.audio.masterVolume * this.state.audio.effectsVolume) / 100);
      store.setItem(
        LEGACY_AUDIO_STORAGE_KEY,
        JSON.stringify({
          muted: this.state.audio.muted,
          masterVolume: this.state.audio.masterVolume,
          musicOn: !this.state.audio.muted && this.state.audio.musicOn,
          effectsOn: !this.state.audio.muted && this.state.audio.effectsOn,
          musicVolume: effectiveMusicPct,
          effectsVolume: effectiveEffectsPct,
          rawMusicOn: this.state.audio.musicOn,
          rawEffectsOn: this.state.audio.effectsOn,
          rawMusicVolume: this.state.audio.musicVolume,
          rawEffectsVolume: this.state.audio.effectsVolume,
        }),
      );
      this.storageSaved = true;
      return true;
    } catch {
      this.storageSaved = false;
      return false;
    }
  }

  private emit(): void {
    const snapshot = this.get();
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch {
        // One failing subscriber must never block other live settings hooks.
      }
    }
  }

  get(): GameSettings {
    return {
      version: this.state.version,
      graphics: { ...this.state.graphics },
      audio: { ...this.state.audio },
      controls: {
        movementKeys: { ...this.state.controls.movementKeys },
        aimSensitivity: this.state.controls.aimSensitivity,
      },
      gameplay: { ...this.state.gameplay },
    };
  }

  setAccountId(accountId: number | string | null): GameSettings {
    const nextId = accountId ?? null;
    if (this.accountId === nextId) return this.get();
    this.accountId = nextId;
    const store = this.storage();
    const acctKey = this.accountStorageKey();
    if (store && acctKey) {
      try {
        const raw = store.getItem(acctKey);
        if (raw) {
          this.state = normalizeGameSettings(JSON.parse(raw) as Record<string, unknown>);
          this.persist();
          this.emit();
        } else {
          this.persist();
        }
      } catch {
        // Keep current in-memory settings.
      }
    }
    return this.get();
  }

  updateGraphics(changes: Partial<GraphicsSettings>, { applyPresetDefaults = false } = {}): GameSettings {
    let nextGraphics: GraphicsSettings = { ...this.state.graphics };
    if (applyPresetDefaults && changes.preset && GRAPHICS_PRESET_OPTIONS.includes(changes.preset)) {
      nextGraphics = applyGraphicsPreset(nextGraphics, changes.preset);
    }
    nextGraphics = normalizeGameSettings({
      ...this.state,
      graphics: { ...nextGraphics, ...changes },
    }).graphics;
    this.state = { ...this.state, graphics: nextGraphics };
    this.persist();
    this.emit();
    return this.get();
  }

  updateAudio(changes: Partial<AudioSettings>): GameSettings {
    const nextAudio = normalizeGameSettings({
      ...this.state,
      audio: { ...this.state.audio, ...changes },
    }).audio;
    this.state = { ...this.state, audio: nextAudio };
    this.persist();
    this.emit();
    return this.get();
  }

  updateControls(changes: Partial<ControlsSettings>): GameSettings {
    const nextControls = normalizeGameSettings({
      ...this.state,
      controls: {
        ...this.state.controls,
        ...changes,
        movementKeys: changes.movementKeys
          ? { ...this.state.controls.movementKeys, ...changes.movementKeys }
          : this.state.controls.movementKeys,
      },
    }).controls;
    this.state = { ...this.state, controls: nextControls };
    this.persist();
    this.emit();
    return this.get();
  }

  updateGameplay(changes: Partial<GameplaySettings>): GameSettings {
    const nextGameplay = normalizeGameSettings({
      ...this.state,
      gameplay: { ...this.state.gameplay, ...changes },
    }).gameplay;
    this.state = { ...this.state, gameplay: nextGameplay };
    this.persist();
    this.emit();
    return this.get();
  }

  resetSection(section: 'graphics' | 'audio' | 'controls' | 'gameplay'): GameSettings {
    if (section === 'graphics') {
      return this.updateGraphics({ ...DEFAULT_GAME_SETTINGS.graphics });
    }
    if (section === 'audio') {
      return this.updateAudio({ ...DEFAULT_GAME_SETTINGS.audio });
    }
    if (section === 'controls') {
      return this.updateControls({
        movementKeys: { ...DEFAULT_MOVEMENT_KEYS },
        aimSensitivity: DEFAULT_GAME_SETTINGS.controls.aimSensitivity,
      });
    }
    return this.updateGameplay({ ...DEFAULT_GAME_SETTINGS.gameplay });
  }

  resetAll(): GameSettings {
    this.state = normalizeGameSettings(DEFAULT_GAME_SETTINGS);
    this.persist();
    this.emit();
    return this.get();
  }

  reload(): GameSettings {
    this.state = this.loadFromStorage();
    this.emit();
    return this.get();
  }

  subscribe(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const gameSettingsStore = new GameSettingsStore();
