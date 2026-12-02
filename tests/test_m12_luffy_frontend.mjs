import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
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
  assert.match(luffyStatus(kit, current, 7, {skillId: kit.evolution, nextChargeRemainingMs: 10000},
    {skillId: kit.punch, nextChargeRemainingMs: 1100}, 6000), /Gear 4.*Gear tối đa.*Haki hồi 10.0s.*E2 còn 1.1s/);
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

test('Gatling uses timestamp-based 24 FPS, wraps the Gear 3 phase and ends on server stop', {skip: !ready}, () => {
  const ex = new LuffyEffects(), start = {x: 10, y: 10}, end = {x: 350, y: 10};
  ex.receive(kit, art, 2, kit.space, 2000, start, end, {gear: 2, hakiGear: 2, channelRemaining: 350});
  const at = new Map();
  // The cast was already a second old at reconnect. Sampling at different
  // render cadences must yield the same frame for the same time.
  for (const fps of [30, 60]) for (let tick = 0; tick <= Math.round(fps / 5); tick++) {
    const time = 2000 + tick * 1000 / fps;
    ex.draw(kit, art, time, item => {
      if (at.has(time)) assert.equal(at.get(time), item.frameIndex);
      at.set(time, item.frameIndex);
      assert.equal(item.sequence, art.forms[2].haki_space_gatling);
    });
  }
  assert.equal(at.get(2000), 15);
  ex.stop(2, kit.space);
  ex.draw(kit, art, 2220, () => assert.fail('interrupted channel rendered'));
});
