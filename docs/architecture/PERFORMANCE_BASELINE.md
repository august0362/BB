# BangBang HTML5 Offline — Performance Baseline

## 1. Test Environment & Methodology

All backend and HTTP measurements below were executed in an **isolated benchmark harness** using the bundled CPython `3.13.15` x64 interpreter on Windows, with a clean SQLite backup copy in a scratch directory (`BB_DATABASE`), C++ ABI 1 accelerators active (`bb_geometry.dll`, `_bb_checkpoint.pyd`), and zero production state modified.

- **Simulation scenarios** (Map 19 — Robo, 25 warmup ticks + **300 measured ticks = 6.0 s** at 50 Hz / `20 ms` tick budget):
  - `idle_passive_1v1`: 1 human + 1 passive enemy (`bot_attacks=False`, 108 actors including map NPCs).
  - `1v1_legacy`, `1v1_elite`: 1 human vs 1 active bot (`legacy` vs `elite_v1` ProV3).
  - `3v3_legacy`, `3v3_elite`: 1 human + 2 ally bots vs 3 enemy bots (112 actors).
  - `5v5_legacy`, `5v5_elite`: 1 human + 4 ally bots vs 5 enemy bots (116 actors).
- **Memory**: Measured with Windows `GetProcessMemoryInfo` (`WorkingSetSize` / `PeakWorkingSetSize`) without `tracemalloc` overhead so timing results are distortion-free.
- **Headless browser limitation**: No interactive GPU Chrome session was attached in this CLI environment; all client WebGL/FPS/VRAM metrics are explicitly marked **Not Measured (Headless Environment)** in Section 5 along with exact instructions to capture them.

---

## 2. Measured Server Simulation, AI, Serialization & Persistence Baseline

| Scenario | Actors | Init (ms) | Tick p50 (ms) | Tick p95 (ms) | Tick p99 (ms) | Tick Max (ms) | Nav Calls / 300t | Nav p50 / Max (ms) | Snap (KB) | C++ Dump p50 / p95 (ms) | Restore p50 (ms) | SQLite Save p50 / p95 (ms) | RSS / Peak (MB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `idle_passive_1v1` | 108 | 296.62 | 0.075 | 0.301 | 0.408 | 0.576 | 0 | 0.0 / 0.0 | 49.7 | 1.799 / 2.295 | 14.94 | 0.063 / 0.087 | 68.63 / 68.66 |
| `1v1_legacy` | 108 | 6.99 | 0.115 | 1.212 | 2.249 | 2.458 | 17 | 0.174 / 1.492 | 53.8 | 1.835 / 2.131 | 18.76 | 0.130 / 0.230 | 79.32 / 79.36 |
| `1v1_elite` | 108 | 15.33 | 0.159 | 2.260 | 3.360 | 7.913 | 17 | 0.344 / 5.337 | 53.5 | 4.369 / 5.086 | 33.73 | 0.190 / 0.272 | 84.10 / 84.13 |
| `3v3_legacy` | 112 | 20.90 | 1.194 | 7.495 | 10.493 | 24.806 | 38 | 1.047 / 17.269 | 78.5 | 8.627 / 13.931 | 47.38 | 0.273 / 0.597 | 88.34 / 89.28 |
| `3v3_elite` | 112 | 16.97 | 1.512 | 8.031 | 13.152 | 27.167 | 37 | 1.126 / 19.361 | 81.9 | 7.428 / 11.869 | 36.38 | 0.277 / 1.433 | 95.16 / 96.93 |
| `5v5_legacy` | 116 | 15.34 | 1.891 | 14.386 | 27.682 | 37.171 | 63 | 1.867 / 19.980 | 110.0 | 8.579 / 10.578 | 37.78 | 0.282 / 0.437 | 96.32 / 96.93 |
| `5v5_elite` | 116 | 18.97 | 2.623 | 14.858 | 25.391 | 100.762 | 63 | 1.717 / 75.915 | 109.4 | 9.588 / 13.393 | 40.94 | 0.259 / 0.531 | 96.14 / 97.59 |

> Note: First-scenario `init_ms` (`296.62 ms`) includes cold `BattleMap(19)` loading (`setting('battle_map_19')` + C++ `RectangleIndex` creation); subsequent runs hit `_definition` LRU cache (`6.99–20.90 ms`).

---

## 3. Additional Micro-Benchmarks

### 3.1 Preload, Native C++ vs Python & SQLite Overhead

| Benchmark | Measured Result | Interpretation |
|---|---:|---|
| Startup `combat_data.preload()` + `skin_effects.preload()` | **766.61 ms** (RSS `28.84 MB → 54.11 MB`) | One-time startup cost (~25.3 MB resident templates) |
| `BattleMap.wall_contact()` × 2,000 uncached queries (**C++ vs Python**) | **28.58 ms** (C++) vs **81.70 ms** (Python) | **2.86× speedup** via `bb_geometry.dll` |
| `dump_arena()` on `5v5_elite` (**C++ vs Python**) | **9.588 ms / 13.393 ms** (C++) vs **13.156 ms / 17.032 ms** (Python) | C++ `_bb_checkpoint.pyd` saves ~27% graph-build time, but `json.dumps()` remains a ~9.6 ms cost |
| `BattleService._persist_many()` simulated 5v5 room (`dump_arena` + `BEGIN IMMEDIATE` + UPSERT + `commit`) | **p50 = 10.934 ms, p95 = 18.683 ms** | Consumes **55%–93% of a 20 ms tick budget** per 5v5 room |
| `storage.connection()` open + 4 PRAGMAs + `SELECT 1` + close (100 runs) | **p50 = 8.952 ms, p95 = 12.718 ms** | **~35× slower** than writing on a reused connection (`0.259 ms` p50) |
| Isolated HTTP/1.1 Keep-Alive `/health` loopback RTT (50 runs) | **p50 = 5.895 ms, p95 = 7.983 ms** | Includes SQLite open/query/close inside `/health` handler |

### 3.2 Top-5 JSON Asset Catalogs & Compression/Parse Cost

| Catalog | Raw Size | Gzip-L3 Size | Ratio | Server Gzip-L3 CPU | SHA-256 CPU | Python `json.loads` |
|---|---:|---:|---:|---:|---:|---:|
| `m81314_assets_catalog.json` | 60.44 MB | 4.18 MB | 6.9% | 485.8 ms | 42.9 ms | 1,426.8 ms |
| `m6_asset_catalog.json` | 43.53 MB | 4.18 MB | 9.6% | 370.1 ms | 31.6 ms | 828.1 ms |
| `m7_robo_ui_catalog.json` | 17.29 MB | 0.88 MB | 5.1% | 83.7 ms | 15.3 ms | 261.8 ms |
| `m8_garage_catalog.json` | 8.08 MB | 1.16 MB | 14.4% | 96.6 ms | 5.9 ms | 143.5 ms |
| `m81331_locale_catalog.json` | 5.97 MB | 1.04 MB | 17.4% | 96.8 ms | 4.2 ms | 99.3 ms |

- **Loopback HTTP download timing (`m6_asset_catalog.json`)**:
  - `Accept-Encoding: gzip` (on-the-fly compress level 3): **519.1 ms** for **4.18 MB** over wire.
  - `Accept-Encoding: identity` (raw on loopback): **93.5 ms** for **43.53 MB** over wire.
  - **Key takeaway**: On-the-fly gzip slashes LAN/Wi-Fi payload size by **90.4%**, but spends **~370–486 ms** of server Python CPU per giant file. Serving **pre-compressed** `.json.gz` files (or chunking catalogs) eliminates both the network bandwidth AND the server CPU compression penalty!

---

## 4. Deep-Dive Analysis of the 6 Focus Areas

### 4.1 Synchronous Arena Checkpointing Inside Battle Loops
- **Solo (`server/sixcube_server.py:665-674`)**: Previously called `checkpoint()` on every empty 20 ms tick (`50×/sec`), costing ~2–10 ms even when zero packets occurred. Now throttled on empty ticks (`packets` non-empty and `>= 0.5s` or `finished`), cutting idle/low-activity checkpoint overhead dramatically, though every player input `C501/C503/C510/C514` (`line 1743`) still triggers a synchronous `dump_arena` + SQLite commit (`~10 ms` in 5v5).
- **Multiplayer (`server/multiplayer_battle.py:649`)**: Every tick where `arena.tick()` or `handle_for()` runs unconditionally sets `match.dirty = True`, triggering `_persist_many()` every single 20 ms tick.

### 4.2 SQLite Commits Before Multiplayer State Fanout
- In `multiplayer_battle.py:229-233, 669-730`, `BattleService._run()` executes `_persist_many(dirty)` synchronously **before** `_publish_committed(match)`.
- Using our measured `5v5_elite` figures:
  - `tick` p95 = **14.858 ms** + `mp_persist_5v5` p95 = **18.683 ms** → **33.541 ms** for **1 room** (already exceeding the **20.0 ms** 50 Hz frame budget by **68%**!).
  - Even at p50 (`2.623 + 10.934 = 13.557 ms`), **2 concurrent 5v5 rooms** on the single worker thread consume **~27.1 ms**, causing 50 Hz tick drift and input jitter.
  - Furthermore, `nav_path_max_ms = 75.915 ms` on `5v5_elite` pushed `tick_max_ms` to **100.762 ms** (5 missed frames in one spike).

### 4.3 Immediate Per-Sprite WebGL Draw Calls
- In `www/html5/sprite_surface.js:245-295`, `SpriteSurface.drawTransformed()` submits **1 draw call per sprite**:
  - Computes 4 transformed corners and copies 6 vertices into `Float32Array(24)`.
  - Calls `gl.bindTexture(...)`, `gl.blendFunc(...)`, `gl.uniform1f(alphaUniform, alpha)`, `gl.bufferSubData(gl.ARRAY_BUFFER, 0, vertices)`, and `gl.drawArrays(gl.TRIANGLES, 0, 6)`.
  - With 10 tanks, shadows, halos, health/status VFX, projectiles, and map sprites, every frame triggers dozens to hundreds of individual WebGL state changes and PCIe/driver buffer uploads instead of batching quads per texture atlas.

### 4.4 Per-Frame Allocations, Filtering, and Sorting
- In `www/html5/battle_view.js:372-460`, `BattleView.frame()` allocates on every `requestAnimationFrame` (60–144×/sec):
  - `new Set([...Object.values(state.actors), ...Object.values(state.objects)].flatMap(...))` for `liveBuffKeys`.
  - `.filter()`, `[...actors, ...npcs.filter(...)]`, and `.sort()` calling `visualPosition(a, now)` repeatedly inside the comparator.
  - Template string keys (`${id}:${epoch}`) and `.split(':').map(Number)` cleanup loops (`lines 429-441`).
  - Spread object copies (`{...position, ...}`) stored into `this.positions` on every actor every frame (`lines 805-811`).

### 4.5 Large Asset Catalogs and Repeated Parsing
- Across `M8UIAssets.load()` (`m8_assets.js:72-185`) and `M6Assets.loadCatalog()` (`m6_assets.js:176-247`):
  - **153.36 MB** of top-level JSON exists in `www/html5/`; the largest catalogs (`60.44 MB`, `43.53 MB`, `17.29 MB`, `8.08 MB`, `5.97 MB`) are fetched with `{cache: 'no-store'}`.
  - `m81314_assets_catalog.json` (60.44 MB) and `m81331_locale_catalog.json` (5.97 MB) are loaded and parsed **twice** (once for UI, once for Battle).
  - Skin/FX extension catalogs (`m81333` → `m81334` → `m81335` → `m81336` → `m81338`) execute in a **sequential `await` waterfall**, blocking scene/UI readiness on main-thread `JSON.parse()` + `crypto.subtle.digest('SHA-256')`.

### 4.6 Deep Connection Inheritance and State Propagation
- Every incoming packet passes down up to **9 `receive()` overrides** (`net.js` → ... → `m81337_connection.js`), mutating shared `this.state`.
- Calling `snapshot()` (`m3.js:32`, `m4.js:27`) invokes `structuredClone()` over `state.play` (and `combat` in `M4Connection.snapshot()`). Even though `M4Connection.update()` avoids cloning `combat` on every frame (`m4.js:34`), `M81337Connection.withOutside()` (`m81337_connection.js:12`) still triggers cached clones on UI updates, and `app.js` batches scene DOM updates on an `80ms` timer.

---

## 5. Unmeasured Client-Side Metrics & How to Capture Them

| Metric | Status | Target / How to Measure |
|---|---|---|
| Client FPS & Frame Interval (`p50`, `p95`, `p99`) | **Not Measured (Headless Environment)** | Built into `window.bbM8.snapshot().view.frameIntervalMs` (`battle_view.js:1247`) |
| `BattleView.frame()` CPU (`drawMs p50/p95/p99`) | **Not Measured (Headless Environment)** | `window.bbM8.snapshot().view.drawMs` + Chrome DevTools Performance tab |
| WebGL Draw Calls / Frame & Vertex Updates | **Not Measured (Headless Environment)** | `window.bbM8.snapshot().view.renderer.drawCalls` and `.vertexUpdates` (`sprite_surface.js:93`) |
| GPU Texture Memory (`textureBytes`) & Upload Time | **Not Measured (Headless Environment)** | `window.bbM8.snapshot().view.textureBytes` and `.renderer.uploads` |
| Decoded Image Cache RAM (`decodedImageBytes`) | **Not Measured (Headless Environment)** | `window.bbM8.snapshot().view.assets.decodedImageBytes` (cap: `768 MiB`) |
| Browser Main-Thread CPU & GC Pause Duration | **Not Measured (Headless Environment)** | Record 30s trace in Chrome DevTools Performance during a 5v5 Robo fight |
| End-to-End Input-to-Photon Latency | **Not Measured (Headless Environment)** | Correlate `C501` WebSocket send timestamp in DevTools Network with `S1560` receive + next RAF |

**Reproducible Client Capture Procedure**:
1. Launch `Choi_Ngay.bat` and start a 5v5 Robo (`elite_v1`) match in Chrome.
2. Open DevTools (`F12`) → Performance tab → record 30 seconds of active 5v5 combat.
3. In DevTools Console, execute `JSON.stringify(window.bbM8.snapshot().view, null, 2)` and record `frameIntervalMs`, `drawMs`, `drawCalls`, `textureBytes`, and `assets.decodedImageBytes`.
