import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {
  SELECTABLE_MAP_CATALOG,
  RANDOM_MAP_MODES,
  TEAM_SIZE_OPTIONS,
  isRandomMode,
  isSelectableMode,
  getMapMeta,
  getSelectableMaps,
  pickRandomMap,
  validateMapSelection,
  mapPreviewAsset,
} from '../client/src/gameplay/game_modes.js';
import {
  ROOM_ACTIONS,
  encodeRoomsRequest,
  decodeRoomsPacket,
} from '../client/src/network/codecs/rooms_protocol.js';
import {SixcubeStream} from '../client/src/network/sixcube_stream.js';
import {Reader, Writer} from '../client/src/network/codecs/core_protocol.js';
import {sceneDependencies, M6Assets} from '../client/src/resources/battle_catalog_loader.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'assets', 'html5');

function testMapCatalogAndHiddenUnplayableMaps() {
  const multiplayerMaps = getSelectableMaps({multiplayer: true, includePractice: false});
  const allWithPractice = getSelectableMaps({multiplayer: false, includePractice: true});
  assert.equal(multiplayerMaps.length, 22, 'Expected exactly 22 selectable multiplayer PvP maps');
  assert.equal(allWithPractice.length, 23, 'Expected 22 PvP + 1 practice map');
  assert.deepEqual([...TEAM_SIZE_OPTIONS], [1, 3, 5]);

  // Verify category counts match original game inventory
  assert.equal(getSelectableMaps({category: 'pk', multiplayer: true}).length, 10);
  assert.equal(getSelectableMaps({category: 'occupy', multiplayer: true}).length, 5);
  assert.equal(getSelectableMaps({category: 'base', multiplayer: true}).length, 4);
  assert.equal(getSelectableMaps({category: 'escort', multiplayer: true}).length, 1);
  assert.equal(getSelectableMaps({category: 'death', multiplayer: true}).length, 2);

  // Unplayable / missing-asset (101) and incomplete-rule maps must NOT appear
  const hiddenIds = [80, 81, 82, 100, 101, 102, 103, 104, 130, 150, 166, 175, 190, 2002, 8000, 13101, 40000];
  const catalogIds = new Set(SELECTABLE_MAP_CATALOG.map(m => m.mapId));
  for (const id of hiddenIds) {
    assert.equal(catalogIds.has(id), false, `Unplayable map ${id} must be hidden from selectable catalog`);
    assert.equal(getMapMeta(id), null, `Unplayable map ${id} should not resolve as selectable meta`);
  }
  assert.equal(isSelectableMode('test', {multiplayer: false}), false);
  assert.equal(isSelectableMode('test_desert', {multiplayer: true}), false);
  assert.equal(isSelectableMode('test_desert', {multiplayer: false}), true);
  assert.equal(isRandomMode('random'), true);
  assert.equal(isRandomMode('pk_robo'), false);
}

function testRandomSelectionAndCompatibilityValidation() {
  // Deterministic RNG sweep over all random pools
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  for (const spec of RANDOM_MAP_MODES) {
    for (const size of [1, 3, 5]) {
      for (let i = 0; i < 20; i++) {
        const picked = pickRandomMap(spec.mode, {teamSize: size, multiplayer: true, rng});
        assert.ok(picked, `Random pool ${spec.mode} returned null`);
        assert.equal(picked.playable, true);
        assert.equal(picked.supportsMultiplayer, true);
        assert.notEqual(picked.mapId, 101);
        assert.notEqual(picked.mode, 'test_desert');
        assert.ok(picked.teamSizes.includes(size));
        if (spec.category !== 'all') assert.equal(picked.category, spec.category);
      }
    }
  }
  // excludeMapId avoids repeating current map when pool has >1 entries
  for (let i = 0; i < 15; i++) {
    const picked = pickRandomMap('random_death', {teamSize: 3, multiplayer: true, excludeMapId: 30, rng});
    assert.equal(picked.mapId, 40);
  }

  // Compatibility checks (1v1, 3v3, 5v5, bot counts, bot AI, multiplayer)
  assert.equal(validateMapSelection({mode: 'pk_robo', teamSize: 1, allies: [], enemies: [5], botAI: 'elite_v1', multiplayer: true}).ok, true);
  assert.equal(validateMapSelection({mode: 'pk_robo', teamSize: 3, allies: [5, 5], enemies: [5, 5, 5], botAI: 'legacy', multiplayer: true}).ok, true);
  assert.equal(validateMapSelection({mode: 'random_base', teamSize: 5, allies: [5, 5, 5, 5], enemies: [5, 5, 5, 5, 5], multiplayer: true}).ok, true);

  assert.equal(validateMapSelection({mode: 'pk_robo', teamSize: 2, multiplayer: true}).ok, false);
  assert.equal(validateMapSelection({mode: 'pk_robo', teamSize: 1, allies: [5], enemies: [5], multiplayer: true}).ok, false);
  assert.equal(validateMapSelection({mode: 'pk_robo', teamSize: 3, allies: [5, 5], enemies: [5, 5, 5, 5], multiplayer: true}).ok, false);
  assert.equal(validateMapSelection({mode: 'test_desert', multiplayer: true}).ok, false);
  assert.equal(validateMapSelection({mode: 'test_desert', botAI: 'elite_v1', multiplayer: false}).ok, false);
  assert.equal(validateMapSelection({mode: 'nonexistent_map', teamSize: 5, multiplayer: true}).ok, false);
}

function testRoomsProtocolSetMap() {
  assert.ok(ROOM_ACTIONS.includes('set_map'));
  const frame = encodeRoomsRequest('set_map', 'req-map-1', {mode: 'death_city', team_size: 3, revision: 7});
  const packets = [];
  const stream = new SixcubeStream(pkt => packets.push(pkt));
  stream.push(new Uint8Array([0, 0]));
  stream.push(frame);
  assert.equal(packets.length, 1);
  assert.equal(packets[0].msgId, 60006);
  const parsed = JSON.parse(new Reader(packets[0].payload, 60006).string());
  assert.deepEqual(parsed, {v: 1, request_id: 'req-map-1', action: 'set_map', revision: 7, mode: 'death_city', team_size: 3});

  // Invalid team_size or missing revision rejected by codec
  assert.throws(() => encodeRoomsRequest('set_map', 'req-bad-size', {mode: 'pk_robo', team_size: 2, revision: 1}));
  assert.throws(() => encodeRoomsRequest('set_map', 'req-no-rev', {mode: 'pk_robo', team_size: 3}));

  // Decode room reply carrying mode_key & team_size
  const seats = Array.from({length: 10}, (_, slot) => (
    slot === 0
      ? {slot: 0, camp: 1, kind: 'human', account_id: 1001, name: 'Host', level: 10, avatar_id: 1, tank_id: 10000019, tank_level: 5, external_id: 0, ready: true, connected: true}
      : {slot, camp: slot < 5 ? 1 : 2, kind: 'empty', account_id: 0, name: '', level: 0, avatar_id: 0, tank_id: 0, tank_level: 0, external_id: 0, ready: false, connected: false}
  ));
  const replyObj = {
    v: 1,
    request_id: 'req-map-1',
    action: 'set_map',
    ok: true,
    server_time_ms: 1700000000000,
    room: {
      room_id: 123456,
      code: '123456',
      owner_id: 1001,
      revision: 8,
      phase: 'waiting',
      ranked: false,
      map_id: 40,
      mode: 4,
      mode_key: 'death_city',
      team_size: 3,
      name: 'Sinh Tử Thành Tận Thế - thắng 2 vòng',
      room_type: 2,
      bot_ai_camps: {'1': 'legacy', '2': 'elite_v1'},
      seats,
      human_count: 1,
      bot_count: 0,
    },
    online: [],
    invites: [],
    queue: {active: false, status: 'idle', wait_remaining_ms: 0},
  };
  const payload = new Writer().string(JSON.stringify(replyObj)).finish();
  const decoded = decodeRoomsPacket({msgId: 60007, payload});
  assert.equal(decoded.rooms.room.map_id, 40);
  assert.equal(decoded.rooms.room.team_size, 3);
  assert.equal(decoded.rooms.room.mode_key, 'death_city');
}

function testPreviewAndMinimapAssetsOnDisk() {
  const m3 = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'm3_asset_catalog.json'), 'utf8'));
  const death = JSON.parse(fs.readFileSync(path.join(PUBLIC_DIR, 'm811_death_catalog.json'), 'utf8'));
  const mockAssets = {m3};
  for (const map of getSelectableMaps({multiplayer: true, includePractice: false})) {
    const preview = m3.maps?.[String(map.mapId)]?.preview;
    assert.ok(preview?.url, `Missing preview metadata for map ${map.mapId}`);
    const diskPath = path.join(ROOT, 'assets', preview.url.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(diskPath), `Preview image missing on disk: ${diskPath}`);
    const resolved = mapPreviewAsset(mockAssets, map.mapId);
    assert.equal(resolved?.src, preview.url, `mapPreviewAsset did not resolve url for map ${map.mapId}`);
  }
  for (const deathId of ['30', '40']) {
    const mini = death.hudMaps?.[deathId]?.minimap;
    assert.ok(mini?.url, `Missing death minimap metadata for map ${deathId}`);
    const miniPath = path.join(ROOT, 'assets', mini.url.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(miniPath), `Death minimap file missing for map ${deathId}: ${miniPath}`);
    const fallbackAssets = {
      m3: {maps: {}},
      loadingPresentation: {
        maps: {[deathId]: {name: `Death ${deathId}`, miniKey: `loading.map${deathId}Mini`}},
        assets: {[`loading.map${deathId}Mini`]: mini},
      },
    };
    const fallbackResolved = mapPreviewAsset(fallbackAssets, Number(deathId));
    assert.equal(fallbackResolved?.src, mini.url, `mapPreviewAsset miniKey fallback failed for map ${deathId}`);
  }
}

async function testSelectivePreBattlePreload() {
  // Build a multi-map, multi-tank catalog representing 4 maps & 4 tanks
  const makeMap = id => ({
    background: {url: `/maps/${id}/bg.png`, exists: true},
    sky: {url: `/maps/${id}/sky.png`, exists: true},
  });
  const makeTankManifest = (tankId, extId) => ({
    levelLooks: {
      [String(extId)]: {
        nativeSupport: 'ready',
        logicalResources: [`tank_${tankId}_skill_q`, `tank_${tankId}_fx`],
      },
    },
  });
  const makeAppearance = extId => ({
    body: {url: `/tanks/${extId}/body.png`},
    engine: {url: `/tanks/${extId}/engine.png`},
    cannon: {url: `/tanks/${extId}/cannon.png`},
  });

  const catalog = {
    maps: {'19': makeMap(19), '1': makeMap(1), '30': makeMap(30), '70': makeMap(70)},
    appearances: {'101': makeAppearance(101), '102': makeAppearance(102), '103': makeAppearance(103), '104': makeAppearance(104)},
    assets: {
      map_19_prop: {url: '/maps/19/prop.png', exists: true},
      map_1_prop: {url: '/maps/1/prop.png', exists: true},
      map_30_prop: {url: '/maps/30/prop.png', exists: true},
      map_70_prop: {url: '/maps/70/prop.png', exists: true},
      tank_10000019_skill_q: {url: '/tanks/101/q.png', exists: true},
      tank_10000019_fx: {url: '/tanks/101/fx.png', exists: true},
      tank_10000001_skill_q: {url: '/tanks/102/q.png', exists: true},
      tank_10000001_fx: {url: '/tanks/102/fx.png', exists: true},
      tank_10000031_skill_q: {url: '/tanks/103/q.png', exists: true},
      tank_10000031_fx: {url: '/tanks/103/fx.png', exists: true},
      tank_10000044_skill_q: {url: '/tanks/104/q.png', exists: true},
      tank_10000044_fx: {url: '/tanks/104/fx.png', exists: true},
    },
    dependencyManifests: {
      maps: {
        '19': {logicalResources: ['map_19_prop']},
        '1': {logicalResources: ['map_1_prop']},
        '30': {logicalResources: ['map_30_prop']},
        '70': {logicalResources: ['map_70_prop']},
      },
      tanks: {
        '10000019': makeTankManifest(10000019, 101),
        '10000001': makeTankManifest(10000001, 102),
        '10000031': makeTankManifest(10000031, 103),
        '10000044': makeTankManifest(10000044, 104),
      },
      runtime: {},
    },
  };

  // Unplayable map 101 must be rejected by sceneDependencies
  const badScene = {
    sceneId: 99,
    mapId: 101,
    characters: [{accountId: 1, tankId: 10000019, externalId: 101}],
  };
  assert.equal(sceneDependencies(catalog, badScene, 1).supported, false);

  // Mock M6Assets to record every loaded resource/part/logical without network/DOM
  const loadedUrls = [];
  const loadedParts = [];
  const loadedLogicals = [];
  const assets = new M6Assets();
  assets.loadCatalog = async () => { assets.catalog = catalog; return catalog; };
  assets.loadResource = async resource => {
    loadedUrls.push(resource.url);
    assets.images.set(resource.url, {mock: true});
    return {mock: true};
  };
  assets.loadPart = async part => {
    if (part?.url) {
      loadedParts.push(part.url);
      assets.images.set(part.url, {mock: true});
    }
  };
  assets.loadLogicalResources = async logicals => {
    for (const key of logicals) {
      loadedLogicals.push(key);
      const res = catalog.assets[key];
      if (res?.url) assets.images.set(res.url, {mock: true});
    }
  };

  // Battle 1: 1v1 on map 19 with tanks 10000019 (ext 101) and 10000001 (ext 102)
  const scene1 = {
    sceneId: 1,
    mapId: 19,
    characters: [
      {accountId: 1, tankId: 10000019, externalId: 101},
      {accountId: 2, tankId: 10000001, externalId: 102},
    ],
  };
  const result1 = await assets.prepareScene(scene1, 1);
  assert.equal(result1.supported, true);
  assert.deepEqual(loadedUrls, ['/maps/19/bg.png', '/maps/19/sky.png']);
  assert.deepEqual(loadedParts, [
    '/tanks/101/body.png', '/tanks/101/engine.png', '/tanks/101/cannon.png',
    '/tanks/102/body.png', '/tanks/102/engine.png', '/tanks/102/cannon.png',
  ]);
  assert.deepEqual(loadedLogicals.sort(), [
    'map_19_prop',
    'tank_10000001_fx', 'tank_10000001_skill_q',
    'tank_10000019_fx', 'tank_10000019_skill_q',
  ]);
  // Confirm zero assets from maps 1, 30, 70 or unselected tanks 103, 104 were loaded
  for (const url of assets.images.keys()) {
    assert.ok(!url.includes('/maps/1/'), `Unexpected map 1 asset loaded: ${url}`);
    assert.ok(!url.includes('/maps/30/'), `Unexpected map 30 asset loaded: ${url}`);
    assert.ok(!url.includes('/maps/70/'), `Unexpected map 70 asset loaded: ${url}`);
    assert.ok(!url.includes('/tanks/103/'), `Unexpected unselected tank 103 loaded: ${url}`);
    assert.ok(!url.includes('/tanks/104/'), `Unexpected unselected tank 104 loaded: ${url}`);
  }

  // Battle 2: switch to map 30 with tank 10000031 (ext 103) — map 19 & old tanks must be released first!
  loadedUrls.length = 0;
  loadedParts.length = 0;
  loadedLogicals.length = 0;
  const scene2 = {
    sceneId: 2,
    mapId: 30,
    characters: [
      {accountId: 1, tankId: 10000031, externalId: 103},
    ],
  };
  const result2 = await assets.prepareScene(scene2, 1);
  assert.equal(result2.supported, true);
  assert.deepEqual(loadedUrls, ['/maps/30/bg.png', '/maps/30/sky.png']);
  assert.equal(assets.images.has('/maps/19/bg.png'), false, 'Previous map 19 assets must be released from RAM');
  assert.equal(assets.images.has('/tanks/101/body.png'), false, 'Previous tank assets must be released from RAM');
  assert.equal(assets.images.has('/maps/30/bg.png'), true);
}

testMapCatalogAndHiddenUnplayableMaps();
testRandomSelectionAndCompatibilityValidation();
testRoomsProtocolSetMap();
testPreviewAndMinimapAssetsOnDisk();
await testSelectivePreBattlePreload();
console.log('ALL M9.1 CLIENT MAP SELECTION TESTS PASSED (5/5)');
