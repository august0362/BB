# BangBang Reconstruction & Optimization — Milestones Tracker

Nhánh làm việc: `m1/structural-refactoring` (nhánh gốc trước tái cấu trúc: `main` tại `b455d55`).

---

## Trạng thái tổng thể

| Milestone | Tên | Trạng thái | Checkpoint Git |
|---|---|---|---|
| **M0** | Architecture Discovery | Hoàn thành | `b455d55` (`docs/architecture/`) |
| **M1** | Accelerated Structural Refactoring | Hoàn thành (100% kiểm thử đạt) | `8aee4db` (+ tài liệu tracker này) |
| **M2** | Web Deployment (Linux / Incus / Tailscale) | Bị chặn (Server Linux đang offline) | Chưa triển khai từ xa |
| **M3** | Backend Performance (Mục tiêu 50 Hz 5v5) | Đang thực hiện | — |
| **M4** | Frontend Performance (60 FPS / 30 FPS) | Chờ thực hiện | — |
| **M5** | Asset Optimization | Chờ thực hiện | — |
| **M6–M8** | Modernization, System Opt, AI-Ready Engine | Chờ duyệt sau M5 | — |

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

## Bảng Benchmark So Sánh (M1 After / Trước M3 vs M0)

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
