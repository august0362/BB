# Hợp đồng tài khoản và PostgreSQL

| Khối | Phụ thuộc | Điều kiện nghiệm thu |
|---|---|---|
| DB1 | SQLite nhất quán, mã production, PostgreSQL riêng | Di trú toàn bộ schema, đối chiếu dữ liệu từng bảng và thử ghi gameplay, backup, restore, xuất ngược sau khi có lượt ghi mới. |
| AUTH1 | DB1, Access Key và phiên hiện có | Đăng ký, xác minh, đặt lại, đổi mật khẩu, liên kết email, đăng nhập/đăng xuất. Thử token hết hạn hoặc đã dùng và thu hồi phiên. |
| ADMIN1 | DB1, AUTH1, SSH Tailscale | Giám sát, quản lý tài khoản và gửi thưởng có xác nhận, biên nhận và audit. Windows tiếp tục dùng run_admin. |
| VERIFY | DB1, AUTH1, ADMIN1 | Kiểm thử game hai người, kết nối lại, settlement, đóng admin, R2 và local fallback. Ghi riêng VERIFIED, FAILED, BLOCKED. |

## Lưu trữ

Game HTTP/GATE dùng bangbang.persistence.storage. PostgreSQL lưu toàn bộ bảng SQLite, gồm users, sessions, native_login_grants, access_keys_v1, characters, worlds, garage, settings, danh mục, kho, tiền, quests, thành tựu, rankings, lịch sử, thư, biên nhận và audit. Giữ nguyên ID, FK, UNIQUE, chỉ mục và số tiếp theo của sequence. Các tick combat tiếp tục xử lý trong RAM. Dùng pool hữu hạn và giao dịch ngắn. Tách role sở hữu schema khỏi role game. Không công khai cổng PostgreSQL.

| Dữ liệu | Quy tắc |
|---|---|
| `users`, `characters`, `worlds` | Giữ nguyên username gốc, profile ID và dữ liệu gameplay. Tên dùng khi đăng nhập được đối chiếu bằng NFKC và casefold trong `account_auth_v1`. |
| `account_auth_v1` | FK tới `users`, tên/email chuẩn hóa UNIQUE, thời điểm xác minh, cờ yêu cầu mật khẩu, cờ chờ xác minh cho đăng ký mới. |
| `account_tokens_v1` | Digest SHA-256, username, email, mục đích, hạn sử dụng. Mỗi người dùng có tối đa một token hiệu lực cho mỗi mục đích. |
| `admin_audit_v1`, `admin_bulk_mail_v1` | Audit actor, đối tượng, thao tác, thời điểm, trạng thái và khóa idempotency cho toàn bộ nội dung gửi hàng loạt. |
| `_bb_sqlite_manifest_v1` | DDL và danh sách bảng theo thứ tự FK dùng để xuất ngược và kiểm tra tương thích. Quyền runtime chỉ đọc. |

`BB_POSTGRES_DSN_FILE` là cấu hình chính cho production. `BB_POSTGRES_DSN` tiện cho môi trường cô lập. Giới hạn pool mặc định 12 kết nối và 24 yêu cầu chờ. PostgreSQL serialize giao dịch ghi qua advisory lock tương ứng với SQLite. Luồng GATE mượn kết nối theo truy vấn hoặc giao dịch.

## HTTP xác thực

Giữ POST /api/login, /api/session và /api/logout cùng cookie/vé GATE. /api/auth/register nhận username, email, password, accessKey. /api/auth/verify nhận token một lần. /api/auth/resend và /api/auth/forgot nhận email và trả phản hồi chung. /api/auth/reset nhận token và password, rồi thu hồi phiên. /api/auth/change và /api/auth/link cần phiên hợp lệ và xác thực lại bằng mật khẩu hoặc mã đang gắn cho tài khoản chỉ dùng mã.

`POST /api/auth/change` nhận `currentPassword` hoặc `accessKey`, và `password` mới. `POST /api/auth/link` nhận thông tin xác thực lại và `email`. `POST /api/auth/status` trả trạng thái từ cookie hiện hành. Các API xác thực nhận JSON cùng origin. `GET /api/auth_config` báo `accountAuth` và `requireAccessKey`.

Bổ sung hồ sơ xác thực theo username hiện có, username và email chuẩn hóa duy nhất, thời điểm xác minh, token theo mục đích chỉ lưu digest và thời hạn. Ưu tiên Argon2id. Nâng cấp credential SHA-256/scrypt khi xác thực thành công. Sau khi đặt mật khẩu, bản online yêu cầu cả mật khẩu lẫn Access Key. Link dùng HTTPS base cố định, token ở fragment. SMTP dùng cấu hình và bí mật môi trường.

## Admin API

Windows dùng SSH Tailscale xác thực và kiểm tra khóa host. Server thực thi API cố định. /api/admin/ tiếp tục dùng các tuyến tổng quan, truy vấn tài khoản, khóa/mở khóa, đặt lại mật khẩu, thu hồi phiên và gửi thư thưởng. Lệnh thay đổi yêu cầu xác nhận theo nội dung, audit actor/đối tượng/thời điểm/kết quả và mã request để lặp an toàn. Cùng mã với nội dung khác trả xung đột. Không trả mật khẩu, hash hoặc token trong dữ liệu tài khoản.

`run_admin.bat` mở dashboard loopback Windows. `SSHAdmin` chuyển JSON tới `server/admin_remote_worker.py` dưới tài khoản Linux `bangbang-vie-admin`. Worker đọc cấu hình root sở hữu tại `/etc/bangbang-vie/admin-runtime.json`, ký xác nhận ngắn hạn ở server và chỉ bắt tay qua SSH/Incus. Game HTTP production trả 404 cho đường dẫn Admin API khi dùng Unix control socket.

| Tuyến admin | Dữ liệu |
|---|---|
| `GET overview` | Game health, online, uptime, CPU, RAM, phòng, trận, TPS, độ trễ, DB/pool và cache hiện có. |
| `GET accounts?q=...`, `GET accounts/detail?username=...` | Tìm và xem hồ sơ, xác minh email, kho, tank, tiền, tiến độ và lịch sử trận. |
| `POST accounts/preview`, `POST accounts/execute` | Xác nhận thay đổi, gồm `ban`, `unban`, `reset_email` và `revoke_sessions`. Dùng `GET accounts/receipt` để tra biên nhận. |
| `POST mail/preview`, `POST mail/send`, `POST mail/bulk_preview`, `POST mail/bulk_send` | Xác nhận, gửi thư có thưởng và nhận kết quả từng người. Quà được nhận trong giao dịch GATE. Ví gốc dùng `cash`, `golden`, `gift`. `gold` và `diamond` là tên API bổ sung cho hai ô ví đã có. |

## Cutover và phục hồi

Đóng mọi nguồn ghi game/admin, dừng có kiểm soát sau khi drain trận, chụp bản SQLite qua API backup và giữ khóa HMAC. Nhập vào PostgreSQL sạch và xác minh trước khi mở ghi. Sau khi PostgreSQL nhận lượt ghi mới, ưu tiên quay lại bản ứng dụng tương thích PostgreSQL. Khi cần quay lại SQLite, đóng mọi nguồn ghi, tạo dump PostgreSQL mới và xuất toàn bộ dữ liệu hiện tại vào một tệp SQLite mới, xác minh rồi mới chuyển backend. Bản SQLite trước cutover chỉ dùng để quay lui trước khi mở ghi.
