import assert from 'node:assert/strict';
import { register } from 'node:module';
import { createRequire } from 'node:module';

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

const require = createRequire(import.meta.url);
const windowListeners = new Map();
globalThis.window ??= {
  location: { pathname: '/' },
  addEventListener(type, fn) {
    if (!windowListeners.has(type)) windowListeners.set(type, []);
    windowListeners.get(type).push(fn);
  },
  removeEventListener(type, fn) {
    const list = windowListeners.get(type);
    if (list) windowListeners.set(type, list.filter((f) => f !== fn));
  },
};

import { hydrateMissingFireSounds } from '../client/src/resources/battle_catalog_loader.js';
import { NativeBattleAudio } from '../client/src/audio/battle_audio.js';
import { BattleInput } from '../client/src/gameplay/battle_input.js';
import { GameSettingsStore, SETTINGS_STORAGE_KEY } from '../client/src/core/game_settings.ts';
import { loadOrganizedAssetOverrides } from '../client/src/resources/loaders/custom_tanks.js';
import { encodeSurrender } from '../client/src/network/codecs/scene_codecs.js';
import { M3Connection } from '../client/src/network/handlers/room_handler.js';
import { canSurrenderBattle } from '../client/src/gameplay/game_modes.js';
import { BattleEffects } from '../client/src/rendering/battle_effects.js';
import { applyCombatPacket, createCombatState, takeCombatEffects } from '../client/src/gameplay/combat_state.js';
import { selectionMode } from '../client/src/gameplay/tank_registry.js';
import {
  songokuEvolutionStatus, songokuBeamFrames, SongokuBeams,
  SongokuKiBursts, songokuBurstPalette, SONGOKU_BURST_VISUAL_MS,
} from '../client/src/rendering/songoku_visuals.js';

function createMemoryStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

// 1. Firing sound catalog hydration fills missing fire SFX including Songoku 490 & Iron Man 70001
{
  const mockCatalog = {
    assets: {
      'zh_CN/sound/bullet/paodan_putong.mp3': { url: '/rez/zh_CN/sound/bullet/paodan_putong.mp3', exists: true, sha256: 'a'.repeat(64) },
      'zh_CN/sound/bullet/paodan_laser.mp3': { url: '/rez/zh_CN/sound/bullet/paodan_laser.mp3', exists: true, sha256: 'b'.repeat(64) },
      'zh_CN/sound/bullet/paodan_jiguangpao.mp3': { url: '/rez/zh_CN/sound/bullet/paodan_jiguangpao.mp3', exists: true, sha256: 'c'.repeat(64) },
    },
    exhibits: {
      '1': { nId: 1, resources: {} },
      '490': { nId: 490, resources: {} },
      '70001': { nId: 70001, resources: {} },
      '61001': { nId: 61001, szFireSound: 'paodan_jiguangpao.mp3', resources: {} },
    },
  };
  hydrateMissingFireSounds(mockCatalog);
  assert.equal(mockCatalog.exhibits['490'].resources.szFireSound.url, '/rez/zh_CN/sound/bullet/paodan_laser.mp3');
  assert.equal(mockCatalog.exhibits['70001'].resources.szFireSound.url, '/rez/zh_CN/sound/bullet/paodan_laser.mp3');
  assert.equal(mockCatalog.exhibits['1'].resources.szFireSound.url, '/rez/zh_CN/sound/bullet/paodan_putong.mp3');
  assert.equal(mockCatalog.exhibits['61001'].resources.szFireSound.url, '/rez/zh_CN/sound/bullet/paodan_jiguangpao.mp3');
}

// 2. NativeBattleAudio throttles duplicate fire SFX within 40ms per caster+sound
{
  const started = [];
  const fakeBuffer = { duration: 0.25 };
  const fakeStore = { audio: new Map([['/rez/fire.mp3', fakeBuffer]]), source: (r) => r, recordMissing() {} };
  const audio = new NativeBattleAudio(fakeStore, () => ({ listener: { x: 500, y: 500 }, left: 0, top: 0, width: 1000, height: 600 }));
  audio.context = {
    state: 'running',
    destination: {},
    createGain: () => ({ gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {} }, connect() {} }),
    createStereoPanner: () => ({ pan: { value: 0 }, connect() {} }),
    createBufferSource: () => ({ buffer: null, loop: false, connect() {}, start() { started.push(performance.now()); }, stop() {} }),
  };
  audio.enabled = true;
  audio.master = { gain: { value: 1 }, connect() {} };
  const asset = { url: '/rez/fire.mp3', exists: true };
  await audio.play(asset, { x: 500, y: 500 }, { kind: 'fire', casterId: 10 });
  await audio.play(asset, { x: 500, y: 500 }, { kind: 'fire', casterId: 10 });
  assert.equal(started.length, 1);
  // Different caster is not throttled
  await audio.play(asset, { x: 500, y: 500 }, { kind: 'fire', casterId: 11 });
  assert.equal(started.length, 2);
  const firstImpact = await audio.play(asset, {x: 500, y: 500}, {kind: 'map-npc-hp', objectId: 1});
  assert.ok(firstImpact);
  assert.equal(audio.history.at(-1).gain, .25);
  const secondImpact = await audio.play(asset, {x: 500, y: 500}, {kind: 'map-npc-hp', objectId: 2});
  assert.equal(secondImpact, null);
  assert.ok(await audio.play(asset, {x: 500, y: 500}, {kind: 'map-npc-break', objectId: 2}));
}

// 3. Aim is silent by default and explicitly enabled auto-fire survives respawn.
{
  const store = new GameSettingsStore(createMemoryStorage());
  assert.equal(store.get().gameplay.autoFire, false);
  const oldStorage = createMemoryStorage();
  oldStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({
    version: 2, gameplay: {autoFire: true, hudMode: 'compact'}, audio: {musicVolume: 27},
  }));
  const migrated = new GameSettingsStore(oldStorage);
  assert.equal(migrated.get().gameplay.autoFire, false);
  assert.equal(migrated.get().gameplay.hudMode, 'compact');
  assert.equal(migrated.get().audio.musicVolume, 27);
  migrated.updateGameplay({autoFire: true});
  assert.equal(new GameSettingsStore(oldStorage).get().gameplay.autoFire, true);

  let nowMs = 1000;
  let lifeEpoch = 1;
  let selfDead = false;
  const fires = [];
  const skills = [];
  const actors = {
    '1': { objectId: 1, tankId: 10000042, camp: 1, x: 500, y: 500, dead: false, removed: false, hp: 1000, buffs: {}, lifeEpoch: 1 },
    '2': { objectId: 2, tankId: 10000019, camp: 2, x: 1100, y: 500, dead: false, removed: false, hp: 1000, buffs: {}, lifeEpoch: 1 },
  };
  const fakeClient = {
    generation: 1,
    state: {
      phase: 'ready',
      play: { phase: 'scene', scene: { sceneId: 9, mapId: 7 } },
      combat: null,
    },
    canControl: () => !selfDead,
    stopMove: () => true,
    useSkill: (slot, targetId, x, y) => { skills.push({ slot, targetId, x, y }); return true; },
    basicFire: (x, y) => { fires.push({ x, y }); return true; },
  };
  const catalog = {
    skills: {
      '316100': { nId: 316100, iSType: 1, iRange: 600, iCoolTime: 500 },
      '316201': { nId: 316201, iSType: 3, iRange: 432, iCoolTime: 6000, hybridTarget: true, iSelectLimit: 11 },
    },
  };
  const geometry = {
    width: 1600, height: 1200,
    skillCatalog: catalog.skills,
    clampTank: (p) => p,
    canWalkTo: () => true,
    nextStep: () => null,
    visibleToSelf: () => true,
  };
  fakeClient.sceneAssets = { catalog, supported: true };
  fakeClient.combat = fakeClient.state.combat = {
    selfObjectId: 1,
    selfFireRate: 400,
    fireReadyAt: 0,
    clock: { serverTimeMs: 1000, receivedAt: 1000 },
    actors: actors,
    objects: {},
    skills: {
      '1': {
        '0': { skillId: 316100, slot: 0, count: -1, endTime: '0', nextChargeTime: '0' },
        '1': { skillId: 316201, slot: 1, count: -1, endTime: '0', nextChargeTime: '0' },
      },
    },
  };
  const canvasListeners = new Map();
  const fakeCanvas = {
    addEventListener(type, fn) {
      if (!canvasListeners.has(type)) canvasListeners.set(type, []);
      canvasListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = canvasListeners.get(type);
      if (list) canvasListeners.set(type, list.filter((f) => f !== fn));
    },
    focus() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1600, height: 1200 }),
  };
  const input = new BattleInput({
    canvas: fakeCanvas,
    client: fakeClient,
    worldPoint: (x, y) => ({ x, y }),
    getGeometry: () => geometry,
    settingsStore: store,
    now: () => nowMs,
  });
  const basicFires = () => skills.filter((s) => s.slot === 0);
  input.pointerMove({ clientX: 800, clientY: 500 });
  input.active = true;

  assert.equal(input.snapshot().autoFire, false);
  input.tick(nowMs);
  assert.equal(basicFires().length, 0);

  store.updateGameplay({autoFire: true});
  assert.equal(input.snapshot().autoFire, true);
  input.tick(nowMs);
  assert.equal(basicFires().length, 1);

  // Death stops firing, respawn keeps autoFire=true
  selfDead = true;
  actors['1'].dead = true;
  nowMs += 500;
  input.tick(nowMs);
  assert.equal(basicFires().length, 1);

  selfDead = false;
  actors['1'].dead = false;
  lifeEpoch += 1;
  actors['1'].lifeEpoch = lifeEpoch;
  nowMs += 500;
  input.activate(nowMs);
  input.tick(nowMs);
  assert.equal(basicFires().length, 2);

  // Songoku E ground teleport clamps to 432 without snapping to enemy at x=1100
  assert.equal(input.sendCast(1, nowMs, false, { x: 1000, y: 500 }), true);
  assert.equal(skills.at(-1).targetId, 0);
  assert.ok(Math.abs(skills.at(-1).x - 932) <= 2);
  assert.equal(input.sendCast(1, nowMs, false, { x: 1100, y: 500 }), true);
  assert.deepEqual(skills.at(-1), {slot: 1, targetId: 0, x: 932, y: 500});

  // Songoku E targeting valid enemy when hovered
  actors['2'].x = 700;
  assert.equal(input.sendCast(1, nowMs + 100, false, { x: 700, y: 500 }), true);
  assert.equal(skills.at(-1).targetId, 2);

  // Clicking the skill icon arms aim even when the keyboard slot quickcasts.
  const beforeAim = skills.length;
  assert.equal(input.castFromButton(1, nowMs), true);
  assert.equal(input.snapshot().buttonSelection, true);
  input.tick(nowMs);
  assert.equal(skills.length, beforeAim);
  input.pointerDown({type: 'mousedown', button: 0, clientX: 1150, clientY: 500});
  assert.deepEqual(skills.at(-1), {slot: 1, targetId: 0, x: 932, y: 500});
  assert.equal(skills.length, beforeAim + 1);
  assert.equal(input.snapshot().heldFire, false);
  assert.equal(input.snapshot().buttonSelection, false);

  input.castFromButton(1, nowMs);
  input.keyDown({code: 'Escape'});
  assert.equal(input.snapshot().buttonSelection, false);
  assert.equal(input.snapshot().active, true);

  // Manual right-click toggle updates persisted setting (mousedown on canvas + mouseup on window)
  for (const fn of canvasListeners.get('mousedown') || []) {
    fn({ type: 'mousedown', button: 2, clientX: 800, clientY: 500, shiftKey: false, preventDefault() {} });
  }
  for (const fn of windowListeners.get('mouseup') || []) {
    fn({ type: 'mouseup', button: 2, clientX: 800, clientY: 500, shiftKey: false, preventDefault() {} });
  }
  assert.equal(input.snapshot().autoFire, false);
  assert.equal(store.get().gameplay.autoFire, false);

  // The same two-click flow starts Luffy's hold on the battlefield.
  const steering = [];
  fakeClient.cacheSkillDestination = (x, y) => { steering.push([x, y]); return true; };
  actors['1'].tankId = 10000046;
  catalog.luffyCombat = {tankId: 10000046, space: 320201, markers: [null],
    stages: [{channelRange: 375, channelMs: 2800, channelAngle: 66}]};
  catalog.skills['320201'] = {nId: 320201, iSType: 1, iRangeLimit: 1};
  fakeClient.combat.skills['1']['2'] = {skillId: 320201, slot: 2, count: -1, endTime: '0', nextChargeTime: '0'};
  const beforeHold = skills.length;
  assert.equal(input.castFromButton(2, nowMs), true);
  assert.equal(skills.length, beforeHold);
  input.pointerDown({type: 'mousedown', button: 0, clientX: 1000, clientY: 500});
  assert.deepEqual(skills.at(-1), {slot: 2, targetId: 0, x: 875, y: 500});
  for (const fn of windowListeners.get('mouseup') || []) fn({type: 'mouseup', button: 0});
  assert.deepEqual(steering, [[-1, -1]]);
  input.destroy();
}

// 4. Songoku evolution status & sustained beam frames
{
  const kit = {
    stages: [
      { seconds: 0, level: 1, beamRange: 480, beamWidth: 72, chargeMs: 650, beamMs: 800 },
      { seconds: 15, level: 2, beamRange: 528, beamWidth: 96, chargeMs: 550, beamMs: 1000 },
      { seconds: 35, level: 4, beamRange: 576, beamWidth: 120, chargeMs: 450, beamMs: 1200 },
      { seconds: 60, level: 6, beamRange: 624, beamWidth: 144, chargeMs: 350, beamMs: 1400 },
      { seconds: 90, level: 8, beamRange: 706, beamWidth: 176, chargeMs: 250, beamMs: 1600 },
    ],
  };
  assert.ok(songokuEvolutionStatus(kit, 0, false).includes('0:15 match time'));
  assert.ok(songokuEvolutionStatus(kit, 0, false).includes('R Ki Burst'));
  assert.ok(songokuEvolutionStatus(kit, 0, true).includes('R evolve ready'));
  assert.ok(songokuEvolutionStatus(kit, 1, false).includes('0:35 match time'));
  assert.ok(songokuEvolutionStatus(kit, 2, false).includes('1:00 match time'));
  assert.ok(songokuEvolutionStatus(kit, 3, false).includes('1:30 match time'));
  assert.ok(songokuEvolutionStatus(kit, 4, false).includes('R Ki Burst'));

  assert.equal(selectionMode({ nId: 316402, iSType: 0, songokuV2: true }, 316402), 'server');
  assert.notEqual(songokuBurstPalette(0).mid, songokuBurstPalette(4).mid);
  const bursts = new SongokuKiBursts();
  const burstKit = {stages: [168, 192, 216, 240, 264].map(burstRadius => ({burstRadius}))};
  bursts.receive(1, 4, { x: 200, y: 300 }, 1000, burstKit);
  const burstDrawn = [];
  bursts.draw(1180, (item) => burstDrawn.push(item));
  assert.equal(burstDrawn.length, 2);
  assert.equal(burstDrawn[0].palette.mid, songokuBurstPalette(4).mid);
  assert.ok(burstDrawn[0].radius > 210 && burstDrawn[0].radius <= 264 && burstDrawn[0].alpha > 0);
  burstDrawn.length = 0;
  bursts.draw(1000 + SONGOKU_BURST_VISUAL_MS + 10, (item) => burstDrawn.push(item));
  assert.equal(burstDrawn.length, 0);
  assert.equal(bursts.active.length, 0);

  const seq = (len) => ({ frameMs: 50, frames: Array.from({ length: len }, () => ({ w: 64, h: 64 })) });
  const visuals = {
    stages: kit.stages.map(() => ({ chargeVisualScale: 1, impactVisualScale: 1 })),
    beam: { charge: seq(4), beam: seq(4), impact: seq(4), dissipate: seq(3) },
  };
  const framesSustained = songokuBeamFrames(visuals, 4, { x: 0, y: 0, endX: 600, endY: 0, width: 176 }, 1500, 0, 1600);
  assert.ok(framesSustained.some((f) => f.sequence === visuals.beam.beam));
  const framesDissipate = songokuBeamFrames(visuals, 4, { x: 0, y: 0, endX: 600, endY: 0, width: 176 }, 1620, 0, 1600);
  assert.ok(framesDissipate.some((f) => f.sequence === visuals.beam.dissipate));

  const beams = new SongokuBeams();
  beams.receive(1, 4, false, { x: 10, y: 10 }, { x: 500, y: 10 }, 1000, kit);
  const drawn = [];
  beams.draw(visuals, kit, 2500, (item) => drawn.push(item));
  assert.ok(drawn.some((item) => item.sequence === visuals.beam.beam));
}

{
  const kit = {tankId: 10000042, space: 316301, kiSplash: {template: 316107, radius: 144},
    stages: [168, 192, 216, 240, 264].map(burstRadius => ({burstRadius}))};
  const effects = new BattleEffects({catalog: {songokuCombat: kit, skills: {[kit.kiSplash.template]: {}}}});
  const state = createCombatState({sceneId: 101, characters: [{accountId: 1, tankId: kit.tankId}],
    self: {objectId: 7, accountId: 1, x: 1392, y: 852, hp: 1000}}, 1, 900);
  applyCombatPacket(state, {type: 'sceneUpdate', skills: [{casterId: 7, skillId: kit.space,
    isReady: 1, startX: 1392, startY: 852, x: 1700, y: 852}]}, 950);
  takeCombatEffects(state);
  const beamAim = state.actors[7].lastSkillAim;
  const impact = {x: 1392, y: 988};
  applyCombatPacket(state, {type: 'sceneUpdate', skills: [{casterId: 7, skillId: kit.kiSplash.template,
    isReady: 0, startX: impact.x, startY: impact.y, ...impact}]}, 1000);
  assert.equal(state.actors[7].lastSkillAim, beamAim);
  effects.consume(takeCombatEffects(state), state, null);
  const drawn = [];
  effects.songokuBursts.draw(1346, item => drawn.push(item));
  assert.ok(drawn.some(({x, y, radius, stage}) => x === impact.x && y === impact.y && radius === 144 && stage === 4));
}

// 5. Surrender wire encoding & HUD visibility
{
  const packet = encodeSurrender(1234, 1);
  assert.equal(packet instanceof Uint8Array, true);
  assert.ok(packet.byteLength >= 9);
  assert.equal(canSurrenderBattle({ roomType: 1, isLook: false }), true);
  assert.equal(canSurrenderBattle({ roomType: 1, isLook: true }), false);
  assert.equal(canSurrenderBattle({ roomType: 1, mode: 'test_desert' }), false);
  assert.equal(canSurrenderBattle({ roomType: 4, mapId: 201 }), true);
}

// 6. Organized asset override mock fetch remains uncached for custom fetchImpl while default fetch uses no-cache
{
  let count = 0;
  const mockFetch = async () => {
    count += 1;
    return { ok: true, json: async () => ({ schemaVersion: 1, mode: 'off', enabledTanks: [], bySourceUrl: {}, byLogical: {} }) };
  };
  await loadOrganizedAssetOverrides('/api/organized_assets/overrides.json', mockFetch);
  await loadOrganizedAssetOverrides('/api/organized_assets/overrides.json', mockFetch);
  assert.equal(count, 2);
}

// 7. M3Connection.surrenderBattle dispatches via this.gate.send, throttles duplicates, and blocks post-result
{
  const sentFrames = [];
  const mockConn = {
    state: {
      phase: 'ready',
      play: { phase: 'scene', scene: { sceneId: 909 }, room: { mode: 'pk_robo' } },
    },
    combat: { roomType: 2, mapId: 19, result: null },
    gate: { send: (frame) => sentFrames.push(frame) },
  };
  assert.equal(await M3Connection.prototype.surrenderBattle.call(mockConn, 1), true);
  assert.equal(sentFrames.length, 1);
  assert.equal(sentFrames[0] instanceof Uint8Array, true);
  assert.ok(sentFrames[0].byteLength >= 9);
  assert.equal(await M3Connection.prototype.surrenderBattle.call(mockConn, 1), false);
  assert.equal(sentFrames.length, 1);
  mockConn.surrenderPendingAt = 0;
  mockConn.combat = { result: { winner: 2 } };
  assert.equal(await M3Connection.prototype.surrenderBattle.call(mockConn, 1), false);
}

console.log('M122_FRONTEND_TESTS_OK');
