import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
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

// Stub minimal DOM globals needed by UI/shop modules in Node
if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({ style: {}, dataset: {}, append() {}, setAttribute() {}, addEventListener() {} }),
    addEventListener() {},
    hidden: false,
  };
}

const overridesJson = execFileSync(
  'python',
  [
    '-c',
    [
      'import json, sys; sys.path.insert(0, "server");',
      'from bangbang.gameplay.tanks.semantic_assets import build_organized_overrides_payload;',
      'print(json.dumps(build_organized_overrides_payload(mode="overrides", tanks_filter="songoku,luffy")))',
    ].join(' '),
  ],
  { cwd: ROOT, encoding: 'utf8' },
);
const overrides = JSON.parse(overridesJson);

const {
  applyOrganizedAssetOverrides,
  loadOrganizedAssetOverrides,
  resolveOrganizedIconDescriptor,
} = await import('../client/src/resources/loaders/custom_tanks.js');
const { validShopIcon } = await import('../client/src/features/shop/shop_ui.js');

// 1. Default / offline empty payload is an O(1) no-op
const fallbackEmpty = await loadOrganizedAssetOverrides('/api/organized_assets/overrides.json', async () => ({ ok: false }));
assert.equal(fallbackEmpty.schemaVersion, 1);
assert.deepEqual(fallbackEmpty.bySourceUrl, {});

// 2. Load actual M6 catalog slice for Songoku (10000042) & Luffy (10000046)
const m6Raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m6_asset_catalog.json'), 'utf8'));
const m7Raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m7_robo_ui_catalog.json'), 'utf8'));
const m81Raw = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m81_panel_catalog.json'), 'utf8'));

const pilotBattle = {
  appearances: {
    '273': structuredClone(m6Raw.appearances['273']),
    '274': structuredClone(m6Raw.appearances['274']),
    '275': structuredClone(m6Raw.appearances['275']),
    '313': structuredClone(m6Raw.appearances['313']),
    '314': structuredClone(m6Raw.appearances['314']),
    '103': structuredClone(m6Raw.appearances['103']), // Gundam — must remain untouched!
  },
  exhibits: {
    '488': structuredClone(m6Raw.exhibits['488']),
    '490': structuredClone(m6Raw.exhibits['490']),
    '507': structuredClone(m6Raw.exhibits['507']),
    '508': structuredClone(m6Raw.exhibits['508']),
    '509': structuredClone(m6Raw.exhibits['509']),
  },
  assets: {
    'zh_CN/tank/body/saiya03_body.png': structuredClone(m6Raw.assets['zh_CN/tank/body/saiya03_body.png']),
    'zh_CN/tank/cannon/saiya03_cannon.png': structuredClone(m6Raw.assets['zh_CN/tank/cannon/saiya03_cannon.png']),
    'zh_CN/tank/body/lufei03_body_vn.png': structuredClone(m6Raw.assets['zh_CN/tank/body/lufei03_body_vn.png']),
    'zh_CN/tank/bullet/lufei.png': structuredClone(m6Raw.assets['zh_CN/tank/bullet/lufei.png']),
    'zh_CN/sound/bullet/jurenzhiqiang.mp3': structuredClone(m6Raw.assets['zh_CN/sound/bullet/jurenzhiqiang.mp3']),
    // Gundam body asset must stay on /rez/ because Gundam was NOT in overrides!
    'zh_CN/tank/body/gaoda03_body.png': structuredClone(m6Raw.assets['zh_CN/tank/body/gaoda03_body.png']),
  },
};

const gundamBefore = pilotBattle.assets['zh_CN/tank/body/gaoda03_body.png'].url;
applyOrganizedAssetOverrides(pilotBattle, overrides, { surface: 'battle' });

assert.equal(
  pilotBattle.assets['zh_CN/tank/body/saiya03_body.png'].url,
  '/organized-assets/tanks/songoku/body/default.png',
);
assert.equal(
  pilotBattle.assets['zh_CN/tank/body/saiya03_body.png'].legacyUrl,
  '/rez/zh_CN/tank/body/45d6e322b964136109cdcc8451a6a2ce.png',
);
assert.equal(
  pilotBattle.assets['zh_CN/tank/cannon/saiya03_cannon.png'].url,
  '/organized-assets/tanks/songoku/body/cannon.png',
);
assert.equal(
  pilotBattle.assets['zh_CN/tank/body/lufei03_body_vn.png'].url,
  '/organized-assets/tanks/luffy/body/default.png',
);
assert.equal(
  pilotBattle.assets['zh_CN/sound/bullet/jurenzhiqiang.mp3'].url,
  '/organized-assets/tanks/luffy/skills/e_gum_gum_giant_pistol/fire_sfx.mp3',
);
// Scoped isolation: unrelated Gundam asset untouched
assert.equal(pilotBattle.assets['zh_CN/tank/body/gaoda03_body.png'].url, gundamBefore);

// 3. UI & Shop portrait override checks
const pilotUi = {
  hud: {
    portraits: {
      '273': structuredClone(m7Raw.portraits['273']),
      '313': structuredClone(m7Raw.portraits['313']),
    },
  },
  panels: {
    selectionHeads: {
      '273': structuredClone(m81Raw.selectionHeads['273']),
      '313': structuredClone(m81Raw.selectionHeads['313']),
    },
  },
};
applyOrganizedAssetOverrides(pilotUi, overrides, { surface: 'ui' });
assert.equal(
  pilotUi.hud.portraits['273'].asset.url,
  '/organized-assets/tanks/songoku/portraits/default.png',
);
assert.equal(
  pilotUi.hud.portraits['313'].asset.url,
  '/organized-assets/tanks/luffy/portraits/default.png',
);
assert.equal(
  pilotUi.panels.selectionHeads['273'].url,
  '/organized-assets/tanks/songoku/portraits/selection_head.png',
);

// validShopIcon checks + resolveOrganizedIconDescriptor
assert.equal(
  validShopIcon({
    url: '/organized-assets/tanks/songoku/portraits/shop.png',
    width: 200,
    height: 200,
    sha256: 'a'.repeat(64),
  }),
  true,
);
assert.equal(
  validShopIcon({
    url: '/organized-assets/tanks/../secret.png',
    width: 200,
    height: 200,
    sha256: 'a'.repeat(64),
  }),
  false,
);
assert.equal(
  validShopIcon({
    url: '/organized-assets/tanks/songoku/bad.swf',
    width: 200,
    height: 200,
    sha256: 'a'.repeat(64),
  }),
  false,
);

// Security rejection: tampered SWF URL or invalid SHA-256 in override payload throws
assert.throws(
  () =>
    applyOrganizedAssetOverrides(
      { test: { url: '/rez/a.png', sha256: 'b'.repeat(64) } },
      {
        schemaVersion: 1,
        bySourceUrl: {
          '/rez/a.png': {
            url: '/organized-assets/tanks/songoku/evil.swf',
            sha256: 'c'.repeat(64),
          },
        },
        byLogical: {},
      },
    ),
  /không hợp lệ/,
);

// Mismatched expectedLegacySha256 leaves target untouched
const guarded = { obj: { url: '/rez/zh_CN/tank/body/45d6e322b964136109cdcc8451a6a2ce.png', sha256: 'f'.repeat(64) } };
const modifiedOv = structuredClone(overrides);
applyOrganizedAssetOverrides(guarded, modifiedOv, { surface: 'guard' });
assert.equal(guarded.obj.url, '/rez/zh_CN/tank/body/45d6e322b964136109cdcc8451a6a2ce.png');

// resolveOrganizedIconDescriptor leaves normal objects unchanged when no match
const dummyIcon = { url: '/rez/other.png', width: 64, height: 64, sha256: 'd'.repeat(64) };
assert.equal(resolveOrganizedIconDescriptor(dummyIcon, overrides), dummyIcon);

console.log('M11.5 Frontend Organized Assets OK');
