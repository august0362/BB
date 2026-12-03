# BangBang HTML5 — Bản Offline (Local / Thử nghiệm)

Thư mục hiện tại là **bản Offline / thử nghiệm trên máy cá nhân**, tách biệt hoàn toàn với bản **Online (`Bang Bang VIE`)**:
- Tại đây dùng **`run.bat`** (vào sảnh trực tiếp), **`stop.bat`** (dừng server Offline), và **`run_tank_studio.bat`** (công cụ dev Tank Studio).
- Để xuất sang thư mục độc lập **`..\Bang Bang VIE`** (`run_online.bat`, `run_admin.bat`, `stop.bat` với DB sạch, Access Key 1:1 và Web Admin tách riêng), xem mục 7 bên dưới.

## 1. Yêu cầu & Cài đặt nhanh
- **Windows 10/11 64-bit**, trình duyệt hiện đại (Edge/Chrome), trống khoảng **5 GB**. Không cần cài Python hay Flash Player.
- Giải nén **toàn bộ gói** ra thư mục có quyền ghi (không chạy trực tiếp trong ZIP), giữ nguyên cấu trúc `run.bat`, `stop.bat`, `client/`, `server/`, `assets/`, `data/`, `runtime/`.
- Khi chỉnh sửa mã nguồn frontend trong `client/src/`, chạy `npm --prefix client run build` (hoặc `python tools/build_client.py`) để cập nhật `client/dist/`.

## 2. Mở game và vào sảnh trực tiếp
1. Nhấp đúp **`run.bat`** và chờ cửa sổ server báo **SẴN SÀNG**.
2. Trình duyệt mở mặc định tại `http://127.0.0.1:19083/html5/` (tự chọn cổng trống khác nếu bị chiếm) và **vào thẳng sảnh** bằng tài khoản mẫu `html5_m5_xayda` / `nxAZXXe5MzepFg`.
3. Muốn hiện màn hình đăng nhập hoặc đổi tài khoản: chạy `run.bat --require-login` hoặc bấm Đăng xuất trong sảnh.

## 3. Điều khiển & Hòm đồ cơ bản
| Thao tác | Điều khiển |
|---|---|
| Di chuyển | `W, A, S, D` hoặc phím mũi tên |
| Ngắm / Bắn thường | Chuột / Chuột trái trong vùng trận |
| Kỹ năng | Phím trên ô kỹ năng (thường `E`, `Space`, `R`, `Q`) |

- **Bán vật phẩm/nguyên liệu**: vào **Túi đồ → Vật phẩm hoặc Nguyên liệu**, chọn số lượng hoặc cả chồng → **Xem trước tại máy chủ** → **Xác nhận bán** (mỗi đơn vị 1 Xu vàng; đồ khóa/đang dùng/có thời hạn chưa hỗ trợ bán; phải bán hết cả chồng mới trống ô).

## 4. Quản trị Online & Ghi log chẩn đoán
- **Web Admin Control tách tiến trình** (`run_admin.bat` — cấp Access Key 1:1, Ban/Xóa tài khoản, Thao tác hàng loạt, Gửi quà có icon, Biểu đồ người chơi, Tỉ lệ thắng và Bật/Tắt/Bảo trì Game Server) chỉ kích hoạt trong bản **Online (`..\Bang Bang VIE`)**. Nếu chạy thủ công ở bản Offline, bật `--enable-admin-buff` và mở khóa bằng `data/admin_buff.key`.
- **Log chẩn đoán** tắt mặc định; khi bật từ Web Admin sẽ ghi xoay vòng vào `data/packet_log/diagnostic.log` (~15 MB tối đa). Dừng server trước khi xóa thủ công nếu cần dọn dung lượng.

## 5. Thoát game, dừng server & sao lưu
1. Rời trận về sảnh và đóng tab trình duyệt.
2. Nhấp đúp **`stop.bat`** (hoặc `Ctrl+C` trong cửa sổ server) để flush SQLite WAL an toàn.
3. **`data/bangbang.sqlite3`** là database thật, không xóa. Khi sao lưu, dừng server rồi copy cả thư mục `data/`.

## 6. Lỗi thường gặp & Giới hạn LAN
| Hiện tượng | Cách xử lý |
|---|---|
| Báo thiếu Python / DB | Kiểm tra `runtime/python/python.exe` và `data/bangbang.sqlite3`; giải nén lại đủ gói. |
| Trang không mở được | Dùng đúng địa chỉ/cổng in trong cửa sổ server (`run.bat` đang chạy). |
| Tài nguyên lỗi / thiếu ảnh | Giữ nguyên `assets/` & `client/dist/`, nhấn `Ctrl+F5`. |
| Phím không phản hồi | Kiểm tra không đang gõ chat và cài đặt phím trong game. |

- **Giới hạn LAN**: `run.bat` mặc định bind `127.0.0.1`. Client cần Secure Context (`localhost` hoặc **HTTPS** hợp lệ) cho `crypto.subtle` / `crypto.randomUUID`; đổi sang HTTP IP LAN (`http://192.168.x.x`) không đủ để chạy ổn định nếu chưa bọc HTTPS/reverse proxy.

## 7. Xuất & cập nhật bản Online (`..\Bang Bang VIE`)
Bản Offline và bản Online tách hoàn toàn về thư mục, cổng, cookie trình duyệt, lock và database:

| Thành phần | Bản Offline (thư mục này) | Bản Online (`..\Bang Bang VIE`) |
|---|---|---|
| Mở game | `run.bat` | `run_online.bat` (bắt buộc đăng nhập + Access Key 1:1) |
| Web Admin Control | *(Tắt mặc định)* | `run_admin.bat` (tách tiến trình riêng, điều khiển Game Server) |
| Dừng server | `stop.bat` | `stop.bat` (dừng cả Game Server Online + Web Admin Online) |
| Cổng mặc định | Game `19083` / TCP `49119` | Game `19200` / TCP `49200` / Admin `19210` |
| Cookie phiên | `bb_web_session` | `bb_vie_web_session` / `bb_vie_admin_session` |
| Khởi đầu người chơi | Save thử nghiệm sẵn có | DB sạch, tân binh từ **LV1** (`config/vie_starter.json`) + 1 TK `admin` gốc (`data/vie_admin_credentials.txt`) |

- **Xuất mới `..\Bang Bang VIE`**:
  ```powershell
  .\runtime\python\python.exe -I -B -X utf8 tools\export_bangbang_vie.py --force
  ```
- **Cập nhật code sang `..\Bang Bang VIE` mà giữ nguyên DB người chơi**:
  ```powershell
  .\runtime\python\python.exe -I -B -X utf8 tools\export_bangbang_vie.py --force --keep-db
  ```

## Tài liệu kỹ thuật
- Kiến trúc, `tools/tank_sdk` & hướng dẫn dev tank: [`DEVELOPMENT.md`](DEVELOPMENT.md)
- Danh sách 81/91 tank & lộ trình các cột mốc: [`ROADMAP.md`](ROADMAP.md) | [`docs/ROSTER_RETIREMENT.md`](docs/ROSTER_RETIREMENT.md)
- Tham chiếu cân bằng M10A & bản quyền: [`docs/M10A_COMBAT_REFERENCE.md`](docs/M10A_COMBAT_REFERENCE.md) | [`docs/ip/IP_AUDIT.md`](docs/ip/IP_AUDIT.md)
- Triển khai Linux/Incus staging: [`deployment/incus/DEPLOY.md`](deployment/incus/DEPLOY.md)
