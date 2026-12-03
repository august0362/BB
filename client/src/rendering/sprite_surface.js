import {NativeColorFilterRenderer} from './sprite_filters.js';
import {graphicsQualityPreference, saveGraphicsQualityPreference} from './graphics_quality.ts';

export {graphicsQualityPreference, saveGraphicsQualityPreference};

/** A small textured-quad renderer; it has no game or collision logic.
 * Both backends draw the same source rectangles, pivots, opacity and rotation.
 * WebGL is preferred; Canvas2D is a supported fallback when GL is unavailable.
 */
const MAX_BATCH_QUADS = 512;
const BATCH_FLOATS_PER_VERTEX = 5;
const BATCH_FLOATS_PER_QUAD = 6 * BATCH_FLOATS_PER_VERTEX;

export function rendererPreference(storage) {
  try { return (storage ?? globalThis.localStorage)?.getItem('bb-renderer') === 'canvas' ? 'canvas' : 'auto'; }
  catch { return 'auto'; }
}

export function saveRendererPreference(value, storage) {
  if (!['auto', 'canvas'].includes(value)) throw new Error('Chế độ đồ họa không hợp lệ.');
  try { (storage ?? globalThis.localStorage)?.setItem('bb-renderer', value); }
  catch { throw new Error('Trình duyệt chưa cho lưu cài đặt đồ họa.'); }
}

export class SpriteSurface {
  constructor(canvas, {forceCanvas = false, onContextLost = () => {}} = {}) {
    this.canvas = canvas;
    this.width = 1; this.height = 1; this.drawCalls = 0; this.textureBytes = 0;
    this.textures = new Map(); this.lost = false; this.fallbackReason = forceCanvas ? 'user-compatibility' : null;
    this.uploadStats={count:0,bytes:0,totalMs:0,maxMs:0,warmCount:0,warmBytes:0,warmMs:0};
    this.transform = {scale: 1, x: 0, y: 0};
    this.vertexData = new Float32Array(24); this.cornerData = new Float32Array(16);
    this.cornerOrder = [0, 1, 2, 0, 2, 3];
    this.batchFloats = new Float32Array(MAX_BATCH_QUADS * BATCH_FLOATS_PER_QUAD);
    this.batchCount = 0; this.batchTexture = null; this.batchAdditive = false; this.batchNearest = false;
    this.batchedSprites = 0; this.flushes = 0; this.activeProgram = 'single';
    this.bufferAllocations = 0; this.vertexUpdates = 0;
    this.textureFiltering = 'linear';
    this.imageSmoothingQuality = 'high';
    this.colorFiltersEnabled = true;
    this.requestedAttributes = {alpha: false, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: true, preserveDrawingBuffer: false,
      powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false};
    try { this.gl = !forceCanvas && canvas.getContext('webgl', this.requestedAttributes); }
    catch { this.gl = null; this.fallbackReason = 'webgl-creation-failed'; }
    if (this.gl) {
      try { this.initializeGL(); }
      catch {
        // A canvas cannot change context type after acquiring WebGL. Replace
        // only this still-unbound drawing node before BattleInput attaches.
        try { this.gl.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Fall back even if the driver is lost. */ }
        const replacement = canvas.cloneNode(false); canvas.replaceWith(replacement);
        this.canvas = canvas = replacement; this.gl = null;
        this.fallbackReason = 'webgl-initialization-failed';
      }
    }
    if (this.gl) {
      this.backend = 'WebGL'; this.readDriverInfo();
      canvas.addEventListener('webglcontextlost', event => {
        event.preventDefault(); this.lost = true; this.colorFilters?.dispose({lost: true}); onContextLost();
      });
      canvas.addEventListener('webglcontextrestored', () => {
        try {
          this.textures.clear(); this.textureBytes = 0; this.initializeGL();
          this.lost = false; this.restoreError = null; this.readDriverInfo();
          this.resize(this.width, this.height, this.pixelRatio || 1);
        } catch {
          // Keep the DOM/settings usable if this driver cannot restore. The
          // compatibility selector reconnects on a fresh Canvas2D surface.
          this.lost = true; this.restoreError = 'webgl-restoration-failed';
          onContextLost({reason: this.restoreError});
        }
      });
    } else {
      this.backend = 'Canvas2D';
      this.fallbackReason ||= 'webgl-unavailable';
      this.context = canvas.getContext('2d', {alpha: false});
      if (!this.context) throw new Error('Trình duyệt không tạo được bề mặt hiển thị trận.');
      this.driver = {acceleration: 'browser-managed', renderer: null, vendor: null};
    }
  }

  readDriverInfo() {
    const gl = this.gl;
    let vendor = null, renderer = null;
    try {
      const extension = gl.getExtension('WEBGL_debug_renderer_info');
      if (extension) {
        vendor = gl.getParameter(extension.UNMASKED_VENDOR_WEBGL);
        renderer = gl.getParameter(extension.UNMASKED_RENDERER_WEBGL);
      }
    } catch { /* Privacy settings may hide the driver. Rendering still works. */ }
    const software = /swiftshader|llvmpipe|softpipe|lavapipe|swrast|software|basic render driver/i.test(renderer || '');
    this.driver = {vendor, renderer, acceleration: software ? 'software-reported'
      : renderer ? 'gpu-reported' : 'unknown'};
    this.contextAttributes = gl.getContextAttributes();
  }

  setRenderOptions({textureFiltering, imageSmoothingQuality, colorFiltersEnabled} = {}) {
    const nextFilter = textureFiltering === 'nearest' ? 'nearest' : textureFiltering === 'linear' ? 'linear' : this.textureFiltering;
    const filterChanged = nextFilter !== this.textureFiltering;
    this.textureFiltering = nextFilter;
    if (imageSmoothingQuality === 'low' || imageSmoothingQuality === 'medium' || imageSmoothingQuality === 'high') {
      this.imageSmoothingQuality = imageSmoothingQuality;
    }
    if (typeof colorFiltersEnabled === 'boolean') this.colorFiltersEnabled = colorFiltersEnabled;
    if (filterChanged && this.gl && !this.lost) {
      this.flush();
      const gl = this.gl;
      const mode = this.textureFiltering === 'nearest' ? gl.NEAREST : gl.LINEAR;
      for (const tex of this.textures.values()) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mode);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, mode);
      }
    }
  }

  snapshot() {
    return {backend: this.backend, preference: this.fallbackReason === 'user-compatibility' ? 'canvas' : 'auto',
      fallbackReason: this.fallbackReason, contextLost: this.lost, ...this.driver,
      restoreError: this.restoreError || null,
      textureFiltering: this.textureFiltering,
      imageSmoothingQuality: this.imageSmoothingQuality,
      colorFiltersEnabled: this.colorFiltersEnabled,
      requestedAttributes: {...this.requestedAttributes}, contextAttributes: this.contextAttributes || null,
      maxTextureSize: this.maxTextureSize || null, textureBytes: this.textureBytes,
      uploads:{...this.uploadStats},prewarm:this.prewarmResult?{...this.prewarmResult}:null,
      drawCalls: this.drawCalls, batchedSprites: this.batchedSprites, flushes: this.flushes,
      vertexUpdates: this.vertexUpdates, bufferAllocations: this.bufferAllocations,
      colorFilter: this.colorFilters?.snapshot() || {backend: this.backend, passes: 0, framePasses: 0,
        failures: 0, lastError: null, gpuReadbacks: 0, canvasPixelReads: 0, cacheHits: 0,
        cacheEntries: 0, targetBytes: 0}};
  }

  withTransform(x, y, scale, draw) {
    const old = this.transform;
    this.transform = {scale: old.scale * scale,
      x: old.x + old.scale * x * (1 - scale), y: old.y + old.scale * y * (1 - scale)};
    try { return draw(); } finally { this.transform = old; }
  }

  withColorMatrix(matrix, draw, {alpha = 1, key = ''} = {}) {
    if (!this.colorFiltersEnabled) {
      draw();
      return {drawn: true, applied: false};
    }
    if (this.groupCapture) throw new Error('Nested native color filters are not supported');
    this.flush();
    const commands = []; this.groupCapture = commands;
    try { draw(); } finally { this.groupCapture = null; }
    this.colorFilters ??= new NativeColorFilterRenderer(this);
    return this.colorFilters.render(commands, matrix, {alpha, key});
  }

  bindMainProgram() {
    const gl = this.gl;
    if (!gl || !this.program) return;
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.enableVertexAttribArray(this.positionAttribute);
    gl.enableVertexAttribArray(this.uvAttribute);
    if (this.batchAlphaAttr >= 0 && this.batchAlphaAttr !== this.positionAttribute && this.batchAlphaAttr !== this.uvAttribute) {
      gl.disableVertexAttribArray(this.batchAlphaAttr);
    }
    gl.vertexAttribPointer(this.positionAttribute, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(this.uvAttribute, 2, gl.FLOAT, false, 16, 8);
    gl.uniform2f(this.viewUniform, this.width, this.height);
    this.activeProgram = 'single';
  }

  bindBatchProgram() {
    const gl = this.gl;
    if (!gl || !this.batchProgram) return;
    if (this.activeProgram === 'batch') return;
    gl.useProgram(this.batchProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.batchBuffer);
    gl.enableVertexAttribArray(this.batchPosAttr);
    gl.enableVertexAttribArray(this.batchUvAttr);
    gl.enableVertexAttribArray(this.batchAlphaAttr);
    gl.vertexAttribPointer(this.batchPosAttr, 2, gl.FLOAT, false, 20, 0);
    gl.vertexAttribPointer(this.batchUvAttr, 2, gl.FLOAT, false, 20, 8);
    gl.vertexAttribPointer(this.batchAlphaAttr, 1, gl.FLOAT, false, 20, 16);
    gl.uniform2f(this.batchViewUniform, this.width, this.height);
    this.activeProgram = 'batch';
  }

  initializeGL() {
    const gl = this.gl;
    const shader = (type, source) => {
      const value = gl.createShader(type); gl.shaderSource(value, source); gl.compileShader(value);
      if (!gl.getShaderParameter(value, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(value));
      return value;
    };
    const buildProgram = (vsSource, fsSource) => {
      const vertex = shader(gl.VERTEX_SHADER, vsSource);
      const fragment = shader(gl.FRAGMENT_SHADER, fsSource);
      const prog = gl.createProgram();
      gl.attachShader(prog, vertex); gl.attachShader(prog, fragment);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.deleteShader(vertex); gl.deleteShader(fragment);
      return prog;
    };
    const program = buildProgram(`
      attribute vec2 a_position; attribute vec2 a_uv;
      uniform vec2 u_view; varying vec2 v_uv;
      void main() { gl_Position = vec4(a_position.x / u_view.x * 2.0 - 1.0,
        1.0 - a_position.y / u_view.y * 2.0, 0.0, 1.0); v_uv = a_uv; }
    `, `
      precision mediump float; varying vec2 v_uv;
      uniform sampler2D u_image; uniform float u_alpha;
      void main() { gl_FragColor = texture2D(u_image, v_uv) * u_alpha; }
    `);
    this.program = program; gl.useProgram(program);
    this.vertexBuffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.vertexData.byteLength, gl.STREAM_DRAW); this.bufferAllocations += 1;
    this.positionAttribute = gl.getAttribLocation(program, 'a_position');
    this.uvAttribute = gl.getAttribLocation(program, 'a_uv');
    this.viewUniform = gl.getUniformLocation(program, 'u_view');
    this.alphaUniform = gl.getUniformLocation(program, 'u_alpha');
    gl.uniform1i(gl.getUniformLocation(program, 'u_image'), 0);

    const batchProgram = buildProgram(`
      attribute vec2 a_position; attribute vec2 a_uv; attribute float a_alpha;
      uniform vec2 u_view; varying vec2 v_uv; varying float v_alpha;
      void main() { gl_Position = vec4(a_position.x / u_view.x * 2.0 - 1.0,
        1.0 - a_position.y / u_view.y * 2.0, 0.0, 1.0); v_uv = a_uv; v_alpha = a_alpha; }
    `, `
      precision mediump float; varying vec2 v_uv; varying float v_alpha;
      uniform sampler2D u_image;
      void main() { gl_FragColor = texture2D(u_image, v_uv) * v_alpha; }
    `);
    this.batchProgram = batchProgram;
    this.batchBuffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.batchBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.batchFloats.byteLength, gl.STREAM_DRAW); this.bufferAllocations += 1;
    this.batchPosAttr = gl.getAttribLocation(batchProgram, 'a_position');
    this.batchUvAttr = gl.getAttribLocation(batchProgram, 'a_uv');
    this.batchAlphaAttr = gl.getAttribLocation(batchProgram, 'a_alpha');
    this.batchViewUniform = gl.getUniformLocation(batchProgram, 'u_view');
    gl.useProgram(batchProgram);
    gl.uniform1i(gl.getUniformLocation(batchProgram, 'u_image'), 0);

    this.batchCount = 0; this.batchTexture = null;
    this.bindMainProgram();
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.clearColor(0.035, 0.055, 0.07, 1);
    this.maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  }

  resize(width, height, pixelRatio = Math.min(devicePixelRatio || 1, 2)) {
    this.width = Math.max(1, width); this.height = Math.max(1, height); this.pixelRatio = pixelRatio;
    const w = Math.round(this.width * pixelRatio), h = Math.round(this.height * pixelRatio);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w; this.canvas.height = h;
    }
    if (this.gl) {
      this.gl.viewport(0, 0, w, h);
      this.gl.useProgram(this.program);
      this.gl.uniform2f(this.viewUniform, this.width, this.height);
      if (this.batchProgram) {
        this.gl.useProgram(this.batchProgram);
        this.gl.uniform2f(this.batchViewUniform, this.width, this.height);
      }
      this.activeProgram = null;
      this.bindMainProgram();
    } else this.context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  }

  clear() {
    this.batchCount = 0; this.batchTexture = null;
    this.drawCalls = 0; this.batchedSprites = 0; this.flushes = 0; this.vertexUpdates = 0;
    this.colorFilters?.beginFrame();
    if (this.lost) return;
    if (this.gl) this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    else {
      this.context.globalAlpha = 1; this.context.globalCompositeOperation = 'source-over';
      this.context.fillStyle = '#090e12'; this.context.fillRect(0, 0, this.width, this.height);
    }
  }

  flush() {
    const gl = this.gl;
    if (!gl || this.batchCount === 0 || this.lost) {
      this.batchCount = 0; this.batchTexture = null;
      return;
    }
    this.bindBatchProgram();
    gl.bindTexture(gl.TEXTURE_2D, this.batchTexture);
    const nearest = this.batchNearest;
    const overrideFilter = nearest && this.textureFiltering !== 'nearest';
    if (overrideFilter) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    try {
      gl.blendFunc(gl.ONE, this.batchAdditive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      const count = this.batchCount;
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.batchFloats.subarray(0, count * BATCH_FLOATS_PER_QUAD));
      this.vertexUpdates += 1;
      this.drawCalls += 1;
      this.flushes += 1;
      gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    } finally {
      if (overrideFilter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      }
      this.batchCount = 0;
      this.batchTexture = null;
    }
  }

  texture(image, {warm=false}={}) {
    let value = this.textures.get(image);
    if (value) return value;
    const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
    if (width > this.maxTextureSize || height > this.maxTextureSize) {
      throw new Error(`Ảnh ${width}×${height} vượt giới hạn texture của trình duyệt.`);
    }
    const gl = this.gl, begun=performance.now();
    const filterMode = this.textureFiltering === 'nearest' ? gl.NEAREST : gl.LINEAR;
    value = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, value);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filterMode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filterMode);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    this.textures.set(image, value); this.textureBytes += width * height * 4;
    const elapsed=performance.now()-begun,bytes=width*height*4,s=this.uploadStats;
    s.count++;s.bytes+=bytes;s.totalMs+=elapsed;s.maxMs=Math.max(s.maxMs,elapsed);
    if(warm){s.warmCount++;s.warmBytes+=bytes;s.warmMs+=elapsed;}
    return value;
  }

  async prepareTextures(urls,images,{current=()=>true,progress=()=>{},
    priorityUrls=[],maxBytes=384*1024*1024,batchMs=4}={}) {
    // Upload opening textures first, then the rest of the match within the
    // graphics budget. Excess pages remain available from the decoded cache.
    const begun=performance.now(),result={count:0,bytes:0,skipped:0,cancelled:false,elapsedMs:0};
    if(!this.gl||this.lost){this.prewarmResult=result;return result;}
    let bytes=this.textureBytes;
    const priority=new Set(priorityUrls);
    const queue=[];
    for(const url of new Set([...priority,...(urls||[])])){
      const image=images.get(url);if(!image)continue;
      const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
      const size=width*height*4;
      if(this.textures.has(image))continue;
      if(bytes+size>maxBytes||width>this.maxTextureSize||height>this.maxTextureSize){
        result.skipped++;continue;
      }
      bytes+=size;queue.push({url,image,size});
    }
    let index=0;progress({stage:'graphics',completed:0,total:queue.length});
    const nextFrame=()=>new Promise(resolve=>{
      let frame,timer;const done=()=>{cancelAnimationFrame(frame);clearTimeout(timer);resolve();};
      frame=requestAnimationFrame(done);timer=setTimeout(done,50);
    });
    while(index<queue.length){
      await nextFrame();
      if(!current()||this.lost){result.cancelled=true;break;}
      const batch=performance.now();
      do{
        const item=queue[index++];
        if(images.get(item.url)!==item.image){result.skipped++;continue;}
        this.texture(item.image,{warm:true});result.count++;result.bytes+=item.size;
      }while(index<queue.length&&performance.now()-batch<batchMs);
      progress({stage:'graphics',completed:index,total:queue.length});
    }
    if(result.count>0&&!this.lost)this.gl.flush();
    result.elapsedMs=performance.now()-begun;
    if(current())this.prewarmResult=result;
    return result;
  }

  draw(image, {sx = 0, sy = 0, sw, sh, x, y, width = sw, height = sh,
    rotation = 0, alpha = 1, flipX = false, flipY = false, additive = false, matrix = null, bitmapSmoothing}) {
    if (!image || !sw || !sh || !width || !height || alpha <= 0 || this.lost) return;
    x = x * this.transform.scale + this.transform.x; y = y * this.transform.scale + this.transform.y;
    width *= this.transform.scale; height *= this.transform.scale;
    const options = {sx, sy, sw, sh, x, y, width, height, rotation, alpha, flipX, flipY, additive, matrix,
      ...(bitmapSmoothing===false?{bitmapSmoothing:false}:{})};
    if (this.groupCapture) { this.groupCapture.push({image, options}); return; }
    this.drawTransformed(image, options);
  }

  drawTransformed(image, {sx, sy, sw, sh, x, y, width, height,
    rotation, alpha, flipX, flipY, additive, matrix, bitmapSmoothing}) {
    if (!this.gl) {
      this.drawCalls += 1;
      const c = this.context; c.save(); c.globalAlpha = alpha;
      const smooth = bitmapSmoothing !== false && this.textureFiltering !== 'nearest';
      c.imageSmoothingEnabled = smooth;
      if (smooth && 'imageSmoothingQuality' in c) c.imageSmoothingQuality = this.imageSmoothingQuality;
      c.globalCompositeOperation = additive ? 'lighter' : 'source-over';
      c.translate(x, y);
      if (matrix) c.transform(...matrix, 0, 0); else c.rotate(rotation);
      c.scale(flipX ? -1 : 1, flipY ? -1 : 1);
      c.drawImage(image, sx, sy, sw, sh, -width / 2, -height / 2, width, height); c.restore();
      return;
    }
    const gl = this.gl, iw = image.naturalWidth || image.width, ih = image.naturalHeight || image.height;
    const cos = Math.cos(rotation), sin = Math.sin(rotation);
    const a = matrix?.[0] ?? cos, b = matrix?.[1] ?? sin;
    const c = matrix?.[2] ?? -sin, d = matrix?.[3] ?? cos;
    const u0 = (sx + (flipX ? sw : 0)) / iw, v0 = (sy + (flipY ? sh : 0)) / ih;
    const u1 = (sx + (flipX ? 0 : sw)) / iw, v1 = (sy + (flipY ? 0 : sh)) / ih;
    const hw = width * 0.5, hh = height * 0.5;
    const x0 = x - hw * a - hh * c, y0 = y - hw * b - hh * d;
    const x1 = x + hw * a - hh * c, y1 = y + hw * b - hh * d;
    const x2 = x + hw * a + hh * c, y2 = y + hw * b + hh * d;
    const x3 = x - hw * a + hh * c, y3 = y - hw * b + hh * d;
    const texture = this.texture(image);
    const nearest = bitmapSmoothing === false || this.textureFiltering === 'nearest';
    if (!this.batchDirect && this.batchProgram) {
      if (this.batchCount > 0 && (this.batchTexture !== texture || this.batchAdditive !== !!additive
          || this.batchNearest !== nearest || this.batchCount >= MAX_BATCH_QUADS)) {
        this.flush();
      }
      this.batchTexture = texture;
      this.batchAdditive = !!additive;
      this.batchNearest = nearest;
      const dst = this.batchFloats;
      let o = this.batchCount * BATCH_FLOATS_PER_QUAD;
      // Triangle 1: 0, 1, 2
      dst[o] = x0; dst[o + 1] = y0; dst[o + 2] = u0; dst[o + 3] = v0; dst[o + 4] = alpha;
      dst[o + 5] = x1; dst[o + 6] = y1; dst[o + 7] = u1; dst[o + 8] = v0; dst[o + 9] = alpha;
      dst[o + 10] = x2; dst[o + 11] = y2; dst[o + 12] = u1; dst[o + 13] = v1; dst[o + 14] = alpha;
      // Triangle 2: 0, 2, 3
      dst[o + 15] = x0; dst[o + 16] = y0; dst[o + 17] = u0; dst[o + 18] = v0; dst[o + 19] = alpha;
      dst[o + 20] = x2; dst[o + 21] = y2; dst[o + 22] = u1; dst[o + 23] = v1; dst[o + 24] = alpha;
      dst[o + 25] = x3; dst[o + 26] = y3; dst[o + 27] = u0; dst[o + 28] = v1; dst[o + 29] = alpha;
      this.batchCount += 1;
      this.batchedSprites += 1;
      return;
    }
    this.drawCalls += 1;
    const vertices = this.vertexData;
    vertices[0] = x0; vertices[1] = y0; vertices[2] = u0; vertices[3] = v0;
    vertices[4] = x1; vertices[5] = y1; vertices[6] = u1; vertices[7] = v0;
    vertices[8] = x2; vertices[9] = y2; vertices[10] = u1; vertices[11] = v1;
    vertices[12] = x0; vertices[13] = y0; vertices[14] = u0; vertices[15] = v0;
    vertices[16] = x2; vertices[17] = y2; vertices[18] = u1; vertices[19] = v1;
    vertices[20] = x3; vertices[21] = y3; vertices[22] = u0; vertices[23] = v1;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const overrideFilter = nearest && this.textureFiltering !== 'nearest';
    if (overrideFilter) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    try {
      gl.blendFunc(gl.ONE, additive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(this.alphaUniform, alpha);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices); this.vertexUpdates += 1;
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } finally {
      if (overrideFilter) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      }
    }
  }

  dispose() {
    this.batchCount = 0; this.batchTexture = null;
    this.colorFilters?.dispose();
    if (!this.gl) return;
    for (const texture of this.textures.values()) this.gl.deleteTexture(texture);
    this.textures.clear(); this.textureBytes = 0;
  }

  releaseTexture(image) {
    const texture = this.textures.get(image);
    if (!texture || !this.gl) return;
    if (this.batchTexture === texture) this.flush();
    this.gl.deleteTexture(texture); this.textures.delete(image);
    this.textureBytes = Math.max(0, this.textureBytes
      - (image.naturalWidth || image.width) * (image.naturalHeight || image.height) * 4);
  }
}
