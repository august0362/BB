import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT, 'client');

// 1. Test TypeScript graphics_quality module (Node 24 native TS execution)
const gq = await import('../client/src/rendering/graphics_quality.ts');
const mem = new Map();
const fakeStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
};
assert.equal(gq.graphicsQualityPreference(fakeStorage), 'auto');
gq.saveGraphicsQualityPreference('low', fakeStorage);
assert.equal(gq.graphicsQualityPreference(fakeStorage), 'low');
assert.throws(() => gq.saveGraphicsQualityPreference('ultra', fakeStorage));
assert.equal(gq.resolveEffectiveQuality('auto', 'high', 25), 'low');
assert.equal(gq.resolveEffectiveQuality('auto', 'low', 10), 'high');
assert.equal(gq.resolveEffectiveQuality('high', 'low', 30), 'high');

// 2. Test SpriteSurface re-export + WebGL quad batching
const ss = await import('../client/src/rendering/sprite_surface.js');
assert.equal(ss.graphicsQualityPreference(fakeStorage), 'low');

const glStub = {
  ARRAY_BUFFER: 1,
  STATIC_DRAW: 2,
  DYNAMIC_DRAW: 3,
  STREAM_DRAW: 3,
  TRIANGLES: 4,
  ONE: 1,
  ONE_MINUS_SRC_ALPHA: 2,
  BLEND: 3,
  SRC_ALPHA: 4,
  TEXTURE_2D: 5,
  RGBA: 6,
  UNSIGNED_BYTE: 7,
  CLAMP_TO_EDGE: 8,
  LINEAR: 9,
  NEAREST: 10,
  TEXTURE_WRAP_S: 11,
  TEXTURE_WRAP_T: 12,
  TEXTURE_MIN_FILTER: 13,
  TEXTURE_MAG_FILTER: 14,
  VERTEX_SHADER: 15,
  FRAGMENT_SHADER: 16,
  COMPILE_STATUS: 17,
  LINK_STATUS: 18,
  FLOAT: 19,
  UNPACK_PREMULTIPLY_ALPHA_WEBGL: 20,
  createBuffer: () => ({}),
  bindBuffer: () => {},
  bufferData: () => {},
  bufferSubData: () => {},
  createShader: () => ({}),
  shaderSource: () => {},
  compileShader: () => {},
  getShaderParameter: () => true,
  createProgram: () => ({}),
  attachShader: () => {},
  linkProgram: () => {},
  getProgramParameter: () => true,
  getAttribLocation: () => 0,
  getUniformLocation: () => ({}),
  enableVertexAttribArray: () => {},
  vertexAttribPointer: () => {},
  disableVertexAttribArray: () => {},
  useProgram: () => {},
  uniform2f: () => {},
  uniform1i: () => {},
  uniform1f: () => {},
  uniform4fv: () => {},
  uniform1fv: () => {},
  enable: () => {},
  blendFunc: () => {},
  viewport: () => {},
  clearColor: () => {},
  clear: () => {},
  bindFramebuffer: () => {},
  createTexture: () => ({}),
  bindTexture: () => {},
  texParameteri: () => {},
  pixelStorei: () => {},
  texImage2D: () => {},
  deleteTexture: () => {},
  deleteShader: () => {},
  drawArrays: () => {},
  getExtension: () => null,
  getParameter: () => 4096,
  getContextAttributes: () => ({ alpha: false }),
};

const fakeCanvas = {
  width: 800,
  height: 600,
  getContext: () => glStub,
  addEventListener: () => {},
  cloneNode: () => fakeCanvas,
  replaceWith: () => {},
};
const surface = new ss.SpriteSurface(fakeCanvas);
surface.resize(800, 600, 1);
const imgA = { width: 32, height: 32, complete: true, naturalWidth: 32, naturalHeight: 32 };
const imgB = { width: 32, height: 32, complete: true, naturalWidth: 32, naturalHeight: 32 };
surface.draw(imgA, { sx: 0, sy: 0, sw: 32, sh: 32, x: 10, y: 10, width: 32, height: 32 });
surface.draw(imgA, { sx: 0, sy: 0, sw: 32, sh: 32, x: 20, y: 10, width: 32, height: 32 });
surface.draw(imgA, { sx: 0, sy: 0, sw: 32, sh: 32, x: 30, y: 10, width: 32, height: 32 });
surface.draw(imgB, { sx: 0, sy: 0, sw: 32, sh: 32, x: 40, y: 10, width: 32, height: 32 });
surface.draw(imgB, { sx: 0, sy: 0, sw: 32, sh: 32, x: 50, y: 10, width: 32, height: 32, additive: true });
surface.flush();
assert.equal(surface.batchedSprites, 5);
assert.equal(surface.flushes, 3);
assert.equal(surface.drawCalls, 3);

// 3. Test TypeScript catalog_cache module (dedup + ETag no-cache + SHA-256)
const cc = await import('../client/src/resources/catalog_cache.ts');
let fetchCount = 0;
let lastCacheMode = null;
const origFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  fetchCount += 1;
  lastCacheMode = init?.cache;
  const body = JSON.stringify({ ok: true, count: fetchCount });
  return {
    ok: true,
    status: 200,
    json: async () => JSON.parse(body),
    arrayBuffer: async () => new TextEncoder().encode(body).buffer,
  };
};
try {
  cc.clearCatalogCache();
  const [a, b] = await Promise.all([
    cc.fetchCatalogJson('./mock.json'),
    cc.fetchCatalogJson('./mock.json'),
  ]);
  assert.equal(fetchCount, 1);
  assert.equal(lastCacheMode, 'no-cache');
  assert.deepEqual(a, b);
  const v1 = await cc.fetchCatalogWithSha256('./mock.json');
  const v2 = await cc.fetchCatalogWithSha256('./mock.json');
  assert.equal(fetchCount, 2);
  assert.equal(v1.sha256.length, 64);
  assert.equal(v1.sha256, v2.sha256);
} finally {
  globalThis.fetch = origFetch;
}

// 4. Verify Vite build output in client/dist
const distHtmlPath = path.join(CLIENT_DIR, 'dist', 'index.html');
assert.ok(fs.existsSync(distHtmlPath), 'Missing client/dist/index.html');
const distHtml = fs.readFileSync(distHtmlPath, 'utf-8');
assert.ok(!distHtml.includes('type="importmap"'), 'Legacy importmap must be absent from dist/index.html');
assert.ok(distHtml.includes('./bundles/'), 'Built dist/index.html must reference ./bundles/');

console.log('FRONTEND_BUILD_AND_TS_TESTS_OK');
