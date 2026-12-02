import assert from 'node:assert/strict';
import {garageSkillDisplay} from '../client/src/features/garage/garage.js';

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
      316101: {name: 'Saiyan Rage'},
      316201: {name: 'Instant Transmission'},
      316301: {name: 'Kamehameha'},
      316401: {name: 'Saiyan Evolution', description: 'Advance one form.'},
    },
  },
  songokuBaseIcons: Object.fromEntries(['passive', 'e', 'space', 'r'].map(slot =>
    [slot, {url: '/organized-assets/tanks/songoku/skills/stage_icons/base/' + slot + '.png'}])),
};

const songoku = garageSkillDisplay(catalog, {tankId: 10000042, externalId: 275});
assert.deepEqual(songoku.map(skill => skill.name), ['Saiyan Rage', 'Instant Transmission', 'Kamehameha', 'Saiyan Evolution']);
assert.deepEqual(songoku.map(skill => skill.key), ['P', 'E', 'Space', 'R']);
assert.deepEqual(songoku.map(skill => skill.iconAsset), Object.values(catalog.songokuBaseIcons));
assert.equal(songoku[3].description, 'Advance one form.');

const legacy = garageSkillDisplay(catalog, {tankId: 10000019});
assert.deepEqual(legacy.map(skill => skill.icon), ['legacy/3', 'legacy/1', 'legacy/2']);
