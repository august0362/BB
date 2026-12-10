# Bang Bang VIE · Kiểm chứng và cắt chuyển

Ngày 05/12/2026. Đợt làm việc dùng container riêng `bangbang-vie-account-stage`. Game production `bangbang-vie.service` tiếp tục chạy ở `bangbang`. Chưa thực hiện cắt chuyển.

## Kết quả

| Trạng thái | Hạng mục | Bằng chứng |
|---|---|---|
| VERIFIED | Snapshot và di trú | SQLite production đọc nhất quán, kiểm tra integrity/FK, đối chiếu từng bảng bằng dấu vân tay hàng. 141 bảng, 78.325 dòng khớp trong lần di trú thử. |
| VERIFIED | Dump, restore, xuất SQLite | Dump custom và restore vào DB riêng. Xuất SQLite sau restore và đối chiếu 141 bảng, 78.325 dòng. Fixture khác kiểm tra dữ liệu mới, BLOB, Unicode và ID 4.000.000.006. |
| VERIFIED | Tài khoản HTML5 | Chrome chạy đăng ký, xác minh bằng email SMTP giả, phục hồi và đăng nhập bằng mật khẩu mới. Kiểm tra URL fragment đã được xóa, truy cập Admin API trên game trả 404. |
| VERIFIED | Phiên và mật khẩu cũ | HTTP staging kiểm tra hai lượt dùng cùng token xác minh đồng thời, reset một lần, cookie cũ bị thu hồi, Access Key, và nâng SHA-256 lên Argon2id khi nhập mật khẩu cũ. |
| VERIFIED | Liên kết email cho tài khoản chỉ dùng Access Key | Fixture legacy được yêu cầu trình lại đúng Access Key. Sau xác minh email thử và tự đặt mật khẩu, phiên cũ bị thu hồi. Đăng nhập yêu cầu mật khẩu cùng mã. Đăng xuất vô hiệu hóa cookie. |
| VERIFIED | Windows Admin và thưởng | `run_admin.bat` qua SSH vào worker staging. Chrome hiển thị telemetry PostgreSQL, tìm email và xem chi tiết. API xác thực xác nhận gửi một/hàng loạt, lặp mã trả biên nhận và đổi nội dung trả xung đột. |
| VERIFIED | Khóa, mở khóa và thu hồi phiên | Thao tác xác nhận qua Windows Admin hoạt động với fixture. Yêu cầu admin đặt lại mật khẩu đi qua SMTP giả của staging. |
| VERIFIED | Nhận thưởng và dữ liệu sau ghi | GATE handler nhận quà trong giao dịch PostgreSQL. Gọi lại cùng thư giữ nguyên ví và audit. Sau kiểm thử trình duyệt và liên kết email, dump → restore → SQLite đối chiếu 146 bảng và 62.086 dòng, gồm bốn dòng lịch sử của hai trận. Cùng release trên SQLite xuất ngược đã đăng nhập bằng Argon2id và Access Key. |
| VERIFIED | Multiplayer và đóng admin | Hai client giao thức dùng HTTP và WebSocket/GATE thật, vào trận 1v1, reconnect một client và settlement hai người. Đóng dashboard Windows giữ nguyên PID và health của game staging. |
| VERIFIED | Render trận trên hai trình duyệt | Hai phiên Chrome trên fixture staging có đầy đủ asset production đã vào cùng trận 1v1. Cả hai hiển thị bản đồ và xe tăng, đạt `render=ready`, `objectsReady=true` và `canControl=true`. Chrome không báo lỗi trang hoặc asset HTTP thất bại trong lượt chạy. PostgreSQL ghi hai dòng kết quả của trận mới. |
| VERIFIED | R2 hiện hành và fallback đại diện | Manifest R2 trả HTTP 200, CORS và cache immutable. Chrome tải mẫu theo URL phiên bản do manifest công bố, đúng SHA-256 và cache 300 giây. Khi mô phỏng request CDN thất bại, cùng trình duyệt tự tải bản local HTTP 200 với cache immutable và ghi nhận một lượt fallback. |
| FAILED | URL object R2 truy cập trực tiếp theo hash | Hai dạng URL object theo hash thử trên bucket public trả HTTP 404. Tuyến theo URL manifest hiện hành hoạt động như kiểm tra bên trên. |
| BLOCKED | Kết nối PostgreSQL qua container riêng trên production | Thử TCP từ container game tới cổng HTTP private đang chạy của staging `10.203.30.10:19440` bị timeout. Cần xác nhận đường TCP được phép tới đích PostgreSQL trước khi chọn cấu hình tách container. PostgreSQL staging chạy riêng tư qua loopback và Unix socket. |
| BLOCKED | Giao email production | Cần relay SMTP được phép, tài khoản gửi và bí mật xác thực. SMTP giả chỉ xác nhận đường gửi từ staging. |
| BLOCKED | Cắt chuyển production | Cần cửa sổ bảo trì được duyệt, cấu hình DB/TLS và SMTP production. |

## Chuẩn bị trước cửa sổ bảo trì

1. Tạo release theo mã đã kiểm thử bên cạnh `/opt/bangbang-vie`. Giữ bản phát hành và unit hiện đang chạy để phục hồi. Chỉ đồng bộ tệp server đã thay đổi, công cụ và ba tài nguyên `client/dist/entry/account*` cùng `client/dist/account.html`. Thêm script `<script type="module" src="./entry/account-entry.js?v=1"></script>` vào index production hiện tại. Đồng bộ ba tệp `account*` trong `entry/` tới alias hiện có `/var/www/bangbang-vie/entry/`. Giữ các bundle và đường dẫn manifest production hiện hành.
2. Chuẩn bị virtualenv `/opt/bangbang-vie/account-env` từ `deployment/incus/requirements-account.txt`. Kiểm tra Python của unit, QUIC dependencies, native acceleration, quyền đọc thư mục và các drop-in đang có. Giữ cấu hình gateway và cổng game hiện hành.
3. Cấp container PostgreSQL riêng trên `incusbr-test` nếu địa chỉ và chính sách hiện hành cho phép. Chỉ bind IP private của DB và loopback, giới hạn HBA bằng `hostssl` cho DB/role cụ thể và IP game `10.203.30.50/32`, cùng nguồn di trú được cấp quyền. Dùng chứng thư có tên khớp DSN với `sslmode=verify-full` và mật khẩu SCRAM. Giữ đường SSH riêng. Không thêm proxy public cho PostgreSQL. Cấp role sở hữu DB để di trú/restore và role runtime riêng để vận hành.
4. Đặt DSN runtime và owner vào tệp riêng, quyền đọc tối thiểu. Bảo vệ SQLite, dump, tệp DSN và `/etc/bangbang-vie/access.key`. Giữ khóa Access Key hiện có. Đặt `BB_POSTGRES_DSN_FILE` cho game và worker. Dùng `BB_MIGRATION_DSN_FILE` hoặc cấu hình dịch vụ libpq riêng cho công cụ di trú.
5. Đặt `BB_AUTH_LINK_BASE=https://august.tail451544.ts.net/bangbang-vie/html5/account.html` và cấu hình SMTP trong môi trường của game và worker. Kiểm tra DNS/kết nối relay được phép từ container, TLS và nhận email thật bằng hộp thư thử. Không mở luồng đăng ký mới khi chưa xác nhận mail.
6. Chuẩn bị `/etc/bangbang-vie/admin-runtime.json` thuộc root, đọc được bởi `bangbang-vie-admin`. Các trường là `actor` và các biến môi trường dạng chuỗi, gồm `BB_DATABASE`, `BB_POSTGRES_DSN_FILE`, `BB_ACCESS_KEY_SECRET_FILE`, `BB_GAME_CONTROL_SOCKET`, `BB_MANAGED_GAME_ORIGIN`, `BB_PUBLIC_GAME_BASE`, `BB_PUBLIC_GAME_ORIGIN` và SMTP. `actor` nhận danh tính SSH vận hành đã cấp quyền. `BB_MANAGED_GAME_ORIGIN` dùng `http://127.0.0.1:19200`.

Nếu mạng hiện tại không cho phép tách DB, phương án đã chạy trên staging là đặt PostgreSQL cùng container game và dùng Unix socket với xác thực `peer`. Áp quyền lên role nhóm runtime. Cho tài khoản OS game và admin đăng nhập bằng role cùng tên, kế thừa nhóm đó. Tắt listener TCP nếu chỉ dùng Unix socket. Đo ngân sách RAM và I/O của game cùng PostgreSQL dưới tải đại diện trước khi chọn cấu hình này. Cgroup production giới hạn 2 GiB, và mẫu đọc khi game đang hoạt động có khoảng 192 MiB bộ nhớ anonymous và 1.674 MiB file cache inactive.

Tệp server cần đưa vào release dựa trên mã production hiện tại.

| Thư mục | Tệp |
|---|---|
| `server/` | `admin_remote_worker.py` |
| `server/bangbang/persistence/` | `postgres.py`, `storage.py`, `storage_import.py`, `async_checkpoint.py` |
| `server/bangbang/network/` | `admin_operations.py`, `control_channel.py`, `http_server.py`, `sixcube_server.py`, `ws_bridge.py` |
| `server/bangbang/services/` | `access_keys.py`, `account_auth.py`, `account_lifecycle.py`, `admin_accounts.py`, `admin_audit.py`, `auth_service.py`, `bot_setup_service.py`, `character_service.py`, `game_server_controller.py`, `guild_service.py`, `mail_service.py`, `perf_metrics.py`, `quest_service.py`, `room_service.py`, `social_service.py`, `starter_appearance.py`, `tank_halos.py`, `world_boss_service.py` |
| `server/bangbang/gameplay/modifiers/` | `skin_catalog_hailinh.py`, `skin_catalog_overrides.py`, `skin_catalog_reviewed.py` |
| `tools/` và `deployment/incus/` | `manage_access_keys.py`, `migrate_account_database.py`, `account-postgres-grants.sql`, `requirements-account.txt` |

Ứng dụng Windows cập nhật `tools/remote_admin.py`, `server/bangbang/network/admin_ssh.py` và các tệp thay đổi trong `client/admin/buff/`. Bản Windows mới cần worker đã có trên server. Chuẩn bị cả hai đầu trước khi chuyển dashboard quản trị.

## Cắt chuyển sau phê duyệt

1. Bật bảo trì để dừng đăng nhập mới. Để người đang chơi kết thúc trận và chờ hàng đợi checkpoint hoàn tất. Tạm khóa điều khiển ghi từ các phiên admin Windows, khóa CLI cấp mã, công cụ thưởng, scheduled job và mọi tiến trình riêng có thể ghi SQLite. Xác nhận không còn nguồn ghi rồi dừng riêng `bangbang-vie.service` một cách có kiểm soát.
2. Trong shell có `umask 077`, lấy snapshot cuối vào thư mục riêng. Dùng workspace chưa từng được ghi để tránh ghi đè.

   ```sh
   account-env/bin/python tools/migrate_account_database.py snapshot data/bangbang.sqlite3 /secure/vie-frozen.sqlite3
   account-env/bin/python tools/migrate_account_database.py prepare /secure/vie-frozen.sqlite3 /secure/vie-prepared.sqlite3
   account-env/bin/python tools/migrate_account_database.py migrate /secure/vie-prepared.sqlite3
   psql -v runtime_role=bb_vie_runtime -f deployment/incus/account-postgres-grants.sql
   ```

   `migrate` cần DB owner trong schema trống. Chạy `psql` vào đúng DB bằng role owner. Nếu chuẩn hóa username phát hiện xung đột hoặc có lỗi integrity, dừng tại đây và mở lại release/SQLite cũ sau khi xác định nguyên nhân. Không sửa hoặc gộp tài khoản để đi tiếp.
3. Đặt DSN runtime cho service, dùng Python đã cài dependency và giữ chế độ bảo trì khi khởi động bản mới. Cập nhật admin Windows cùng worker. Kiểm tra health, `run_admin.bat --check`, quyền đọc/ghi theo role, phiên, asset và trang xác thực trong khi chặn người chơi. Smoke test tài khoản fixture riêng. Dùng thời điểm khởi động game mới làm mốc PostgreSQL có thể đã nhận ghi, vì ngay cả khi bảo trì game vẫn có thể ghi dữ liệu nền.
4. Mở nguồn ghi sau nghiệm thu. Theo dõi lỗi giao dịch, thời gian chờ pool, ID người chơi, settlement và biên nhận thưởng. Tạo dump kiểm chứng. Với `backup` và `restore`, cấu hình `PGSERVICEFILE`, `PGSERVICE` và `PGDATABASE` hợp lệ cho nguồn hoặc đích tương ứng. Chạy restore vào database rỗng rồi áp lại grants.

## Quay lui giữ dữ liệu

- Trước lượt ghi PostgreSQL đầu tiên, giữ nguyên hoặc mở lại bản SQLite cuối cùng cùng khóa HMAC và release cũ.
- Sau khi PostgreSQL nhận ghi, dừng mọi nguồn ghi như trên. Tạo dump PostgreSQL mới. Chỉ quay lại bằng release thực sự tương thích schema và Argon2id, hoặc dùng chính release nâng cấp trên SQLite sau khi xuất trạng thái mới nhất.

  ```sh
  account-env/bin/python tools/migrate_account_database.py backup /secure/vie-latest.dump
  account-env/bin/python tools/migrate_account_database.py reverse /secure/vie-rollback.sqlite3
  ```

  `reverse` đối chiếu dữ liệu và schema. Trước khi mở ghi, thử đăng nhập Argon2id, tài khoản mới, kho, ví, lịch sử và kiểm tra ID phát tiếp. Đặt `BB_DATABASE` vào tệp SQLite mới, bỏ DSN PostgreSQL ở cả game và worker, và giữ `BB_ACCOUNT_AUTH=1`. Giữ SQLite và dump mới ở quyền bảo vệ, giữ nguyên tệp SQLite trước cắt chuyển để đối chiếu.

## Bàn giao

- [Hợp đồng schema và API](ACCOUNT_DATABASE_CONTRACT.md)
- [DB1](DB1_HANDOFF.md)
- [AUTH1](AUTH1_HANDOFF.md)
- [ADMIN1](ADMIN1_HANDOFF.md)
