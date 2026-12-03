import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as previews from '../client/src/features/rooms/selection_preview.js';
import * as modes from '../client/src/gameplay/game_modes.js';
import {SpriteSurface} from '../client/src/rendering/sprite_surface.js';
import {M6Assets} from '../client/src/resources/battle_catalog_loader.js';

test('tile fits visible bitmap pixels and the full animation in a fixed box', () => {
  const rgba = new Uint8ClampedArray(100 * 4);
  for (const pixel of [42, 43, 44, 45, 52]) rgba[pixel * 4 + 3] = 255;
  assert.deepEqual(previews.bitmapAlphaBounds(rgba, 10, 10), {left: 2, top: 4, width: 4, height: 2});
  const nativeBounds = previews.portraitAnimationBounds({rasterScale: 2, layers: [
    {frames: [{offsetX: -20, offsetY: 10, w: 200, h: 120},
      {offsetX: 5, offsetY: -15, w: 280, h: 160}]},
    {frames: [{empty: true, w: 4000, h: 4000}]},
  ]});
  assert.deepEqual(nativeBounds, {left: -20, top: -15, width: 165, height: 85});
  const box = {left: 8, top: 16, width: 80, height: 72};
  for (const bounds of [nativeBounds, {left: 60, top: 45, width: 25, height: 20}]) {
    const {x, y, scale} = previews.fitPreviewBounds(bounds, box);
    assert.ok(Math.abs(x + bounds.left * scale - 8) < 1e-8);
    assert.ok(Math.abs(x + (bounds.left + bounds.width) * scale - 88) < 1e-8);
    assert.ok(Math.abs(y + (bounds.top + bounds.height / 2) * scale - 52) < 1e-8);
  }
});

test('selection fits the stable pose and ignores isolated alpha coverage at the edges', () => {
  const pixels = new Uint8ClampedArray(64 * 64 * 4);
  pixels[3] = 255;
  for (let y = 20; y < 44; y++) for (let x = 20; x < 44; x++) pixels[(y * 64 + x) * 4 + 3] = 255;
  const bounds = previews.bitmapAlphaBounds(pixels, 64, 64, .025);
  assert.deepEqual(bounds, {left: 20, top: 20, width: 24, height: 24});
  const frame = {w: 54, h: 48, offsetX: 12, offsetY: 8};
  const sequence = {layers: [{frames: [{empty: true}, frame, {w: 210, h: 200}]}]};
  assert.deepEqual(previews.selectionPortraitPose(sequence).layers[0].frames, [frame]);
});

test('PvP and finite PvE offer surrender; practice, World Boss and observers use exit', () => {
  assert.equal(modes.canSurrenderBattle({roomType: 2, mapId: 14}), true);
  assert.equal(modes.canSurrenderBattle({roomType: 4, mapId: 201}), true);
  assert.equal(modes.canSurrenderBattle({roomType: 7, mapId: 40002}), false);
  assert.equal(modes.canSurrenderBattle({roomType: 2, mapId: 7},
    {roomType: 2, mapId: 7, name: 'Phòng test tank - Việt Dã'}), false);
  assert.equal(modes.canSurrenderBattle({roomType: 2, mapId: 14, isLook: true}), false);
  assert.equal(modes.canSurrenderBattle({roomType: 2, mapId: 14, result: {winner: 2}}), false);
});

test('graphics warmup uploads large alternate effects after opening textures', async () => {
  const bg = {width: 2048, height: 2048}, station = {width: 1024, height: 1024};
  const unused = {width: 4096, height: 4096}, bullet = {width: 128, height: 128};
  const images = new Map(Object.entries({unused, station, bg, bullet}));
  const uploaded = [];
  const surface = {gl: {flush() {}}, textures: new Map(), textureBytes: 0,
    texture(image) { uploaded.push(image); this.textures.set(image, {}); }};
  globalThis.requestAnimationFrame = callback => setTimeout(callback, 0);
  globalThis.cancelAnimationFrame = clearTimeout;
  const result = await SpriteSurface.prototype.prepareTextures.call(surface, images.keys(), images,
    {priorityUrls: ['bg', 'station']});
  assert.deepEqual(uploaded, [bg, station, unused, bullet]);
  assert.equal(result.skipped, 0);
});

test('the roster uses animated portraits for every team member', () => {
  const calls = [];
  const assets = {
    selectionHeadForTank(tank, options) {calls.push(['head', tank.accountId, options]); return null;},
    portraitForTank(tank, options) {
      calls.push(['portrait', tank.accountId, options]);
      return {classList: {add() {}}};
    },
  };
  const roster = [
    {accountId: 1, camp: 1}, {accountId: 2, camp: 2},
    {accountId: 3, camp: 1, bot: true}, {accountId: 4, camp: 2, bot: true},
  ];
  for (const tank of roster) {
    previews.matchRosterPortrait(assets, tank, {size: 178});
    previews.matchRosterPortrait(assets, tank, {size: 160});
  }
  for (const [kind, , options] of calls) {
    assert.equal(options.animate, true, kind);
    assert.notEqual(options.clearEffect, true);
  }
  assert.deepEqual(calls.filter(([kind]) => kind === 'portrait').map(([, id]) => id), [1, 1, 2, 2, 3, 3, 4, 4]);
});

test('match preparation loads each atlas page, with verified download for pages above the decode budget', async () => {
  const mib = 1024 * 1024;
  const page = (name, width = 1024) => ({url: `/${name}.png`, width, height: width});
  const first = page('first'), next = page('next'), overflow = page('overflow', 4096);
  const source = {exists: true, url: '/effect.swf', derived: {
    layers: [{asset: first, assets: [first, next]}, {frames: [{asset: first}, {asset: overflow}]}],
  }};
  const store = new M6Assets({maxDecodedBytes: 32 * mib});
  const decoded = [], downloaded = [];
  store.loadImage = async asset => {
    if (store.images.has(asset.url)) return;
    decoded.push(asset.url);
    store.images.set(asset.url, asset);
    store.decodedBytes += asset.width * asset.height * 4;
  };
  store.binary = async asset => {downloaded.push(asset.url);};
  await store.loadResource(source, false, {scenePreload: true});
  const ready = await store.prepareSceneAtlasPages();
  assert.deepEqual(decoded, [first.url, next.url]);
  assert.deepEqual(downloaded, [overflow.url]);
  assert.deepEqual(ready.urls, [first.url, next.url]);
  assert.equal(ready.downloaded, 1);
});
