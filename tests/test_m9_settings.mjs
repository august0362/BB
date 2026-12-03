import assert from 'node:assert/strict';
import { register } from 'node:module';

// Register tiny ESM loader hook so Vite `?url` CSS imports resolve cleanly in Node tests.
register(
  `data:text/javascript,${encodeURIComponent(`
    export async function resolve(specifier, context, nextResolve) {
      if (specifier.endsWith('.css?url')) {
        return { shortCircuit: true, url: 'data:text/javascript,export default "/html5/settings.css";' };
      }
      return nextResolve(specifier, context);
    }
  `)}`,
);

import {
  DEFAULT_GAME_SETTINGS,
  DEFAULT_MOVEMENT_KEYS,
  GameSettingsStore,
  LEGACY_AUDIO_STORAGE_KEY,
  LEGACY_QUALITY_STORAGE_KEY,
  LEGACY_RENDERER_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  applyGraphicsPreset,
  clampBotSetupCounts,
  effectiveBattleGain,
  effectiveMusicGain,
  effectiveUiSfxGain,
  isBattleAudioWanted,
  resolveEffectiveGraphicsRuntime,
} from '../client/src/core/game_settings.ts';
import {
  graphicsQualityPreference,
  resolveEffectiveQuality,
  saveGraphicsQualityPreference,
} from '../client/src/rendering/graphics_quality.ts';
import {
  DEFAULT_SUPPORTED_ACTIONS,
  bindMovementKey,
  bindSettingsKey,
  detectControlConflicts,
  resetSupportedSettings,
  setSettingsFlag,
} from '../client/src/features/settings/controls_bindings.js';
import { M82MenuAudio } from '../client/src/audio/menu_audio.js';
import { NativeBattleAudio } from '../client/src/audio/battle_audio.js';
import { BattleInput } from '../client/src/gameplay/battle_input.js';
import { nativeInputOptions } from '../client/src/gameplay/input_options.js';
import { SpriteSurface } from '../client/src/rendering/sprite_surface.js';
import { RoboWorld } from '../client/src/rendering/robo_world.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    dump: () => Object.fromEntries(map.entries()),
  };
}

class FakeEventTarget {
  constructor() { this._listeners = new Map(); }
  addEventListener(type, fn) {
    if (!this._listeners.has(type)) this._listeners.set(type, new Set());
    this._listeners.get(type).add(fn);
  }
  removeEventListener(type, fn) { this._listeners.get(type)?.delete(fn); }
  dispatchEvent(event) {
    const list = this._listeners.get(event.type);
    if (!list) return;
    for (const fn of [...list]) fn(event);
  }
}

class FakeElement extends FakeEventTarget {
  constructor(tag, doc) {
    super();
    this.tagName = tag.toUpperCase();
    this.ownerDocument = doc;
    this.children = [];
    this.parentNode = null;
    this.style = {
      setProperty: (k, v) => { this.style[k] = v; },
      removeProperty: k => { delete this.style[k]; },
    };
    this.dataset = {};
    this.attributes = {};
    this._classes = new Set();
    this.classList = {
      add: (...cls) => cls.forEach(c => this._classes.add(c)),
      remove: (...cls) => cls.forEach(c => this._classes.delete(c)),
      contains: c => this._classes.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !this._classes.has(c) : !!force;
        if (next) this._classes.add(c); else this._classes.delete(c);
        return next;
      },
    };
    this.hidden = false;
    this.disabled = false;
    this.checked = false;
    this.value = '';
    this.textContent = '';
    this.tabIndex = 0;
  }
  get className() { return [...this._classes].join(' '); }
  set className(v) { this._classes = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] ?? null; }
  append(...nodes) {
    for (const n of nodes) {
      if (!n) continue;
      if (typeof n === 'string') { this.textContent += n; continue; }
      n.parentNode = this;
      this.children.push(n);
    }
  }
  replaceChildren(...nodes) {
    for (const c of this.children) c.parentNode = null;
    this.children = [];
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    this.parentNode = null;
  }
  contains(node) {
    let cur = node;
    while (cur) { if (cur === this) return true; cur = cur.parentNode; }
    return false;
  }
  focus() { if (this.ownerDocument) this.ownerDocument.activeElement = this; }
  querySelectorAll(selector) {
    const out = [];
    const visit = el => {
      for (const child of el.children) {
        if (matchesSimpleSelector(child, selector)) out.push(child);
        visit(child);
      }
    };
    visit(this);
    return out;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
}

function matchesSimpleSelector(el, selector) {
  return selector.split(',').some(part => {
    const s = part.trim();
    if (!s) return false;
    if (s.startsWith('[data-testid=')) {
      const m = /\[data-testid="([^"]+)"\]/.exec(s);
      return m && el.dataset.testid === m[1];
    }
    if (s === '[data-focus-key],[data-testid]' || s === '[data-focus-key]') return Boolean(el.dataset.focusKey);
    if (s === '[data-testid]') return Boolean(el.dataset.testid);
    if (s === 'filter') return el.tagName === 'FILTER';
    if (s.startsWith('.')) return el.classList.contains(s.slice(1));
    const tagMatch = /^([a-z0-9]+)/i.exec(s);
    if (tagMatch && el.tagName !== tagMatch[1].toUpperCase()) return false;
    if (s.includes(':not(:disabled)') && el.disabled) return false;
    return true;
  });
}

function createFakeDom() {
  const win = new FakeEventTarget();
  const doc = new FakeEventTarget();
  doc.defaultView = win;
  doc.hidden = false;
  doc.visibilityState = 'visible';
  doc.activeElement = null;
  doc.createElement = tag => new FakeElement(tag, doc);
  doc.createElementNS = (_ns, tag) => new FakeElement(tag, doc);
  doc.body = new FakeElement('body', doc);
  return { win, doc };
}

// ============================================================================
// 1. Graphics Settings Store, Presets, Adaptive Quality & Persistence
// ============================================================================
{
  const storage = createMemoryStorage();
  const store = new GameSettingsStore(storage);
  assert.deepEqual(store.get(), DEFAULT_GAME_SETTINGS);

  // Medium preset support in graphics_quality.ts
  saveGraphicsQualityPreference('medium', storage);
  assert.equal(graphicsQualityPreference(storage), 'medium');
  assert.equal(resolveEffectiveQuality('medium', 'high', 30), 'medium');
  assert.equal(resolveEffectiveQuality('auto', 'high', 25), 'low');
  assert.equal(resolveEffectiveQuality('auto', 'low', 8), 'high');
  assert.equal(resolveEffectiveQuality('auto', 'medium', 16), 'medium');

  // Apply presets & individual overrides
  const lowPreset = store.updateGraphics({ preset: 'low' }, { applyPresetDefaults: true }).graphics;
  assert.equal(lowPreset.preset, 'low');
  assert.equal(lowPreset.fpsLimit, 30);
  assert.equal(lowPreset.renderScale, 0.75);
  assert.equal(lowPreset.textureQuality, 'low');
  assert.equal(lowPreset.effectsQuality, 'low');
  assert.equal(lowPreset.particleDensity, 0.25);
  assert.equal(lowPreset.screenShake, false);

  const medPreset = store.updateGraphics({ preset: 'medium' }, { applyPresetDefaults: true }).graphics;
  assert.equal(medPreset.fpsLimit, 60);
  assert.equal(medPreset.textureQuality, 'medium');
  assert.equal(medPreset.effectsQuality, 'medium');
  assert.equal(medPreset.particleDensity, 0.5);
  assert.equal(medPreset.screenShake, true);

  // Custom FPS 120, renderScale 1.25, toggles
  const custom = store.updateGraphics({
    preset: 'high',
    fpsLimit: 120,
    renderScale: 1.25,
    textureQuality: 'high',
    effectsQuality: 'medium',
    particleDensity: 0.75,
    screenShake: false,
    damageNumbers: false,
  }).graphics;
  const runtime = resolveEffectiveGraphicsRuntime(custom, true, 1.5);
  assert.equal(runtime.qualityTier, 'high'); // Explicit high ignores adaptiveLowQuality
  assert.equal(runtime.fpsLimit, 120);
  assert.equal(runtime.minFrameIntervalMs, 7);
  assert.equal(runtime.pixelRatio, 1.88);
  assert.equal(runtime.textureFiltering, 'linear');
  assert.equal(runtime.colorFiltersEnabled, true);
  assert.equal(runtime.screenShake, false);
  assert.equal(runtime.damageNumbers, false);

  // Auto preset with adaptiveLowQuality drops runtime safely
  const autoSettings = applyGraphicsPreset(custom, 'auto');
  const autoLow = resolveEffectiveGraphicsRuntime(autoSettings, true, 2);
  assert.equal(autoLow.qualityTier, 'low');
  assert.equal(autoLow.fpsLimit, 30);
  assert.equal(autoLow.textureFiltering, 'nearest');
  assert.equal(autoLow.colorFiltersEnabled, false);
  assert.ok(autoLow.maxActiveEffects <= 48);

  // Reload persistence & legacy sync
  assert.ok(storage.getItem(SETTINGS_STORAGE_KEY));
  assert.equal(storage.getItem(LEGACY_QUALITY_STORAGE_KEY), 'high');
  assert.equal(storage.getItem(LEGACY_RENDERER_STORAGE_KEY), 'auto');
  const reloaded = new GameSettingsStore(storage);
  assert.equal(reloaded.get().graphics.fpsLimit, 120);
  assert.equal(reloaded.get().graphics.damageNumbers, false);
  assert.equal(reloaded.get().graphics.screenShake, false);

  // Per-account persistence across re-login
  store.setAccountId(1001);
  store.updateGraphics({ fpsLimit: 60, damageNumbers: true });
  store.setAccountId(2002);
  store.updateGraphics({ fpsLimit: 30, damageNumbers: false });
  store.setAccountId(1001);
  assert.equal(store.get().graphics.fpsLimit, 60);
  assert.equal(store.get().graphics.damageNumbers, true);
  store.setAccountId(2002);
  assert.equal(store.get().graphics.fpsLimit, 30);
  assert.equal(store.get().graphics.damageNumbers, false);

  // Reset section & reset all
  store.resetAll();
  assert.deepEqual(store.get(), DEFAULT_GAME_SETTINGS);
}

// ============================================================================
// 2. Live Renderer & Damage Numbers Hooks (SpriteSurface & RoboWorld)
// ============================================================================
{
  // Canvas2D SpriteSurface applies textureFiltering & imageSmoothingQuality + colorFiltersEnabled
  const drawCalls = [];
  const fakeCtx = {
    imageSmoothingEnabled: true,
    imageSmoothingQuality: 'high',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    save() {},
    restore() {},
    translate() {},
    rotate() {},
    transform() {},
    scale() {},
    setTransform() {},
    fillRect() {},
    drawImage() {
      drawCalls.push({
        smoothing: this.imageSmoothingEnabled,
        quality: this.imageSmoothingQuality,
      });
    },
  };
  const fakeCanvas = {
    width: 100,
    height: 100,
    getContext: type => (type === '2d' ? fakeCtx : null),
  };
  const surface = new SpriteSurface(fakeCanvas, { forceCanvas: true });
  surface.setRenderOptions({ textureFiltering: 'nearest', imageSmoothingQuality: 'low', colorFiltersEnabled: false });
  surface.draw({ width: 32, height: 32 }, { sw: 32, sh: 32, x: 10, y: 10 });
  assert.equal(drawCalls[0].smoothing, false);
  let directRan = false;
  const cmResult = surface.withColorMatrix([1], () => { directRan = true; });
  assert.equal(directRan, true);
  assert.equal(cmResult.applied, false);

  surface.setRenderOptions({ textureFiltering: 'linear', imageSmoothingQuality: 'medium', colorFiltersEnabled: true });
  surface.draw({ width: 32, height: 32 }, { sw: 32, sh: 32, x: 10, y: 10 });
  assert.equal(drawCalls[1].smoothing, true);
  assert.equal(drawCalls[1].quality, 'medium');
  assert.equal(surface.snapshot().textureFiltering, 'linear');
  assert.equal(surface.snapshot().imageSmoothingQuality, 'medium');
  assert.equal(surface.snapshot().colorFiltersEnabled, true);

  // RoboWorld respects damageNumbersEnabled toggle immediately
  const fakeView = {
    damageNumbersEnabled: false,
    roboCamera: { snapshot: () => ({ beginX: 0, beginY: 0, viewWidth: 1000, viewHeight: 800 }) },
    surface: { releaseTexture() {} },
    drawFrame() { return true; },
  };
  const world = new RoboWorld(fakeView);
  world.consume([{ kind: 'hpChange', position: { x: 100, y: 100 }, receivedAt: 1000, packet: { delta: -120 } }]);
  assert.equal(world.floats.length, 0);
  fakeView.damageNumbersEnabled = true;
  world.consume([{ kind: 'hpChange', position: { x: 100, y: 100 }, receivedAt: 1000, packet: { delta: -120 } }]);
  assert.equal(world.floats.length, 1);
  fakeView.damageNumbersEnabled = false;
  world.drawFloats(1050);
  assert.equal(world.floats.length, 0);
}

// ============================================================================
// 3. Live Audio Output & Gain (M82MenuAudio + NativeBattleAudio)
// ============================================================================
{
  const storage = createMemoryStorage();
  const store = new GameSettingsStore(storage);

  // Stub global Audio for M82MenuAudio
  const audioInstances = [];
  const prevAudio = globalThis.Audio;
  globalThis.Audio = class FakeAudio extends FakeEventTarget {
    constructor(url) {
      super();
      this.src = url;
      this.loop = false;
      this.preload = 'auto';
      this.volume = 1;
      this.paused = true;
      this.currentTime = 0;
      audioInstances.push(this);
    }
    play() { this.paused = false; return Promise.resolve(); }
    pause() { this.paused = true; }
    removeAttribute(name) { if (name === 'src') this.src = ''; }
    load() {}
  };

  try {
    const host = new FakeEventTarget();
    const button = {disabled: false, closest: () => button};
    host.contains = node => node === button;
    const menuAudio = new M82MenuAudio({ host, settingsStore: store });
    menuAudio.catalog = {
      screens: { lobby: 'bgm_lobby', room: 'room' },
      assets: {
        bgm_lobby: { url: '/audio/lobby.mp3' },
        room: { url: '/audio/gameroom.mp3' },
        common: { url: '/audio/click.mp3' },
        levelUp: { url: '/audio/level-up.mp3' },
      },
    };
    menuAudio.unlocked = true;
    menuAudio.setScreen('lobby', 'lobby');
    assert.equal(menuAudio.music.paused, false);
    assert.ok(Math.abs(menuAudio.music.volume - 0.25) < 1e-6); // 0.5 * 1.0 * 0.5

    // Change Master volume to 50% -> music volume drops to 0.125 live!
    store.updateAudio({ masterVolume: 50 });
    assert.ok(Math.abs(menuAudio.music.volume - 0.125) < 1e-6);

    host.dispatchEvent({type: 'pointerdown', target: button});
    host.dispatchEvent({type: 'pointermove', target: button});
    host.dispatchEvent({type: 'click', target: button});
    assert.equal(audioInstances.length, 1);

    // The explicit level-up cue still uses the UI SFX volume.
    menuAudio.effect('levelUp');
    const sfxVoice = audioInstances.at(-1);
    assert.ok(Math.abs(sfxVoice.volume - 0.3) < 1e-6);

    // Global Mute pauses music and stops active SFX immediately!
    store.updateAudio({ muted: true });
    assert.equal(menuAudio.music.volume, 0);
    assert.equal(menuAudio.music.paused, true);
    assert.equal(menuAudio.voices.size, 0);

    // Legacy audio key stays synced for companion_feedback.js
    const legacyAudio = JSON.parse(storage.getItem(LEGACY_AUDIO_STORAGE_KEY));
    assert.equal(legacyAudio.muted, true);
    assert.equal(legacyAudio.musicVolume, 0);
    assert.equal(legacyAudio.effectsVolume, 0);

    // Unmute restores playback & volume
    store.updateAudio({ muted: false, masterVolume: 80, musicVolume: 100, effectsVolume: 50 });
    assert.equal(menuAudio.music.paused, false);
    assert.ok(Math.abs(menuAudio.music.volume - effectiveMusicGain(store.get().audio)) < 1e-6);
    assert.ok(Math.abs(effectiveUiSfxGain(store.get().audio) - 0.4) < 1e-6);

    menuAudio.setScreen('room', 'room');
    assert.equal(menuAudio.music, null);

    menuAudio.dispose();
  } finally {
    globalThis.Audio = prevAudio;
  }

  // NativeBattleAudio live WebAudio master.gain.value integration
  const prevAudioCtx = globalThis.AudioContext;
  const createdGains = [];
  globalThis.AudioContext = class FakeAudioContext {
    constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
    async resume() { this.state = 'running'; }
    createGain() {
      const g = { gain: { value: 1 }, connect() {}, disconnect() {} };
      createdGains.push(g);
      return g;
    }
    createAnalyser() { return { fftSize: 1024, connect() {}, getFloatTimeDomainData() {} }; }
    createStereoPanner() { return { pan: { value: 0 }, connect() {}, disconnect() {} }; }
    createBufferSource() {
      return { buffer: null, loop: false, connect() {}, disconnect() {}, start() {}, stop() {} };
    }
    async decodeAudioData(d) { return { duration: 0.5, data: d }; }
  };

  try {
    const fakeStore = {
      audio: new Map([['/sfx/boom.mp3', { duration: 0.4 }]]),
      source: () => ({ exists: true, url: '/sfx/boom.mp3', logical: 'boom', sha256: 'abc' }),
      loadAudio: async () => ({ duration: 0.4 }),
      recordMissing() {},
      sceneId: 1,
    };
    const battleAudio = new NativeBattleAudio(fakeStore, () => ({ listener: { x: 100, y: 100 }, left: 0, top: 0, width: 800, height: 600 }));
    battleAudio.applyAudioSettings(store.get().audio); // master 80, sfx 50 -> gain = 0.5 * 0.8 * 0.5 = 0.2
    await battleAudio.setEnabled(true);
    assert.ok(Math.abs(battleAudio.master.gain.value - 0.2) < 1e-6);
    assert.ok(Math.abs(battleAudio.master.gain.value - effectiveBattleGain(store.get().audio)) < 1e-6);

    const playedId = await battleAudio.play('boom', { x: 120, y: 100 });
    assert.ok(playedId > 0);

    // Adjust volume live -> master.gain updates immediately!
    store.updateAudio({ masterVolume: 100, effectsVolume: 100 });
    battleAudio.applyAudioSettings(store.get().audio);
    assert.ok(Math.abs(battleAudio.master.gain.value - 0.5) < 1e-6);

    // Mute -> gain drops to 0 immediately & play() is refused!
    store.updateAudio({ muted: true });
    battleAudio.applyAudioSettings(store.get().audio);
    assert.equal(battleAudio.master.gain.value, 0);
    assert.equal(isBattleAudioWanted(store.get().audio), false);
    const mutedPlay = await battleAudio.play('boom', { x: 120, y: 100 });
    assert.equal(mutedPlay, null);
  } finally {
    globalThis.AudioContext = prevAudioCtx;
  }
}

// ============================================================================
// 4. Controls: Rebinding, Conflict Detection, BattleInput Live Keys & Sensitivity
// ============================================================================
{
  // Q (81) and Right Click (1001) are enabled in DEFAULT_SUPPORTED_ACTIONS
  assert.ok(DEFAULT_SUPPORTED_ACTIONS.includes(81));
  assert.ok(DEFAULT_SUPPORTED_ACTIONS.includes(1001));

  // Action key conflict with active action throws; disabled native key (e.g. G=71) does NOT deadlock!
  assert.throws(
    () => bindSettingsKey([], 82, 69, { supportedActions: DEFAULT_SUPPORTED_ACTIONS, movementKeys: DEFAULT_MOVEMENT_KEYS }),
    /Skill 2/,
  );
  const boundToG = bindSettingsKey([], 82, 71, { supportedActions: DEFAULT_SUPPORTED_ACTIONS, movementKeys: DEFAULT_MOVEMENT_KEYS });
  assert.deepEqual(boundToG, ['82-71']);
  assert.equal(nativeInputOptions({ options: { keyBoardSet: boundToG } }).byKey.get(71), 82);

  // Binding Auto-Fire (1001) to F (70) must work in battle (must not collide with unimplemented native action 70)
  const autoToF = bindSettingsKey([], 1001, 70, { supportedActions: DEFAULT_SUPPORTED_ACTIONS, movementKeys: DEFAULT_MOVEMENT_KEYS });
  assert.deepEqual(autoToF, ['1001-70']);
  const autoToFOpts = nativeInputOptions({ options: { keyBoardSet: autoToF } });
  assert.equal(autoToFOpts.byKey.get(70), 1001);
  assert.equal(autoToFOpts.byKey.get(1001), undefined);

  // Duplicate active mappings still disable the bound key (never double-fire)
  const dupActiveOpts = nativeInputOptions({ options: { keyBoardSet: ['82-70', '1001-70'] } });
  assert.equal(dupActiveOpts.byKey.get(70), undefined);

  // Action key conflict with movement key throws clear message!
  assert.throws(
    () => bindSettingsKey([], 82, 87, { supportedActions: DEFAULT_SUPPORTED_ACTIONS, movementKeys: DEFAULT_MOVEMENT_KEYS }),
    /Phím không được phép|di chuyển/,
  );
  // If user moves 'up' to KeyI, binding Skill 1 to KeyI is blocked by movement conflict!
  const ijkl = { up: 'KeyI', down: 'KeyK', left: 'KeyJ', right: 'KeyL' };
  assert.throws(
    () => bindSettingsKey([], 82, 73, { supportedActions: DEFAULT_SUPPORTED_ACTIONS, movementKeys: ijkl }),
    /di chuyển \(Đi lên\)/,
  );

  // Movement key conflict against active action key throws clear message!
  assert.throws(
    () => bindMovementKey(DEFAULT_MOVEMENT_KEYS, 'up', 'KeyE', { keyBoardSet: [], supportedActions: DEFAULT_SUPPORTED_ACTIONS }),
    /Skill 2/,
  );
  // Movement key conflict against another movement direction throws!
  assert.throws(
    () => bindMovementKey(DEFAULT_MOVEMENT_KEYS, 'up', 'KeyS', { keyBoardSet: [], supportedActions: DEFAULT_SUPPORTED_ACTIONS }),
    /Đi xuống/,
  );

  // Conflict detector reports action + movement overlap
  const conflicts = detectControlConflicts(['82-73'], ijkl, DEFAULT_SUPPORTED_ACTIONS);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].keyLabel, 'I');
  assert.deepEqual(conflicts[0].owners, ['Skill 1', 'Di chuyển (Đi lên)']);

  // Reset supported settings preserves unsupported native keys
  const resetOpts = resetSupportedSettings({ keyBoardSet: ['82-71', '72-75'], skillSlot: [] });
  assert.deepEqual(resetOpts.keyBoardSet, ['72-75']);
  assert.deepEqual(resetOpts.skillSlot, [10, 1, 2, 4]);

  // BattleInput live movement rebinding + releaseAll on settings change + aimSensitivity clamping
  const { win, doc } = createFakeDom();
  const canvas = doc.createElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 });
  const storage = createMemoryStorage();
  const store = new GameSettingsStore(storage);
  const moves = [];
  const fakeClient = {
    generation: 1,
    state: { meta: { settings: { options: { keyBoardSet: [], skillSlot: [10, 1, 2, 4] } } } },
    combat: {
      selfObjectId: 1,
      actors: { '1': { objectId: 1, lifeEpoch: 1, dead: false, removed: false, hp: 1000, maxHp: 1000, mp: 100, camp: 1, x: 400, y: 300 } },
      objects: {},
      skills: { '1': {} },
      result: null,
    },
    canControl: () => true,
    move: dir => moves.push(dir),
    useSkill: () => true,
  };
  const input = new BattleInput({
    canvas,
    client: fakeClient,
    worldPoint: (x, y) => ({ x, y }),
    getGeometry: () => ({ width: 2400, height: 2400, visibleToSelf: () => true, skillCatalog: {}, buffCatalog: {} }),
    now: () => 1000,
    settingsStore: store,
  });
  assert.equal(input.activate(1000), true);

  // Default KeyW moves up (direction 1)
  win.dispatchEvent({ type: 'keydown', code: 'KeyW', key: 'w', target: canvas, preventDefault() {} });
  assert.equal(input.direction(), 1);

  // Rebind movement keys to IJKL mid-battle -> releases held KeyW (no stuck key!), activates KeyI immediately!
  store.updateControls({ movementKeys: ijkl });
  assert.equal(input.snapshot().keys.length, 0);
  assert.equal(input.snapshot().active, false);
  assert.equal(input.snapshot().lastReason, 'settings');

  // Re-activate after closing settings: KeyW no longer moves, KeyI moves up, ArrowUp still works as fallback!
  assert.equal(input.activate(1100), true);
  win.dispatchEvent({ type: 'keydown', code: 'KeyW', key: 'w', target: canvas, preventDefault() {} });
  assert.equal(input.direction(), 8); // NONE
  win.dispatchEvent({ type: 'keydown', code: 'KeyI', key: 'i', target: canvas, preventDefault() {} });
  assert.equal(input.direction(), 1); // UP
  win.dispatchEvent({ type: 'keyup', code: 'KeyI', key: 'i', target: canvas, preventDefault() {} });
  win.dispatchEvent({ type: 'keydown', code: 'ArrowUp', key: 'ArrowUp', target: canvas, preventDefault() {} });
  assert.equal(input.direction(), 1); // Arrow fallback still works!

  // Aim sensitivity: 1.0 is exact 1:1, 2.0 scales offset from center & clamps within canvas bounds (never off-screen!)
  input.pointerMove({ clientX: 500, clientY: 300 });
  assert.deepEqual(input.snapshot().aim, { x: 500, y: 300 });
  store.updateControls({ aimSensitivity: 2 });
  input.pointerMove({ clientX: 500, clientY: 300 });
  assert.deepEqual(input.snapshot().aim, { x: 600, y: 300 }); // 400 + (500-400)*2 = 600
  input.pointerMove({ clientX: 750, clientY: 300 });
  assert.deepEqual(input.snapshot().aim, { x: 800, y: 300 }); // Clamped strictly to canvas right edge!
  input.destroy();
}

// ============================================================================
// 5. Gameplay: Bot Count Clamping & End-to-End M81Settings UI Flows
// ============================================================================
{
  const desert = clampBotSetupCounts('test_desert', 4, 2, 1);
  assert.equal(desert.alliesCount, 0);
  assert.equal(desert.enemiesCount, 5);
  assert.equal(desert.level, 6);
  assert.equal(desert.limits.fixed, true);

  const regular = clampBotSetupCounts('pk_robo', 99, -3, 12);
  assert.equal(regular.alliesCount, 4);
  assert.equal(regular.enemiesCount, 0);
  assert.equal(regular.level, 6);
  assert.equal(regular.limits.fixed, false);

  // Full M81Settings UI mount test in fake DOM
  const { win, doc } = createFakeDom();
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevLoc = globalThis.location;
  globalThis.document = doc;
  globalThis.window = win;
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { href: 'http://localhost:8080/bangbang/html5/index.html', reload() {} },
  });

  try {
    const { M81Settings } = await import('../client/src/features/settings/settings.js');
    const { M85_SETTINGS_ASSETS } = await import('../client/src/resources/loaders/settings_assets.js');
    const { RoboHud } = await import('../client/src/rendering/robo_hud.js');

    // Verify subpath resolution of M85_SETTINGS_ASSETS
    assert.ok(M85_SETTINGS_ASSETS['settings.bg'].url.startsWith('/bangbang/html5/assets_m85/settings/'));

    // Verify RoboHud display modes
    const hudHost = doc.createElement('div');
    const hud = new RoboHud({ host: hudHost });
    assert.equal(hud.snapshot().hudMode, 'full');
    hud.setHudMode('compact');
    assert.equal(hud.root.dataset.hudMode, 'compact');
    hud.setHudMode('minimal');
    assert.equal(hud.snapshot().hudMode, 'minimal');
    hud.destroy();

    const host = doc.createElement('div');
    doc.body.append(host);
    const storage = createMemoryStorage();
    const store = new GameSettingsStore(storage);
    let savedOptions = null;
    let savedFlags = null;
    let savedBots = null;
    let releasedReasons = [];
    let closedCount = 0;
    const client = {
      generation: 1,
      state: {
        meta: {
          settings: {
            settingFlag: 0,
            options: { keyBoardSet: [], skillSlot: [10, 1, 2, 4] },
          },
        },
      },
      async savePlayerOptions(changes) {
        savedOptions = changes;
        // Simulate server updating client.state BEFORE throttled snapshot arrives!
        this.state.meta.settings.options = { ...this.state.meta.settings.options, ...changes };
      },
      async saveSettingFlags(flags) {
        savedFlags = flags;
        this.state.meta.settings.settingFlag = flags;
      },
      async saveBotSetup(payload) {
        savedBots = payload;
      },
    };
    const fakeBattleView = {
      roboSoundWanted: true,
      input: { releaseAll: reason => releasedReasons.push(reason) },
      audio: { setEnabled: async () => true },
    };

    const ui = new M81Settings({
      host,
      client,
      getBattleView: () => fakeBattleView,
      onClose: () => { closedCount++; },
      settingsStore: store,
    });

    // BEFORE server draft arrives: Graphics & Audio tabs are STILL editable (fixes root cause #2)!
    host.querySelector('[data-testid="tab-graphics"]').dispatchEvent({ type: 'click' });
    const fpsSelect = host.querySelector('[data-testid="m9-fps-limit"]');
    assert.ok(fpsSelect);
    assert.equal(fpsSelect.disabled, false);
    fpsSelect.value = '60';
    fpsSelect.dispatchEvent({ type: 'change' });
    assert.equal(store.get().graphics.fpsLimit, 60);

    // Toggle damage numbers & screen shake
    const dmgToggle = host.querySelector('[data-testid="m9-damage-numbers"]');
    dmgToggle.checked = false;
    dmgToggle.dispatchEvent({ type: 'change' });
    assert.equal(store.get().graphics.damageNumbers, false);

    // Switch to Audio tab: Mute + Master volume
    host.querySelector('[data-testid="tab-audio"]').dispatchEvent({ type: 'click' });
    const masterSlider = host.querySelector('[data-testid="m9-audio-master-volume"]');
    assert.ok(masterSlider);
    masterSlider.value = '40';
    masterSlider.dispatchEvent({ type: 'input' });
    assert.equal(store.get().audio.masterVolume, 40);

    // Now supply ready lobby snapshot with server settings & private bot setup
    ui.update({
      accountId: 77,
      phase: 'ready',
      play: {
        phase: 'lobby',
        busy: false,
        setup: { mode: 'pk_robo', allies: [5], enemies: [5, 5, 5], bot_ai_allies: 'legacy', bot_ai_enemies: 'legacy', quanvu_execute_hint: false },
      },
      multiplayer: { queue: { active: false } },
      meta: { settings: { settingFlag: 0, options: { keyBoardSet: [], skillSlot: [10, 1, 2, 4] } } },
    });

    // Switch to Other/Gameplay tab: change HUD mode & save private bot difficulty/count
    host.querySelector('[data-testid="tab-other"]').dispatchEvent({ type: 'click' });
    const hudSelect = host.querySelector('[data-testid="m9-hud-mode"]');
    hudSelect.value = 'compact';
    hudSelect.dispatchEvent({ type: 'change' });
    assert.equal(store.get().gameplay.hudMode, 'compact');

    const enemyDiff = host.querySelector('[data-testid="m9-bot-diff-enemy"]');
    enemyDiff.value = 'prov3';
    enemyDiff.dispatchEvent({ type: 'change' });
    const enemiesCount = host.querySelector('[data-testid="m9-bot-enemies"]');
    enemiesCount.value = '4';
    enemiesCount.dispatchEvent({ type: 'change' });
    await ui.saveBotSettings();
    assert.equal(savedBots.bot_ai_enemies, 'prov3');
    assert.deepEqual(savedBots.enemies, [5, 5, 5, 5]);

    // When multiplayer queue is active, private bot settings MUST be disabled!
    ui.update({
      accountId: 77,
      phase: 'ready',
      play: {
        phase: 'lobby',
        busy: false,
        setup: { mode: 'pk_robo', allies: [5], enemies: [5, 5, 5], bot_ai_allies: 'legacy', bot_ai_enemies: 'prov3', quanvu_execute_hint: false },
      },
      multiplayer: { queue: { active: true } },
      meta: { settings: { settingFlag: 0, options: { keyBoardSet: [], skillSlot: [10, 1, 2, 4] } } },
    });
    assert.equal(host.querySelector('[data-testid="m9-bot-diff-enemy"]').disabled, true);

    // Switch to Battle tab: edit Q (81) keybind & save even with stale outer snapshot (verifies live client.state fix!)
    host.querySelector('[data-testid="tab-battle"]').dispatchEvent({ type: 'click' });
    const qBtn = host.querySelector('[data-testid="m81-key-81"]');
    assert.equal(qBtn.disabled, false);
    ui.editKey(81, 84); // Bind Skill Guild (Q=81) to T(84)
    ui.draft.settingFlag = setSettingsFlag(ui.draft.settingFlag, 65536, true);
    await ui.applyAndClose();
    assert.deepEqual(savedOptions, { keyBoardSet: ['81-84'] });
    assert.equal(savedFlags, 65536);
    assert.equal(closedCount, 1);
    assert.ok(releasedReasons.includes('settings'));

    // Reset All to Defaults restores everything cleanly
    ui.resetAllDefaults();
    assert.deepEqual(store.get(), DEFAULT_GAME_SETTINGS);
    ui.dispose();
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    if (prevLoc === undefined) delete globalThis.location;
    else Object.defineProperty(globalThis, 'location', { configurable: true, value: prevLoc });
  }
}

console.log('M9_SETTINGS_TESTS_OK');
