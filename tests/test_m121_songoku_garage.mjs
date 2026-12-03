import assert from 'node:assert/strict';
import {garageSkillDisplay} from '../client/src/features/garage/garage.js';
import {roboHudSkills} from '../client/src/rendering/robo_hud.js';

const catalog = {
  tanks: {
    10000042: {skills: {nSkill1: 316201, nSkill2: 316301, nSkill3: 316101}},
    10000046: {skills: {nSkill1: 320201, nSkill2: 320301, nSkill3: 320101}},
    10000019: {skills: {nSkill1: 1, nSkill2: 2, nSkill3: 3}},
  },
  skills: Object.fromEntries([316101, 316201, 316301, 320101, 320201, 320301, 1, 2, 3].map(id =>
    [`${id}:1`, {name: 'Legacy ' + id, icon: 'legacy/' + id}])),
  songokuCombat: {
    tankId: 10000042, evolution: 316401,
    skills: {
      316101: {name: 'Saiyan Rage', description: 'Gain attack speed near enemies.'},
      316201: {name: 'Instant Transmission'},
      316301: {name: 'Kamehameha'},
      316401: {name: 'Saiyan Evolution', description: 'Advance one form.'},
    },
  },
  songokuBaseIcons: Object.fromEntries(['passive', 'e', 'space', 'r'].map(slot =>
    [slot, {url: '/organized-assets/tanks/songoku/skills/stage_icons/base/' + slot + '.png'}])),
  luffyCombat: {
    tankId: 10000046, evolution: 320902, dash: 320901, space: 320201, haki: 320903,
    skills: {
      320101: {name: 'Thân Cao Su', description: 'Giảm sát thương vật lý.'},
      320201: {name: 'Liên Hoàn Đấm'},
      320901: {name: 'Lướt Cao Su'},
      320902: {name: 'Nâng Gear', description: 'Lên Gear tiếp theo.'},
      320903: {name: 'Haki', description: 'Bật Haki.'},
    },
  },
  luffyBaseIcons: Object.fromEntries(['e1', 'space', 'rNextGear'].map(slot =>
    [slot, {url: '/luffy/' + slot + '.png'}])),
};

const songoku = garageSkillDisplay(catalog, {tankId: 10000042, externalId: 275});
const evolutionDescription = 'Advance one form.\n\nNội tại — Saiyan Rage\nGain attack speed near enemies.';
assert.deepEqual(songoku.map(skill => skill.name), ['Saiyan Evolution', 'Instant Transmission', 'Kamehameha']);
assert.ok(songoku.every(skill => skill.key === undefined));
assert.deepEqual(songoku.map(skill => skill.iconAsset), ['r', 'e', 'space'].map(key => catalog.songokuBaseIcons[key]));
assert.equal(songoku[0].description, evolutionDescription);

const luffy = garageSkillDisplay(catalog, {tankId: 10000046});
assert.deepEqual(luffy.map(skill => skill.name), ['Nâng Gear', 'Lướt Cao Su', 'Liên Hoàn Đấm']);
assert.ok(luffy.every(skill => skill.key === undefined));
assert.deepEqual(luffy.map(skill => skill.iconAsset), ['rNextGear', 'e1', 'space'].map(key => catalog.luffyBaseIcons[key]));
assert.match(luffy[0].description, /Nội tại — Thân Cao Su/);

const state = {
  selfObjectId: 1,
  actors: {1: {objectId: 1, tankId: 10000042}},
  skills: {1: {10: {skillId: 316401, count: 0, endTime: '0', nextChargeTime: '0'}}},
  clock: {serverTimeMs: '1000', receivedAt: 0},
};
const evolution = roboHudSkills(state, catalog, {}, 10).find(skill => skill.slot === 10);
assert.equal(evolution.tooltip.description, evolutionDescription);

const legacy = garageSkillDisplay(catalog, {tankId: 10000019});
assert.deepEqual(legacy.map(skill => skill.icon), ['legacy/3', 'legacy/1', 'legacy/2']);
