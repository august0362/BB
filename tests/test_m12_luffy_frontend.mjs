import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {BattleEffects} from '../client/src/rendering/battle_effects.js';
import {LuffyEffects, luffyGear, luffyHaki, luffyIcon, luffyProjectile, luffyRText, luffyStatus} from '../client/src/rendering/luffy_visuals.js';

const ready = existsSync(new URL('../assets/tanks/luffy/rework_manifest.json', import.meta.url));
const args = ['-c', `
import json,sys
from pathlib import Path
sys.path.insert(0,'server')
from bangbang.gameplay.tanks.luffy_data import kit_payload
from bangbang.gameplay.tanks.luffy_visuals import build_luffy_visuals
print(json.dumps([kit_payload(),build_luffy_visuals(Path('assets/tanks/luffy'))]))`];
const result = spawnSync('python', args, {encoding: 'utf8', cwd: new URL('../', import.meta.url)});
assert.equal(result.status, 0, result.stderr);
const [kit, art] = JSON.parse(result.stdout);
const actor = (gear, haki = null) => ({tankId: kit.tankId, buffs: [
  ...(gear ? [{templateId: kit.markers[gear]}] : []),
  ...(haki != null ? [{templateId: kit.hakiMarkers[haki], expiresAt: 6000}] : []),
]});

test('HUD resolves Gear and Haki independently and puts Rubber Body under R', () => {
  const current = actor(3, 2);
  assert.equal(luffyGear(kit, current), 3);
  assert.equal(luffyHaki(kit, current, 5999).gear, 2);
  assert.equal(luffyHaki(kit, current, 6000), null);
  assert.match(luffyRText(kit, kit.haki, 3).description, /Xuyên giáp vật lý \+30%.*\n.*\n\nNội tại — Thân Cao Su/);
  assert.match(luffyStatus(kit, current, {skillId: kit.evolution, nextChargeRemainingMs: 10000},
    {skillId: kit.punch, nextChargeRemainingMs: 1100}, 6000), /Gear 4.*Gear tối đa.*Haki hồi 10.0s.*E2 còn 1.1s/);
});

test('R shows match time during Haki and prompts to evolve on the server slot switch', () => {
  const self = actor(0);
  assert.match(luffyStatus(kit, self, {skillId: kit.haki}, null, 1000), /Gear 2 · 30 giây trong trận/);
  assert.match(luffyStatus(kit, self, {skillId: kit.evolution}, null, 30000), /R nâng Gear 2/);
  assert.match(luffyRText(kit, kit.evolution, 0).description, /30 giây trong trận/);
  assert.match(luffyRText(kit, kit.haki, 0).description, /kể cả khi ở xa địch/);
});

test('approved slot bindings and all projectile variants are resolved per form', {skip: !ready}, () => {
  for (let gear = 0; gear < 4; gear++) {
    const self = actor(gear);
    for (const [role, skill, key] of [['e', kit.dash, 'e1'], ['e', kit.punch, 'e2'],
      ['space', kit.space, 'space'], ['r', kit.haki, 'rHaki']]) {
      assert.equal(luffyIcon(kit, art, self, role, skill), art.icons[gear][key]);
    }
    const basic = luffyProjectile(kit, art, kit.basicVariants[gear]);
    assert.equal(basic?.sequence ?? null, gear ? art.forms[gear].basic_attack : null);
    const haki = luffyProjectile(kit, art, kit.hakiBasics[gear]);
    assert.equal(haki.sequence, art.forms[gear].haki_basic_attack);
    assert.equal(Math.round(haki.scaleX * haki.sequence.frames[0].w), 25 + 2 * kit.stages[gear].hakiBasicRadius);
  }
});

test('punch reaches the authoritative endpoint while its rear stays on the muzzle', {skip: !ready}, () => {
  const ex = new LuffyEffects();
  const start = {x: 200, y: 100}, end = {x: 520, y: 100};
  assert.equal(ex.receive(kit, art, 7, kit.punch, 1000, start, end, {gear: 2, hakiGear: null}), true);
  ex.draw(kit, art, 1100, command => {
    const [, front, , rear] = command.sequence.extent;
    assert.equal(command.angle, Math.PI / 2);
    assert.equal(Math.round(command.x - front * command.scaleY), end.x);
    assert.equal(Math.round(command.x - rear * command.scaleY), start.x);
    assert.equal(command.y, start.y);
  });
  ex.draw(kit, art, 1600, () => assert.fail('a completed effect remained active'));
});

test('Gatling uses frame-rate-independent staggered punches and stops on release', {skip: !ready}, () => {
  const fx = new LuffyEffects();
  const start = {x: 228, y: 100}, end = {x: 200 + kit.stages[3].channelRange, y: 100};
  fx.receive(kit, art, 7, kit.space, 1000, start, end, {gear: 3, hakiGear: 3});
  const sample = time => {
    const items = [];
    fx.draw(kit, art, time, item => items.push(item));
    return items;
  };
  assert.equal(sample(1000).length, 1, 'starts with one punch');
  const later = sample(1250);
  assert.ok(later.length >= 2);
  assert.ok(new Set(later.map(item => item.angle)).size > 1);
  assert.ok(new Set(later.map(item => item.frameIndex)).size > 1);
  assert.ok(later.every(item => item.sequence === art.forms[3].haki_e2_punch));
  assert.deepEqual(sample(1250), later, 'sampling twice does not change the random trajectories');
  fx.stop(7, kit.space);
  assert.deepEqual(sample(1260), []);
});

test('Gatling uses the authored stretch and recoil frames and lasts twice as long', {skip: !ready}, () => {
  const gear = kit.stages[3];
  assert.equal(gear.channelMs, 2000);
  assert.equal(gear.channelHits, 20);
  const fx = new LuffyEffects();
  const start = {x: 228, y: 100}, end = {x: 200 + gear.channelRange, y: 100};
  fx.receive(kit, art, 7, kit.space, 1000, start, end, {gear: 3, hakiGear: null});
  const sample = time => {
    const items = [];
    fx.draw(kit, art, time, item => items.push(item));
    return items;
  };
  assert.equal(sample(1000)[0].frameIndex, 0);
  const first = sample(1080)[0];
  assert.ok(first.frameIndex > 0);
  assert.equal(first.sequence, art.forms[3].e2_punch);
  const [, , , rear] = first.sequence.extent;
  assert.ok(Math.abs(first.x - Math.sin(first.angle) * rear * first.scaleY - start.x) < .001);
  assert.ok(Math.abs(first.y + Math.cos(first.angle) * rear * first.scaleY - start.y) < .001);
  assert.ok(sample(2999).length > 0);
  assert.deepEqual(sample(3000), []);
});

test('Gatling aim moves new punches without redirecting punches in flight', {skip: !ready}, () => {
  const fx = new LuffyEffects();
  fx.receive(kit, art, 7, kit.space, 1000, {x:228,y:100}, {x:200+kit.stages[3].channelRange,y:100},
    {gear:3,hakiGear:null});
  const sample = time => {
    const items = [];
    fx.draw(kit, art, time, item => items.push(item));
    return items;
  };
  const first = sample(1080)[0];
  fx.aimGatling(7, kit.space, 1050, {x:200,y:158}, {x:200,y:340});
  assert.deepEqual(sample(1080)[0], first);
  const later = sample(1350);
  assert.ok(later.length >= 2);
  assert.ok(later.every(item => Math.abs(item.x - Math.sin(item.angle) * item.sequence.extent[3] * item.scaleY - 200) < .01));
});

test('Gatling follows one or several contact paths with flexible punches near each target', {skip: !ready}, () => {
  const fx = new LuffyEffects();
  fx.receive(kit, art, 7, kit.space, 1000, {x: 228, y: 100}, {x: 740, y: 100}, {gear: 3, hakiGear: null});
  const sampleTips = time => {
    const tips = [];
    fx.draw(kit, art, time, ({x, y, angle, sequence, scaleY}) => {
      const front = sequence.extent[1] * scaleY;
      tips.push({x: x - Math.sin(angle) * front, y: y + Math.cos(angle) * front});
    });
    return tips;
  };
  fx.aimGatling(7, kit.space, 1100, {x: 226, y: 90}, {x: 340, y: 52}, 8);
  const single = sampleTips(1610);
  assert.ok(single.length >= 2);
  assert.ok(single.every(tip => Math.hypot(tip.x - 340, tip.y - 52) < 37));
  assert.ok(new Set(single.map(tip => tip.y)).size > 1);

  fx.aimGatling(7, kit.space, 1650, {x: 226, y: 90}, {x: 340, y: 52}, 8);
  fx.aimGatling(7, kit.space, 1650, {x: 227, y: 112}, {x: 405, y: 165}, 9);
  const paired = sampleTips(2200);
  assert.ok(paired.some(tip => tip.y < 85));
  assert.ok(paired.some(tip => tip.y > 133));
  assert.ok(paired.every(tip => tip.y < 85 || tip.y > 133));
});

test('Gear 4 Haki draws a ground-projected ring around the moving caster', {skip: !ready}, () => {
  const fx = new LuffyEffects();
  const origin = {x:200,y:100};
  const forms = [...art.forms];
  forms[3] = {...forms[3], haki_activation: undefined};
  const withoutHakiAtlas = {...art, forms};
  assert.equal(fx.receive(kit, withoutHakiAtlas, 7, kit.haki, 1000, origin, origin, {gear:3,hakiGear:3}), true);
  const sample = (age, layer = 'below-actors') => {
    const items = [];
    fx.draw(kit, withoutHakiAtlas, 1000 + age, item => items.push(item), () => actor(3, 3), layer,
      () => ({x: origin.x + age / 10, y: origin.y - age / 5}));
    return items;
  };
  const early = sample(62), mid = sample(250), end = sample(490);
  assert.equal(early.length, 1);
  assert.ok(early[0].alpha > 0 && early[0].radiusX < kit.shockwaveRadius);
  assert.deepEqual([mid[0].x, mid[0].y, mid[0].radiusX], [origin.x + 25, origin.y - 50, kit.shockwaveRadius]);
  assert.ok(mid[0].radiusY > mid[0].radiusX / 2 && mid[0].radiusY < mid[0].radiusX * .75);
  assert.ok(end[0].alpha < .1);
  assert.deepEqual(sample(490, 'above-actors'), []);
  assert.deepEqual(sample(600), []);
});

test('battle audio plays E2 and Gatling punch sounds only on a reported contact', {skip: !ready}, () => {
  const played = [];
  const sound = {logical: kit.punchSound};
  const effects = new BattleEffects({catalog: {luffyCombat: kit, luffyV2: art,
    skills: {}, exhibits: {}, assets: {[kit.punchSound]: sound}}}, (...args) => played.push(args));
  const state = {actors: {7: actor(3)}, objects: {}};
  const start = {x:100,y:100}, end = {x:300,y:100}, targetPosition = {x:180,y:100};
  const emit = (skillId, targetId) => effects.consume([{kind:'skill', receivedAt:1000,
    casterTankId:kit.tankId, packet:{casterId:7, skillId, targetId}, casterPosition:start,
    startPosition:start, endPosition:end, targetPosition}], state, null);

  emit(kit.punch, 0);
  emit(kit.gatlingHit, 0);
  assert.deepEqual(played, []);
  emit(kit.punch, 8);
  emit(kit.gatlingHit, 8);
  assert.deepEqual(played.map(([audio, position, options]) => [audio, position, options.clipSeconds]),
    [[sound, targetPosition, undefined], [sound, targetPosition, .14]]);
});
