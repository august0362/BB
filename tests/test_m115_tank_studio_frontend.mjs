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

  console.log('M11.5 Tank Studio Frontend OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
