# BangBang Reconstruction & Optimization — Milestones Tracker

Nhánh làm việc: `m1/structural-refactoring` (nhánh gốc trước tái cấu trúc: `main` tại `b455d55`).

---

## Trạng thái tổng thể

| Milestone | Tên | Trạng thái | Checkpoint Git |
|---|---|---|---|
| **M0** | Architecture Discovery | Hoàn thành | `b455d55` (`docs/architecture/`) |
| **M1** | Accelerated Structural Refactoring | Hoàn thành (100% kiểm thử đạt) | `8aee4db` (+ tài liệu tracker này) |
| **M2** | Web Deployment (Linux / Incus / Tailscale) | Bị chặn (Server Linux đang offline) | Chưa triển khai từ xa |
| **M3** | Backend Performance (Mục tiêu 50 Hz 5v5) | Hoàn thành (Benchmark + E2E đạt) | `d47082a` |
| **M4** | Frontend Performance (60 FPS / 30 FPS) | Hoàn thành (Mock GL + Regression batch đạt; chưa đo GPU browser) | `c0758e5` |
| **M5** | Asset Optimization | Hoàn thành (Precompress `.json.gz` + ETag 304 + Dedupe) | `118efea` |
| **M6** | Architecture & Project-Wide Structure Modernization | Hoàn thành (Đã xác minh local) | `34170fe` (`pre-m6-rollback` tại `f6ebc0e`) |
| **M7** | System Optimization (C++ ABI 1, 50 Hz Ready) | Hoàn thành (`5v5_elite` p50 `0.46ms` / p95 `5.20ms` / p99 `10.78ms`) | `34170fe` |
| **M8** | AI-Ready Headless Simulation & RL Engine + WAL Fix | Hoàn thành (`1,973.23 tps`, 11/11 + 4/4 tests PASS) | Nhánh `m1/structural-refactoring` |
| **M9** | Functional Polish & UI Restoration (M9.1–M9.5) | Hoàn thành local (chưa deploy từ xa) | Nhánh `m1/structural-refactoring` |

---

## M1 — Structural Refactoring (Hoàn thành)

### Thay đổi chính
- **Backend Python (`server/bangbang/`)**: Tổ chức lại 236 module `.py` và 5 file JSON cấu hình vào 6 gói theo chức năng:
  - `bangbang/application/`: `paths.py` (tập trung toàn bộ đường dẫn `ROOT`, `DATA_DIR`, `WWW_DIR`, `NATIVE_DIR`), `portable_launcher.py`, `admin_buff_launcher.py`, `logging_config.py`.
  - `bangbang/native/`: `accel.py` tải `server/native/bb_geometry.dll` / `libbb_geometry.so` và `_bb_checkpoint` (ABI 1 giữ nguyên).
  - `bangbang/persistence/`: `storage.py`, `storage_import.py`, `template_repo.py`, `battle_persistence.py`.
  - `bangbang/engine/`: `battle_runtime.py`, `geometry.py`, `collision.py`, `combat_math.py`, `viewers.py`.
  - `bangbang/gameplay/`: `tanks/` (93 module tank bỏ hậu tố `_actions`), `tanks/borrowing/`, `modes/{pvp,pve,world_boss}/`, `maps/`, `modifiers/`, `data/`.
  - `bangbang/ai/`: `legacy_policy.py`, `legacy/tanks/bot_ai01..20`, `elite/` (ProV3), `policy.py`, `loadouts.py`, `obstacles.py`, `cosmetics.py`, `data/`.
  - `bangbang/services/` (31 module dịch vụ & phòng chơi) và `bangbang/network/` (10 module HTTP/WS/Sixcube/CAPI/Admin).
  - Giữ đúng 5 shim tương thích mỏng tại `server/{portable_launcher,app,sixcube_server,admin_buff_launcher,cpp_backend}.py` để `Choi_Ngay.bat` và script cũ chạy bình thường.
- **Frontend (`www/html5/src/`)**: Tổ chức lại 175 file JS và 34 file CSS theo chức năng (`application/`, `core/`, `network/{codecs,handlers}/`, `gameplay/`, `rendering/`, `audio/`, `resources/loaders/`, `features/*`, `diagnostics/`, `styles/`), cập nhật `www/html5/index.html` (`<link>`, `<script type="importmap">`, module entrypoint) và toàn bộ `import.meta.url` (CSS động, Ruffle WASM, catalogs). Giữ nguyên thư mục binary `assets*/`, `vendor_m82/`, `www/rez/`.

### Kiểm thử hồi quy M1
- `portable_launcher.py --check`: **PASS** (exit code `0`, C++ ABI 1, SQLite integrity `ok`).
- **Golden Combat & Checkpoint Parity** (1v1 legacy, 5v5 legacy, 5v5 elite, 80 tick + `dump_arena` + `restore_arena` + 20 tick): **100% SHA-256 trùng khớp byte-by-byte** trước/sau tái cấu trúc.
- **Live E2E HTTP + WebSocket**: kiểm tra 238 asset URL trả HTTP `200`, đăng nhập + khôi phục phiên + đăng xuất, tạo phòng solo + chọn tank + vào trận + di chuyển/chiêu + ngắt kết nối & khôi phục checkpoint + thoát trận, và `RoomHub` + `BattleService` 2 người chơi đều **PASS**.
- **Đồ thị phụ thuộc & Cú pháp**: Python `0` top-level cycles (`max_lazy_scc` giảm `160 → 151`); JS `1` cycle (không tăng), `node --check` `0` lỗi trên cả 175 file.

---

## M2 — Web Deployment (Bị chặn hạ tầng từ xa)

- **Kiểm tra thực tế (`tailscale status` & SSH)**:
  - Các máy chủ Linux trong mạng Tailscale (`admin-linux-old / 100.86.86.83`, `august / 100.91.2.29`) hiện **offline**.
  - Kết nối `ssh 100.86.86.83`, `172.24.4.226`, `100.91.2.29` timeout; `pc01` qua `stack-jump` (`127.0.0.1:2222`) bị từ chối kết nối (tunnel chưa bật).
- **Kiểm tra sẵn sàng Linux tại local**:
  - Đã đối chiếu SHA-256 của `server/native/libbb_geometry.so` và `server/native/_bb_checkpoint.abi3.so` (ABI 1) khớp 100% với `server/native/build_manifest.json`.
- **Hướng xử lý tiếp theo**: Bỏ qua triển khai từ xa tạm thời theo quy tắc blocker và chuyển ngay sang tối ưu hiệu năng **M3 → M4 → M5** trên local. Khi máy chủ Linux online trở lại, chỉ cần đồng bộ bản mới lên staging Incus/Nginx để smoke test và bật route `/bangbang/`.

---

## M3 — Backend Performance (Hoàn thành)

### Thay đổi chính (RAM-first & Async Checkpoints)
1. **Tái sử dụng kết nối SQLite WAL theo thread (`bangbang/persistence/storage.py`)**:
   - Thêm `_db_path_cache` trên `database_path()` và pool kết nối WAL theo từng thread (`_tls.conns`), giải phóng đồng bộ qua `close_cached_connections()` khi đổi DB kiểm thử hoặc đóng server.
2. **Async Checkpoints (`bangbang/persistence/async_checkpoint.py`, `multiplayer_battle.py`, `sixcube_server.py`)**:
   - Tạo `AsyncCheckpointWriter` chạy daemon worker `bb-async-checkpoint` với hàng đợi giới hạn (`MAX_QUEUED_KEYS = 256`), gộp các snapshot trùng key (`writes_coalesced`) và bảo vệ thứ tự bằng monotonic `seq`.
   - Đẩy lưu định kỳ `3.0s` ra khỏi critical path: trong `BattleService._tick()` và solo `tick_actions()`, server **gửi gói chiến đấu cho client trước**, sau đó mới đưa checkpoint định kỳ vào hàng đợi nền (`0.049 ms` p50).
   - Giữ barrier `flush()` đồng bộ tại các điểm an toàn dữ liệu: kết thúc trận, tính hạng PvP/PvE/WorldBoss, đầu hàng, ngắt kết nối (reconnect), và tắt server.
3. **Cache đường đi A*, Buff & Hot-Loop (`ai/legacy_policy.py`, `ai/elite/pro_navigation.py`, `engine/battle_runtime.py`, `collision.py`)**:
   - Cache loại buff theo `arena._buff_rev`; unroll phép tính tuple nóng trong `collision.py` và `position_at()`.
   - Lọc `_mobile_actors(arena)` (bỏ qua gạch/vật cản tĩnh khi bot quét đồng đội/mục tiêu), bỏ qua `map_object` trong `water_rects()`, dùng `OrderedDict` `_route_cache` (tối đa 512 route) kèm kiểm tra khoảng trống đoạn thẳng (`segment_clear_of_blockers`) tránh chạy A* toàn phần, giới hạn ngân sách `1` lần replan A* mỗi tick cho cả `repath_at` lẫn `avoid_repath_at`, và hạ cap `_native_route` (`4500 → 300`) / `_grid_path` (`4500 → 1000–1500`).

### So sánh Benchmark Trước/Sau M3

| Chỉ số | M1 After *(50ms stress)* | M3 After *(50ms stress)* | M3 After *(50 Hz / 20ms thực tế)* | Cải thiện / Ghi chú |
|---|---:|---:|---:|---|
| SQLite open + `SELECT 1` + close (p50 / p95) | 6.835 / 12.482 ms | **0.003 / 0.005 ms** | **0.005 / 0.012 ms** | Nhanh hơn **~2,278×** (WAL connection pool) |
| HTTP `/health` loopback RTT (p50 / p95) | 15.196 / 29.855 ms | **1.069 / 1.892 ms** | **0.743 / 0.969 ms** | Nhanh hơn **~14–20×** |
| Checkpoint trên critical path 5v5 (`enqueue` p50) | 14.406 ms *(đồng bộ)* | **0.048 ms** *(hàng đợi nền)* | **0.049 ms** *(hàng đợi nền)* | Tách I/O SQLite khỏi vòng tick; fanout gửi trước |
| `1v1_legacy` tick p50 / p99 | 5.387 / 17.312 ms | **0.660 / 2.957 ms** | **0.224 / 2.151 ms** | Giảm ~8× độ trễ tick đơn |
| `3v3_elite` tick p50 / p99 | 11.092 / 43.355 ms | 11.241 / 68.378 ms | **1.837 / 19.097 ms** | 50 Hz đạt p99 < 20 ms (`19.097 ms`) |
| `5v5_elite` tick p50 / p95 / p99 | 19.079 / 42.613 / 51.928 ms *(3135 pkts)* | 21.172 / 53.084 / 76.235 ms *(3371 pkts)* | **3.404 / 17.870 / 28.879 ms** *(402 pkts)* | 50 Hz đạt **p50 3.40 ms, p95 17.87 ms < 20 ms**; `nav_path_max` giảm `86.95 → 38.45 ms` |
| HTTP `/html5/m6_asset_catalog.json` (gzip động) | 745.5 ms (4.18 MB) | 964.8 ms (4.18 MB) | 1051.2 ms (4.18 MB) | Sẽ tối ưu triệt để ở **M5** bằng precompressed `.json.gz` |

> Kiểm thử sau tối ưu M3 (`scratch/m1_regression.py --mode verify --skip-golden-hash`): **PASS 100%** (CLI `--check`, C++ ABI 1, 238 asset URL HTTP 200, auth + reconnect khôi phục checkpoint + 2-player multiplayer `RoomHub`/`BattleService`, SQLite `integrity_check = ok`).

---

## M4 — Frontend Performance (Hoàn thành)

### Thay đổi chính (WebGL Sprite Batching & Chất lượng 60/30 FPS)
1. **Dynamic WebGL Quad Batching (`www/html5/src/rendering/sprite_surface.js`, `sprite_filters.js`)**:
   - Gom tới `512` sprite cùng texture/blend/filter vào một `Float32Array` dùng chung (`MAX_BATCH_QUADS = 512`, `stride = 20` gồm `a_position, a_uv, a_alpha`) và flush một lần `gl.drawArrays(gl.TRIANGLES, ...)` qua `flush()`, giúp giảm mạnh số lần `bufferSubData` và draw call mỗi frame.
   - Giữ nguyên pipeline FBO (`vertexBuffer` `stride = 16` + `batchDirect`) cho `NativeColorFilterRenderer` (đóng băng, trúng độc, hóa đá, buff màu) và fallback Canvas2D 100% tương thích; `releaseTexture()`/`dispose()` flush an toàn trước khi hủy texture.
2. **Giảm cấp phát & Culling trong `BattleView` (`www/html5/src/rendering/battle_view.js`)**:
   - Tái sử dụng `_liveBuffKeys`, `_liveLinkKeys`, `_liveActorIds` thay vì tạo `Set` + mảng trung gian mới mỗi frame; bổ sung bộ đếm `culledSprites` khi cắt sprite ngoài màn hình và gọi `this.surface.flush()` cuối frame.
3. **Chế độ chất lượng đồ họa `auto` / `high` (60 FPS) / `low` (30 FPS) (`sprite_surface.js`, `battle_view.js`, `features/settings/settings.js`)**:
   - Hỗ trợ `graphicsQualityPreference` lưu tại `localStorage` (`bb-graphics-quality`) và tùy chọn **Chất lượng hiển thị** trong tab Đồ họa của `Cài đặt`.
   - Chế độ `low` giới hạn vẽ ở ~30 FPS (`>= 32 ms`, vẫn giữ `input.tick(now)` ở 60 Hz để không trễ điều khiển), giới hạn DPR `1.0`, và ẩn vệt tốc độ trang trí (`drawTrail`) trong khi vẫn giữ nguyên mọi cảnh báo chiêu, đạn, vòng buff và hitbox. Chế độ `auto` tự chuyển giữa `high` và `low` theo p95 `drawTimes` (`> 22 ms` / `< 12 ms`).

> **Kiểm thử M4**: `node --check` `0` lỗi trên toàn bộ 175 file JS, bài test mock WebGL xác nhận gom nhiều sprite cùng texture thành 1 `drawArrays` và ngắt batch đúng khi đổi blend/texture (`batchedSprites: 5, flushes: 3, drawCalls: 3`), `scratch/m1_regression.py --mode batch --skip-golden-hash` đạt (`0` top-level cycles, `js_cycles = 1`, `portable_check = 0`). **Giới hạn môi trường**: FPS/VRAM/DrawCall thực tế trên GPU trình duyệt chưa được đo trực tiếp trong môi trường CLI headless này.

---

## M5 — Asset Optimization (Hoàn thành)

### Thay đổi chính (Precompression & Catalog Cache Deduplication)
1. **Nén sẵn sidecar `.json.gz` cho 11 catalog JSON lớn ≥ 1 MB (`www/html5/*.json.gz`)**:
   - Đã tạo sidecar `.json.gz` (`gzip compresslevel=6`) cho toàn bộ 11 file JSON ≥ 1 MB (`146.24 MB` bản gốc → `10.49 MB` gzip, giảm **92.8%** dung lượng truyền), thêm `/www/html5/*.json.gz` vào `.git/info/exclude` để không phình Git repo.
   - Ví dụ: `m6_asset_catalog.json` `43.53 MB → 3.23 MB`, `m81314_assets_catalog.json` `60.44 MB → 3.42 MB`, `m7_robo_ui_catalog.json` `17.29 MB → 0.71 MB`, `m8_garage_catalog.json` `8.08 MB → 1.01 MB`.
2. **Phục vụ trực tiếp `.gz` sidecar + ETag `304` (`server/bangbang/network/http_server.py`)**:
   - `_serve_static_optimized()` kiểm tra `<file>.gz` còn mới (`st_mtime_ns >= source`) khi client gửi `Accept-Encoding: gzip`, đọc và trả trực tiếp mà không tốn CPU nén động `gzip.compress()` trên mỗi request; giữ nguyên `If-None-Match` `304 Not Modified` và kiểm tra khớp byte giải nén 100%.
3. **Loại bỏ tải/hash/parse trùng lặp ở Frontend (`www/html5/src/resources/catalog_cache.js`)**:
   - Tạo `catalog_cache.js` dùng chung (`fetchCatalogJson`, `fetchCatalogWithSha256`) gom các request đồng thời hoặc lặp lại theo URL qua `cache: 'no-cache'` (tận dụng xác thực `ETag` `304` thay vì `no-store`) và tái dùng `crypto.subtle` SHA-256 + `JSON.parse`; nối vào `ui_asset_registry.js`, `battle_catalog_loader.js`, `loaders/pve_companion_assets.js`, `loaders/locale.js` và khai báo trong `importmap` ở `www/html5/index.html`.
   - Giải phóng texture/bộ nhớ khi rời trận đã được bảo toàn trong `BattleView.update()` (`releaseScene()` + `surface.dispose()`).

### Kết quả đo & Kiểm thử M5
- **HTTP `/html5/m6_asset_catalog.json` (Accept-Encoding: gzip)**: giảm từ `745.5 ms` (`M1`) / `964.8–1051.2 ms` (`M3`, `4.18 MB` nén động) xuống **`161.6 ms`** (`3.23 MB` sidecar nén sẵn, nhanh hơn **4.6×–6.5×** và bỏ hoàn toàn CPU nén động phía Python).
- **Kiểm tra HTTP `If-None-Match`**: trả `304 Not Modified`; giải nén byte-by-byte payload `.json.gz` khớp `100%` với `43.53 MB` file gốc.
- **Test unit `catalog_cache.js`**: gộp 2 `fetchCatalogJson` đồng thời thành `1` lần fetch và xác nhận hash SHA-256 + cache hit.
- **Kiểm thử hồi quy toàn diện (`scratch/m1_regression.py --mode verify --skip-golden-hash`)**: **PASS 100%** (`176` file JS `node --check` 0 lỗi, `js_cycles = 1`, `portable_check = 0`, `cpp_abi = 1`, `239` asset URL HTTP `200`, E2E auth + solo battle + reconnect khôi phục checkpoint + 2-player multiplayer, SQLite `integrity_check = ok`).

---

## M6 — Architecture & Project-Wide Structure Modernization (Hoàn thành — Chờ chơi thử trước M7–M8)

### Thay đổi chính
1. **Chuẩn hóa cấu trúc thư mục cấp root (Zero-Copy Migration)**:
   - Bỏ thư mục lồng `BangBang_Offline-main/` và bỏ `Choi_Ngay.bat`; đưa toàn bộ mã nguồn, dữ liệu, tài nguyên và launcher ra thẳng root dự án (`client/`, `server/`, `assets/`, `data/`, `runtime/`, `tests/`, `benchmarks/`, `deployment/`, `tools/`, `docs/`).
   - Tách riêng source code (`client/src/`, `client/index.html`) khỏi tài nguyên tĩnh (`assets/html5/`, `assets/rez/`) và build output (`client/dist/`) mà không sao chép thừa tài nguyên nhị phân. Giữ tag rollback `pre-m6-rollback` tại `f6ebc0e`.
2. **TypeScript + Vite Frontend (`client/`)**:
   - Thiết lập `client/package.json`, `client/tsconfig.json` (`strict: true`, `allowJs: true`), `client/vite.config.ts` (`base: './'`, output `client/dist/bundles/*`).
   - Chuyển các module lõi sang TypeScript (`src/types/runtime.ts`, `src/core/runtime_paths.ts`, `src/rendering/graphics_quality.ts`, `src/resources/catalog_cache.ts`, `src/application/main.ts`), bỏ `<script type="importmap">` cũ, và giữ nguyên 100% URL runtime (`/html5/`, `/api/`, `/rez/`, `/admin/buff/`, `/bangbang/`).
3. **Launcher `run.bat` + `stop.bat` & Vào sảnh trực tiếp khi chơi local**:
   - `server/bangbang/network/http_server.py` map `/html5/*` ưu tiên `client/dist/` rồi fallback `assets/html5/` (bảo toàn `.json.gz` + ETag `304`), `/rez/*` -> `assets/rez/`, `/admin/*` -> `client/admin/`, gắn `Cache-Control: immutable` cho `/html5/bundles/*`.
   - Bổ sung `Store.auto_login()` và `--auto-login-user` (mặc định `html5_m5_xayda` khi bật bằng `run.bat`, giữ nguyên `POST /api/session` chuẩn cho kiểm thử và môi trường cần đăng nhập qua `--require-login`).
   - Bổ sung `stop.bat` + `POST /__local_stop` (loopback + token `BB_LAUNCH_ID`, flush SQLite/checkpoints trước khi thoát).
4. **Hợp nhất kiểm thử, benchmark, tool & cấu hình triển khai**:
   - `tests/regression_suite.py`, `tests/test_frontend_build.mjs`, `benchmarks/run_benchmarks.py` + `benchmarks/results/`, `tools/{build_client.py,precompress_catalogs.py}`, `deployment/{nginx,systemd,incus}/`.

---

## M7 — System Optimization (Hoàn thành)

- **Checkpoint & Combat Hot-Loop**: Giữ nguyên C++ ABI 1 (`_bb_checkpoint`, `bb_geometry`), đạt `100%` golden parity (`1v1_legacy`, `5v5_legacy`, `5v5_elite`).
- **Hiệu năng đo được (`34170fe`)**: `5v5_elite` đạt **p50 `0.46 ms` / p95 `5.20 ms` / p99 `10.78 ms`**, thoải mái trong ngân sách tick 20 ms (`50 Hz`).

---

## M8 — AI-Ready Headless Simulation & Multi-Agent RL Engine (Hoàn thành)

### Thay đổi chính
1. **Headless Simulation Core (`server/bangbang/engine/headless.py`) & RL Adapter (`server/bangbang/ai/rl_adapter/`)**:
   - Đóng gói mô phỏng không mạng (`headless.py`) và bộ chuyển đổi RL đa tác tử (`spaces.py`, `env.py`, `eval_harness.py`) giữ nguyên `Decimal` combat parity & C++ ABI 1.
   - Tối ưu `sync_speed` trong `battle_runtime.py` & `quanvu_hint.py` đồng thời sửa lỗi parity cho hơn 55 lớp con tank ghi đè `_speed` (`test_11_sync_speed_subclass_override_parity`).
2. **Sửa lỗi Read-Only SQLite WAL (`server/bangbang/application/portable_launcher.py`)**:
   - Cập nhật `check_database_readonly`: thử `?mode=ro` và fallback sang `?mode=ro&immutable=1` khi có file WAL sidecar.

### Kết quả & Kiểm thử M8
- **Benchmark (`benchmarks/results/m8_headless_benchmark.json`)**: `raw_5v5_headless_rl` đạt **1,973.23 ticks/sec** (`p50=0.4309 ms`, `p95=1.2432 ms`, `p99=2.3875 ms`, `snapshot_kb=73.83 KB`, `gate_1000_tps_passed=true`).
- **Kiểm thử**: `tests/test_m8_headless_rl.py` (`11/11` PASS) và `tests/test_portable_launcher.py` (`4/4` PASS).

---

## M9 — Game Feature Restoration & UI Polish (Hoàn thành local)

### Thay đổi chính (M9.1–M9.5)
1. **M9.1 — Chọn bản đồ đầy đủ (`map_picker.js`, `game_modes.js`, `bot_setup_service.py`, `room_service.py`, `multiplayer_gate.py`)**:
   - Kiểm toán toàn bộ 150 dòng `client_MapTemplate_table`: mở 116 bản đồ hợp lệ (22 PvP, 49 PvE Thường, 44 PvE Khó, 1 World Boss `40002`) + alias luyện tập `test_desert`; ẩn map `101` thiếu tài nguyên và 33 map chưa đủ rule.
2. **M9.2 — Cài đặt hoạt động thực (`game_settings.ts`, `controls_bindings.js`, `settings.js`, `input_options.js`, `battle_input.js`, `sixcube_server.py`)**:
   - Kết nối trực tiếp Đồ họa (preset Auto/Low/Medium/High, FPS limit, render scale, lọc texture, sát thương nổi, rung màn hình), Âm thanh (master/music/SFX, mute tức thì), HUD (`full`/`compact`/`minimal`), phím di chuyển WASD/tùy biến, độ nhạy ngắm, và thiết lập Bot/Độ khó phòng riêng.
   - Sửa lỗi C75 `(1016, 1036)` trên `sixcube_server.py` và sửa lỗi `nativeInputOptions` trong `input_options.js` chỉ kiểm tra trùng trên 6 hành động hoạt động thực tế (`[82,69,32,81,1000,1001]`) để gán `Tự động bắn (1001)` hoặc skill sang `F`/`G`/`Z`/`X`/`C`/`B`/`H` hoạt động bình thường trong trận.
3. **M9.3 — Sửa ảnh Cửa hàng / Kho xe / Đường dẫn `/bangbang/`**:
   - Sửa 14 gói tank Shop Tab 2 trong `normal_shop_catalog.json` từ icon `24×24` sang portrait gốc `200×200` (tính lại SHA-256 `revision`), thêm fallback `selectionHeads` & Kho skin Túi 6, thêm `thumbnail_cache.ts` (LRU), và chuẩn hóa helper đường dẫn `/bangbang/`.
4. **M9.4–M9.5 — Kiểm toán UI & Chơi thử cục bộ**:
   - Sửa `shell_router.js` (`this.back.hidden`) và xác minh qua bộ build Vite + toàn bộ test hồi quy `tests/regression_suite.py --mode verify` (**PASS 100%**, `data/bangbang.sqlite3` nguyên vẹn). Triển khai lên server từ xa (M2) tạm hoãn theo yêu cầu.

---

## Bảng Benchmark So Sánh (M0 vs M1 After)

> Lưu ý: M1 chỉ thay đổi cấu trúc thư mục, chưa thay đổi thuật toán/I/O. Số liệu M0 đo khung 20ms ban đầu (48–357 packet/300 tick), còn bộ đo `scratch/run_benchmarks.py` từ M1-after dùng bước clock 50ms trên giao tranh nặng hơn (`3135` packet/300 tick ở `5v5_elite`, `207` lần tìm đường A*) để làm baseline đồng nhất trước khi tối ưu M3. Các chỉ số FPS/DrawCall/VRAM trình duyệt trên GPU chưa đo trong môi trường headless CLI.

| Chỉ số | M0 Baseline | M1 After (Baseline trước M3) | Ghi chú |
|---|---:|---:|---|
| Startup preload (`combat_data` + `skin_effects`) | 766.61 ms | **623.59 ms** | RSS sau preload ~55.2 MB |
| Geometry 2,000 queries (C++ vs Python) | 28.58 ms / 81.70 ms | **10.86 ms / 36.72 ms** | C++ nhanh hơn **3.38×** |
| SQLite open + `SELECT 1` + close (p50 / p95) | 8.952 / 12.718 ms | **6.835 / 12.482 ms** | Sẽ loại bỏ bằng connection reuse ở M3 |
| SQLite write trên connection tái sử dụng (p50) | 0.259 ms | **0.107 ms** | Nhanh hơn ~64× so với mở/đóng mới |
| `5v5_elite` tick (p50 / p95 / p99 / max) *(50ms step, 3135 pkts)* | 2.623 / 14.858 / 25.391 ms *(357 pkts)* | **19.079 / 42.613 / 51.928 / 74.709 ms** | Vượt ngân sách 20ms khi giao tranh 5v5 nặng |
| `5v5_elite` `dump_arena` C++ (p50 / p95) | 9.588 / 13.393 ms | **14.686 / 16.826 ms** | Chạy đồng bộ trước fanout trong critical path |
| `BattleService` 5v5 persist (dump + commit) p50 / p95 | 10.934 / 18.683 ms | **14.406 / 17.425 ms** | Chiếm 72–87% ngân sách 1 tick 20ms |
| HTTP `/html5/m6_asset_catalog.json` (gzip động) | 519.1 ms (4.18 MB) | **745.5 ms** (4.18 MB) | Sẽ tối ưu precompression `.gz` ở M5 |

---

## Quyết định kiến trúc quan trọng (Tóm tắt dễ hiểu)
1. **Dùng 5 shim mỏng ở `server/*.py` + Import Map ở `index.html`**: Giữ nguyên lệnh khởi chạy (`Choi_Ngay.bat`) và URL cũ trong khi dọn toàn bộ code nội bộ sang gói domain rõ ràng, dễ tìm và dễ mở rộng.
2. **Tập trung đường dẫn vào `bangbang.application.paths`**: Tránh lỗi gãy đường dẫn tương đối (`parents[1]`, `with_name()`) khi chuyển file vào thư mục con sâu hơn.
3. **Thay thế hậu tố lịch sử (`_actions`, `m3..m81345`) bằng tên chức năng**: Giúp người mới đọc biết ngay mỗi module thuộc mảng nào (tăng, bản đồ, cửa hàng, phòng chờ, PvE) mà không phải nhớ lịch sử từng bản vá cũ.
