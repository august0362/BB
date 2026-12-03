import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'client', 'dist');

async function main() {
  // 1. Verify multi-page Vite build outputs and isolation from main production entry.
  const mainHtmlPath = path.join(DIST, 'index.html');
  const studioHtmlPath = path.join(DIST, 'dev', 'tank-studio', 'index.html');
  assert.ok(fs.existsSync(mainHtmlPath), 'client/dist/index.html missing');
  assert.ok(fs.existsSync(studioHtmlPath), 'client/dist/dev/tank-studio/index.html missing');

  const mainHtml = fs.readFileSync(mainHtmlPath, 'utf-8');
  const studioHtml = fs.readFileSync(studioHtmlPath, 'utf-8');
  assert.ok(!/tankStudio|tank_studio|tank-studio/i.test(mainHtml), 'Main entry must not import Tank Studio');
  assert.ok(/bundles\/tankStudio-/.test(studioHtml), 'Studio HTML must reference Vite tankStudio bundle');
  assert.ok(!/<script(?![^>]*src=)/i.test(studioHtml), 'Studio HTML must not contain inline scripts (CSP)');

  // 2. Verify runtime_paths prefixing works cleanly for /dev/tank-studio/.
  const runtimePaths = await import('../client/src/core/runtime_paths.ts');
  assert.equal(runtimePaths.appRootPrefix('http://127.0.0.1:19083/dev/tank-studio/'), '');
  assert.equal(runtimePaths.appRootPrefix('http://127.0.0.1:19083/bangbang/dev/tank-studio/'), '/bangbang');
  assert.equal(
    runtimePaths.resolveAppRoute('/api/dev/tank-studio/tanks', 'http://127.0.0.1:19083/bangbang/dev/tank-studio/'),
    '/bangbang/api/dev/tank-studio/tanks',
  );

  // 3. Verify sprite_renderer helpers work deterministically against Songoku manifest.
  const renderer = await import('../client/src/dev/tank_studio/sprite_renderer.js');
  const songokuManifestPath = path.join(ROOT, 'assets', 'tanks', 'songoku', 'manifest.json');
  const gokuManifest = JSON.parse(fs.readFileSync(songokuManifestPath, 'utf-8'));
  const bodyEntry = gokuManifest.assets['body.default'];
  const bodyMeta = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'assets', 'tanks', 'songoku', bodyEntry.metaPath), 'utf-8'),
  );
  const detailStub = {
    appearances: { default: gokuManifest.defaultExternalId },
    assets: [
      {
        semanticKey: 'body.default',
        group: 'body_cannon',
        category: 'appearance_default',
        filename: 'default.png',
        relativePath: bodyEntry.repoPath,
        url: `/organized-assets/tanks/songoku/body/default.png`,
        mediaKind: 'image',
        logical: bodyEntry.logical,
        width: bodyEntry.width,
        height: bodyEntry.height,
        bytes: bodyEntry.bytes,
        sha256: bodyEntry.sha256,
        associatedAppearance: String(gokuManifest.defaultExternalId),
        animationMeta: bodyMeta,
      },
    ],
    unresolved: [],
  };

  const parts = renderer.resolveAppearanceParts(null, detailStub, gokuManifest.defaultExternalId);
  assert.equal(parts.source, 'manifest');
  assert.equal(parts.body.format, 'png-sheet');
  assert.equal(parts.body.frames.length, 8);
  const effects = renderer.buildTankEffectItems(detailStub, null, gokuManifest.defaultExternalId);
  assert.ok(effects.length >= 1);
  assert.equal(renderer.effectTotalFrames(effects[0]), 8);

  // 4. Verify buildTankEffectItems does NOT trigger eager resource loads on host.
  let ensureCount = 0;
  const mockHost = {
    catalog: {
      assets: {
        'fx/test.swf': {
          logical: 'fx/test.swf',
          url: '/html5/test.png',
          width: 200,
          height: 200,
          exists: true,
          derived: {
            mode: 'root-timeline',
            rootFrameCount: 3,
            originalStageRect: [0, 0, 200, 200],
            frames: [
              { sx: 0, sy: 0, w: 64, h: 64, offsetX: -32, offsetY: -32 },
              { sx: 64, sy: 0, w: 64, h: 64, offsetX: -32, offsetY: -32 },
              { sx: 128, sy: 0, w: 64, h: 64, offsetX: -32, offsetY: -32 },
            ],
            asset: { url: '/html5/test.png', width: 200, height: 200, exists: true },
          },
        },
      },
      exhibits: {
        999: {
          resources: {
            szFireEffectSwf: { logical: 'fx/test.swf' },
          },
        },
      },
      skills: {
        777: {
          iSkillEffectId: 999,
        },
      },
    },
    assets: {
      source: (r) => (r?.logical && mockHost.catalog.assets[r.logical]) || r,
      derived: (r) => r?.derived || (r?.logical && mockHost.catalog.assets[r.logical]?.derived) || null,
      recordMissing: () => {},
    },
    ensureResourceLoaded: () => {
      ensureCount += 1;
    },
    getCachedImage: () => ({ width: 200, height: 200, naturalWidth: 200, naturalHeight: 200 }),
    requestImage: () => {},
    playSound: () => {},
  };
  const catalogEffects = renderer.buildTankEffectItems(
    {
      ...detailStub,
      skills: [{ skillId: 777, slotKey: 'space', name: 'Test Skill' }],
    },
    mockHost.catalog,
    gokuManifest.defaultExternalId,
    mockHost,
  );
  assert.ok(catalogEffects.some((item) => item.skillId === 777));
  assert.equal(ensureCount, 0, 'buildTankEffectItems must not preload resources eagerly');

  // 5. Verify PracticeController does not duplicate activeEffects across frames,
  // defaults autoCenter to false for skill effects, and clears loop effects on cast_interrupted.
  const { PracticeController } = await import('../client/src/dev/tank_studio/practice_controller.js');
  const pc = new PracticeController(mockHost);
  const spawned = pc.spawnVfxResource({ logical: 'fx/test.swf' }, 500, 500, 0, {
    layer: 'above-actors',
    loop: true,
    skillId: 777,
    casterId: 1,
  });
  assert.ok(spawned, 'spawnVfxResource should create effect');
  assert.equal(spawned.autoCenter, false, 'skill VFX must default autoCenter to false');
  const noop = () => {};
  const mockCtx = {
    save: noop,
    restore: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    transform: noop,
    drawImage: noop,
  };
  const worldToScreen = (x, y) => ({ x, y });
  for (let i = 0; i < 30; i += 1) {
    const nowWall = i * 50;
    const normalTick = pc.effectClock.sample(nowWall);
    pc._drawEffectsLayer(mockCtx, 'below-actors', nowWall, normalTick, worldToScreen);
    pc._drawEffectsLayer(mockCtx, 'above-actors', nowWall, normalTick, worldToScreen);
    assert.equal(pc.activeEffects.length, 1, `activeEffects duplicated at frame ${i}`);
  }
  pc.applySnapshot({
    timeMs: 1000,
    player: { x: 500, y: 500, slots: [], buffs: [] },
    actors: [{ objectId: 1, isSelf: true, x: 500, y: 500, hp: 100, maxHp: 100, alive: true, camp: 1 }],
    projectiles: [],
    sceneItems: [],
    events: [{ seq: 1, kind: 'cast_interrupted', actorId: 1, skillId: 777 }],
  });
  assert.equal(pc.activeEffects.length, 0, 'cast_interrupted must remove matching looping skill effect');

  console.log('M11.5 Tank Studio Frontend OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
