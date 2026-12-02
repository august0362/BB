import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, context, nextLoad) {
    if (/\.css(?:$|\?)/i.test(url)) {
      return { format: 'module', shortCircuit: true, source: 'export default "";' };
    }
    return nextLoad(url, context);
  },
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const compiledJson = execFileSync(
  'python',
  [
    '-c',
    [
      'import json, sys; from pathlib import Path;',
      'sys.path.insert(0, "server");',
      'from bangbang.gameplay.tanks.custom_assets import build_custom_catalogs;',
      'b, u = build_custom_catalogs([Path("server/bangbang/gameplay/tanks/custom/aegis_vanguard"), Path("server/bangbang/gameplay/tanks/custom/volt_striker")]);',
      'print(json.dumps({"battle": b, "ui": u}))',
    ].join(' '),
  ],
  { cwd: ROOT, encoding: 'utf8' },
);
const { battle: customBattle, ui: customUi } = JSON.parse(compiledJson);

const {
  clearCustomTankContracts,
  isNativeCopyTarget,
  registerCustomTankContract,
  selectionMode,
  castPolicy,
} = await import('../client/src/gameplay/tank_registry.js');
const { sceneDependencies } = await import('../client/src/resources/battle_catalog_loader.js');
const { mergeCustomBattleCatalog, mergeCustomUiCatalog } = await import('../client/src/resources/loaders/custom_tanks.js');

try {
  // 1. Merge compiled battle catalog post-chain
  const baseCatalog = {
    assets: { 'map14/bg': { logical: 'map14/bg', url: '/rez/map14.jpg', exists: true, status: 'ready' } },
    tanks: { '10000019': { tankId: 10000019, name: 'Gundam' } },
    appearances: {},
    skills: {},
    buffs: {},
    exhibits: {},
    botPool: [10000019],
    dependencyManifests: {
      maps: {
        '14': { mapId: 14, background: { logical: 'map14/bg' }, logicalResources: [] },
      },
      tanks: {},
      runtime: {},
    },
    maps: { '14': { id: 14, mode: 'base_pvp' } },
  };
  mergeCustomBattleCatalog(baseCatalog, customBattle);

  assert.ok(baseCatalog.tanks['10000991']);
  assert.ok(baseCatalog.tanks['10000992']);
  assert.ok(baseCatalog.botPool.includes(10000991));
  assert.ok(baseCatalog.botPool.includes(10000992));
  assert.equal(baseCatalog.appearances['951000'].body.format, 'png-sheet');
  assert.equal(baseCatalog.appearances['951000'].body.directionLayout.mode, 'eight-groups');
  assert.equal(baseCatalog.appearances['951000'].cannon.directionLayout.mode, 'rotate');
  assert.ok(baseCatalog.exhibits['951035'].resources.szBulletImage);

  // Dynamic contract hooks: selectionMode, isNativeCopyTarget, castPolicy
  assert.equal(selectionMode(baseCatalog.skills['951011']), 'point');
  assert.equal(selectionMode(baseCatalog.skills['951061']), 'point');
  assert.equal(
    isNativeCopyTarget({ objectId: 2, tankId: 10000991, templateId: 0 }),
    true,
  );
  assert.equal(
    isNativeCopyTarget({ objectId: 2, tankId: 10000992, templateId: 0 }),
    true,
  );

  // Verify sceneDependencies marks custom tank 'ready' on map 14
  const scene = {
    mapId: 14,
    characters: [
      { accountId: 1, tankId: 10000991, externalId: 951000 },
      { accountId: 2, tankId: 10000992, externalId: 951050 },
    ],
  };
  const deps = sceneDependencies(baseCatalog, scene, 1);
  assert.equal(deps.supported, true, deps.message);
  assert.ok(deps.manifests.length >= 3);

  const policy = castPolicy(baseCatalog.skills['951011'], 1, { tankId: 10000055, objectId: 1 }, baseCatalog);
  assert.equal(policy.borrowed, true);

  // 2. Merge compiled UI catalog post-chain
  const mockUi = {
    resources: new Map(),
    garage: { tanks: { '10000019': { tankId: 10000019 } }, levels: {} },
    hud: { portraits: {}, skills: {} },
    m3: { tanks: {} },
    panels: { selectionHeads: {} },
    crystalPresentation: { recommendations: {} },
  };
  mergeCustomUiCatalog(mockUi, customUi);
  assert.ok(mockUi.garage.tanks['10000991']);
  assert.ok(mockUi.garage.tanks['10000992']);
  assert.equal(mockUi.hud.portraits['951000'].status, 'ready');
  assert.ok(mockUi.panels.selectionHeads['951050']);
  assert.ok(mockUi.hud.skills['951011']);
  assert.deepEqual(mockUi.crystalPresentation.recommendations['10000992'], [5610105, 5610205, 5610309]);
  assert.ok(mockUi.resources.has('custom/aegis_vanguard/portrait.png'));

  // 3. Fail-closed checks: reject SWF URL, bad sha256, and legacy ID overwrite
  assert.throws(
    () => mergeCustomBattleCatalog(structuredClone(baseCatalog), {
      schemaVersion: 1,
      assets: { 'custom/bad/swf': { logical: 'custom/bad/swf', url: '/bad.swf', exists: true, sha256: '0'.repeat(64) } },
      tanks: { '10000999': { tankId: 10000999 } },
    }),
    /SWF\/Ruffle/,
  );

  assert.throws(
    () => mergeCustomBattleCatalog(structuredClone(baseCatalog), {
      schemaVersion: 1,
      assets: { 'custom/bad/sha': { logical: 'custom/bad/sha', url: '/x.png', exists: true, sha256: 'not-a-sha' } },
      tanks: { '10000999': { tankId: 10000999 } },
    }),
    /sha256/,
  );

  assert.throws(
    () => mergeCustomBattleCatalog(structuredClone(baseCatalog), {
      schemaVersion: 1,
      assets: {},
      tanks: { '10000019': { tankId: 10000019 } },
    }),
    /trùng ID/,
  );

  // 4. Non-borrowable custom tank contract hook
  registerCustomTankContract({ tankId: 10000995, borrowableE: false, skillSelectionTypes: {}, stunSkillIds: [] });
  assert.equal(isNativeCopyTarget({ objectId: 2, tankId: 10000995, templateId: 0 }), false);

  console.log('ALL_M11_FRONTEND_CUSTOM_ASSET_TESTS_OK');
} finally {
  clearCustomTankContracts();
}
