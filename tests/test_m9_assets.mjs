import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Allow Node 24 ESM tests to import Vite modules that include CSS or ?url imports.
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

// Minimal DOM stub for testing client UI/asset modules in Node 24 without a browser.
function createFakeElement(tag) {
  const listeners = new Map();
  const children = [];
  const classes = new Set();
  const attrs = new Map();
  const node = {
    tagName: String(tag).toUpperCase(),
    textContent: '',
    alt: '',
    title: '',
    src: '',
    hidden: false,
    draggable: true,
    decoding: '',
    loading: '',
    complete: false,
    naturalWidth: 0,
    naturalHeight: 0,
    style: {},
    dataset: {},
    children,
    classList: {
      add: (...names) => names.forEach((n) => n && classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (n) => classes.has(n),
    },
    get className() { return [...classes].join(' '); },
    set className(val) {
      classes.clear();
      for (const part of String(val || '').split(/\s+/)) if (part) classes.add(part);
    },
    append(...items) { children.push(...items); },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type) {
      for (const fn of (listeners.get(type) || []).slice()) fn({ target: node });
    },
  };
  return node;
}

const fakeDoc = {
  baseURI: 'http://127.0.0.1:18083/html5/',
  hidden: false,
  createElement: createFakeElement,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.document = fakeDoc;
globalThis.location = new URL(fakeDoc.baseURI);

// 1. Test runtime_paths.ts under '/' and '/bangbang/' subpath deployments
const rp = await import('../client/src/core/runtime_paths.ts');

assert.equal(rp.appRootPrefix('http://127.0.0.1:18083/html5/'), '');
assert.equal(rp.appRootPrefix('https://game.example.com/bangbang/html5/'), '/bangbang');
assert.equal(rp.appRootPrefix('https://game.example.com/bangbang/html5/index.html'), '/bangbang');
assert.equal(rp.appRootPrefix('https://game.example.com/a/b/html5/'), '/a/b');

// Root deployment
assert.equal(rp.resolveAssetUrl('/rez/zh_CN/avatar/test.png', 'http://127.0.0.1:18083/html5/'), '/rez/zh_CN/avatar/test.png');
assert.equal(rp.resolveAppRoute('capi/normalshopquery.php', 'http://127.0.0.1:18083/html5/'), '/capi/normalshopquery.php');
assert.equal(rp.resolveAppRoute('/html5/ws', 'http://127.0.0.1:18083/html5/'), '/html5/ws');

// Subpath '/bangbang/' deployment
const subHref = 'https://game.example.com/bangbang/html5/';
assert.equal(rp.resolveAssetUrl('/rez/zh_CN/avatar/test.png', subHref), '/bangbang/rez/zh_CN/avatar/test.png');
assert.equal(rp.resolveAssetUrl('/html5/assets_m81/a.png', subHref), '/bangbang/html5/assets_m81/a.png');
// Idempotent: already-prefixed URL must not double-prefix
assert.equal(rp.resolveAssetUrl('/bangbang/rez/zh_CN/avatar/test.png', subHref), '/bangbang/rez/zh_CN/avatar/test.png');
// External, data, blob, and relative URLs stay unchanged
assert.equal(rp.resolveAssetUrl('https://cdn.example.com/x.png', subHref), 'https://cdn.example.com/x.png');
assert.equal(rp.resolveAssetUrl('data:image/png;base64,AAA', subHref), 'data:image/png;base64,AAA');
assert.equal(rp.resolveAssetUrl('./m8_ui_catalog.json', subHref), './m8_ui_catalog.json');
// API & WebSocket routes
assert.equal(rp.resolveAppRoute('capi/normalshopquery.php', subHref), '/bangbang/capi/normalshopquery.php');
assert.equal(rp.resolveAppRoute('/api/login', subHref), '/bangbang/api/login');
assert.equal(rp.resolveAppRoute('/html5/ws', subHref), '/bangbang/html5/ws');
// Prefix stripping
assert.equal(rp.stripAppRootPrefix('/bangbang/rez/zh_CN/avatar/test.png', subHref), '/rez/zh_CN/avatar/test.png');
assert.equal(rp.stripAppRootPrefix('/rez/zh_CN/avatar/test.png', subHref), '/rez/zh_CN/avatar/test.png');

// 2. Test thumbnail_cache.ts (lazy, cache hit/reuse, genuine-missing fallback, invalidation, no battle preload)
const tcSource = fs.readFileSync(path.join(ROOT, 'client/src/resources/thumbnail_cache.ts'), 'utf-8');
for (const forbidden of ['battle_catalog_loader', 'robo_ui_loader', 'asset_store', 'battle_view']) {
  assert.ok(!tcSource.includes(forbidden), `thumbnail_cache.ts must not import battle module ${forbidden}`);
}

const tc = await import('../client/src/resources/thumbnail_cache.ts');
tc.clearThumbnailCache();
fakeDoc.baseURI = subHref;
globalThis.location = new URL(subHref);

const img1 = createFakeElement('img');
const resolved1 = tc.bindCachedImage(img1, '/rez/zh_CN/avatar/53a1676202cb7a69b1cb99a8b863c7cc.png', {
  lazy: true,
  label: 'Iron Man',
  fallbackOnError: true,
});
assert.equal(resolved1, '/bangbang/rez/zh_CN/avatar/53a1676202cb7a69b1cb99a8b863c7cc.png');
assert.equal(img1.src, '/bangbang/rez/zh_CN/avatar/53a1676202cb7a69b1cb99a8b863c7cc.png');
assert.equal(img1.loading, 'lazy');
assert.equal(img1.decoding, 'async');
assert.equal(img1.dataset.thumbnailCache, 'miss');

// Simulate browser load completion
img1.naturalWidth = 200;
img1.naturalHeight = 200;
img1.dispatch('load');

// Second bind of same image reuses cache
const img2 = createFakeElement('img');
tc.bindCachedImage(img2, '/rez/zh_CN/avatar/53a1676202cb7a69b1cb99a8b863c7cc.png', { lazy: true, fallbackOnError: true });
assert.equal(img2.dataset.thumbnailCache, 'hit');
assert.equal(tc.thumbnailCacheStats().loaded, 1);
assert.equal(tc.thumbnailCacheStats().hits, 1);

// Genuine disk 404 triggers clean fallback SVG only on error
const missingImg = createFakeElement('img');
tc.bindCachedImage(missingImg, '/rez/zh_CN/avatar/genuinely_missing.png', {
  lazy: true,
  label: 'Missing Tank',
  fallbackOnError: true,
});
missingImg.dispatch('error');
assert.equal(missingImg.dataset.assetMissing, 'true');
assert.equal(missingImg.dataset.assetFallback, 'missing-on-disk');
assert.equal(missingImg.src, tc.MISSING_ASSET_FALLBACK_DATA_URI);
assert.equal(missingImg.hidden, false);

// Subsequent bind of known-missing URL serves fallback immediately without extra fetch
const missingImg2 = createFakeElement('img');
tc.bindCachedImage(missingImg2, '/rez/zh_CN/avatar/genuinely_missing.png', { fallbackOnError: true });
assert.equal(missingImg2.src, tc.MISSING_ASSET_FALLBACK_DATA_URI);

// Invalidation clears cached error state
tc.invalidateThumbnail('/rez/zh_CN/avatar/genuinely_missing.png');
assert.equal(tc.thumbnailCacheStats().error, 0);

// 3. Test shop_ui.js validation & icon rendering (both '/' and '/bangbang/')
const shopUi = await import('../client/src/features/shop/shop_ui.js');
const rawShopCatalog = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'server/bangbang/gameplay/data/normal_shop_catalog.json'), 'utf-8')
);
const publicCatalog = {
  v: rawShopCatalog.v,
  revision: rawShopCatalog.revision,
  tabs: rawShopCatalog.tabs,
  offers: rawShopCatalog.offers,
  boxes: rawShopCatalog.boxes,
};
assert.doesNotThrow(() => shopUi.validateNormalShopCatalog(publicCatalog));

const ironManOffer = rawShopCatalog.offers.find((o) => o.itemId === 10000001 && o.grantKind === 'tank');
assert.ok(ironManOffer, 'Iron Man tank offer must exist');
assert.equal(ironManOffer.icon.width, 200);
assert.equal(ironManOffer.icon.height, 200);
assert.ok(!ironManOffer.icon.url.includes('/micro/'), 'Iron Man offer must not use micro icon');
assert.equal(shopUi.validShopIcon(ironManOffer.icon), true);
// Prefixed URL under /bangbang/ also passes validShopIcon
assert.equal(
  shopUi.validShopIcon({ ...ironManOffer.icon, url: `/bangbang${ironManOffer.icon.url}` }),
  true
);
// Traversal and unknown prefixes stay blocked
assert.equal(shopUi.validShopIcon({ ...ironManOffer.icon, url: '/rez/../secret.png' }), false);
assert.equal(shopUi.validShopIcon({ ...ironManOffer.icon, url: '/evil/rez/x.png' }), false);

const shopIconBox = shopUi.normalShopIcon(ironManOffer.icon, ironManOffer.name);
assert.ok(shopIconBox, 'normalShopIcon must render a wrapper');
const shopImg = shopIconBox.children[0];
assert.equal(shopImg.loading, 'lazy');
assert.equal(shopImg.src, `/bangbang${ironManOffer.icon.url}`);

// 4. Test M8UIAssets.createPortrait for all 13 selectionHead-only tanks + genuine missing fallback
const { M8UIAssets } = await import('../client/src/resources/ui_asset_registry.js');
const m7 = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m7_robo_ui_catalog.json'), 'utf-8'));
const m81 = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m81_panel_catalog.json'), 'utf-8'));
const m82 = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m82_animation_catalog.json'), 'utf-8'));

const uiAssets = new M8UIAssets();
uiAssets.hud = m7;
uiAssets.panels = {
  ...m81,
  selectionHeads: { ...m81.selectionHeads, ...m82.selectionHeads },
};
uiAssets.presentation = { portraits: {}, halos: {} };

const thirteenExternals = [483, 10504, 452, 641, 661, 721, 781, 867, 823, 870, 864, 880, 886];
for (const ext of thirteenExternals) {
  const portrait = uiAssets.createPortrait(ext, { size: 100, animate: false });
  assert.notEqual(portrait.dataset.missingPortrait, 'true', `Tank externalId=${ext} must not be missingPortrait`);
  assert.equal(portrait.dataset.portraitSource, 'selectionHead', `Tank externalId=${ext} should resolve via selectionHead`);
  const content = portrait.children[0];
  const img = content.children[0];
  assert.equal(img.tagName, 'IMG');
  assert.ok(img.src.startsWith('/bangbang/rez/') || img.src.startsWith('/bangbang/html5/'), `Unexpected src for ${ext}: ${img.src}`);
  assert.equal(img.loading, 'lazy');
}

// Genuinely missing externalId shows clean missing fallback
const trulyMissing = uiAssets.createPortrait(9999999, { size: 200, animate: false });
assert.equal(trulyMissing.dataset.missingPortrait, 'true');
const missingContent = trulyMissing.children[0];
const fallbackImg = missingContent.children[0];
assert.equal(fallbackImg.tagName, 'IMG');
assert.equal(fallbackImg.src, tc.MISSING_ASSET_FALLBACK_DATA_URI);
assert.equal(fallbackImg.dataset.assetFallback, 'missing-on-disk');

// 5. Test Account UI Bag 6 skinExternalForItem helper
const { M8AccountUI } = await import('../client/src/features/lobby/account_ui.js');
const m8Garage = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/html5/m8_garage_catalog.json'), 'utf-8'));
const accountFake = Object.create(M8AccountUI.prototype);
accountFake.bag = 6;
accountFake.assets = { garage: m8Garage };
const sampleSkin = m8Garage.skins.find((s) => s.ready);
assert.ok(sampleSkin, 'Must have a ready skin in garage catalog');
assert.equal(accountFake.skinExternalForItem({ templateId: sampleSkin.itemId }, {}), sampleSkin.externalId);
assert.equal(accountFake.skinExternalForItem({ templateId: 99999999 }, { reuse: { iReuseB: 10701 } }), 10701);

uiAssets.dispose();
console.log('ALL_M9_ASSET_NODE_TESTS_OK');
