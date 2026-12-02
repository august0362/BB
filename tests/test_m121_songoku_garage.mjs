import assert from 'node:assert/strict';
import {garageSkillDisplay} from '../client/src/features/garage/garage.js';
import {roboHudSkills} from '../client/src/rendering/robo_hud.js';

const catalog = {
  tanks: {
    10000042: {skills: {nSkill1: 316201, nSkill2: 316301, nSkill3: 316101}},
    10000019: {skills: {nSkill1: 1, nSkill2: 2, nSkill3: 3}},
  },
  skills: Object.fromEntries([316101, 316201, 316301, 1, 2, 3].map(id =>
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
};

const songoku = garageSkillDisplay(catalog, {tankId: 10000042, externalId: 275});
const evolutionDescription = 'Advance one form.\n\nNội tại — Saiyan Rage\nGain attack speed near enemies.';
assert.deepEqual(songoku.map(skill => skill.name), ['Instant Transmission', 'Kamehameha', 'Saiyan Evolution']);
assert.deepEqual(songoku.map(skill => skill.key), ['E', 'Space', 'R']);
assert.deepEqual(songoku.map(skill => skill.iconAsset), ['e', 'space', 'r'].map(key => catalog.songokuBaseIcons[key]));
assert.equal(songoku[2].description, evolutionDescription);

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
