import assert from 'node:assert/strict';
import test from 'node:test';
import {Writer} from '../client/src/network/codecs/core_protocol.js';
import {encodeMapPing, decodeScenePacket} from '../client/src/network/codecs/scene_codecs.js';
import {applyCombatPacket, createCombatState} from '../client/src/gameplay/combat_state.js';
import {minimapBounds, minimapWorldPoint} from '../client/src/gameplay/tactical_ping.js';
import {RoboCamera} from '../client/src/rendering/robo_camera.js';

test('minimap camera pans to the clicked point, clips edges, and can return to its subject', () => {
  const camera = new RoboCamera({stageWidth: 1200, stageHeight: 800, mapWidth: 2400, mapHeight: 1400});
  const point = minimapWorldPoint({left: 0, top: 589, width: 200, height: 200},
    {width: 2400, height: 1400}, 150, 689);
  const pan = camera.panTo(point.x, point.y);
  assert.deepEqual([pan.centerX, pan.centerY], [1800, 700]);
  const edge = camera.panTo(2400, 1400);
  assert.deepEqual([edge.centerX, edge.centerY], [1800, 1000]);
  const follow = camera.follow(300, 200);
  assert.deepEqual([follow.centerX, follow.centerY], [600, 400]);
});

test('a tactical ping uses world coordinates and expires with the accepted scene', () => {
  const request = encodeMapPing(42, 2, 735, 275);
  assert.equal(new DataView(request.buffer).getUint16(2, true), 620);
  assert.deepEqual(request.slice(8), new Writer().u32(42).u8(2).u16(735).u16(275).finish());
  assert.throws(() => encodeMapPing(42, 5, 735, 275), RangeError);
  const packet = decodeScenePacket(1780, new Writer().u32(42).u32(2).u8(2).u16(735).u16(275).finish());
  const state = createCombatState({sceneId: 42, mapId: 7}, 101, 500);
  assert.equal(applyCombatPacket(state, {...packet, sceneId: 43}, 501), false);
  assert.equal(state.mapPings.length, 0);
  assert.equal(applyCombatPacket(state, packet, 502), true);
  assert.deepEqual(state.mapPings.map(({kind, x, y, expiresAt}) => ({kind, x, y, expiresAt})),
    [{kind: 2, x: 735, y: 275, expiresAt: 4502}]);
  applyCombatPacket(state, {type: 'battleEnd', sceneId: 42}, 510);
  assert.equal(state.mapPings.length, 0);
});

test('both minimap layouts map clicks using their own width and a rectangular world', () => {
  assert.deepEqual(minimapBounds(1200, 800, true), {left: 0, top: 589, size: 200});
  assert.deepEqual(minimapBounds(1200, 800, false), {left: 1076, top: 676, size: 112});
  const map = {width: 1440, height: 1008};
  const hitArea = {left: 20, top: 589, width: 160, height: 180};
  assert.deepEqual(minimapWorldPoint(hitArea, map, 60, 724), {x: 360, y: 756});
  assert.deepEqual(minimapWorldPoint(hitArea, map, 200, 572), {x: 1440, y: 0});
});
