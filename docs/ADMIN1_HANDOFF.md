# Bàn giao ADMIN1

`run_admin.bat` giữ dashboard và quy trình mở khóa Windows. Kênh SSH dùng host key hiện có qua Tailscale, chạy một chương trình Python cố định trên server với tài khoản `bangbang-vie-admin`. Payload SSH chỉ chứa dữ liệu yêu cầu. Worker kiểm tra UID, đọc cấu hình root sở hữu và ký nội dung xác nhận trước khi thao tác. Game production dùng Unix socket riêng để trả telemetry, ngắt phiên và báo thư mới cho người đang online.

- Dashboard thêm health PostgreSQL, dung lượng, kết nối, mức dùng pool, CPU/RAM game, TPS, độ trễ, phòng, trận và chỉ số asset/cache. Poll tổng quan tối đa một request mỗi lượt, cách nhau 10 giây. Server trả trạng thái offline khi còn truy cập được kênh điều khiển.
- Danh sách tìm theo tên, ID hoặc email. Chi tiết hiển thị email, xác minh, kho, ví, tank, tiến độ và lịch sử. Khóa/mở khóa giữ quy trình xem trước. Đặt lại qua email chỉ dùng địa chỉ đã xác minh. Thu hồi phiên đóng WebSocket và vô hiệu hóa kết nối GATE cũ.
- Gửi thư thường hoặc đính kèm thưởng cho một người và hàng loạt. Thư thường bắt đầu thời gian lưu sau khi được đọc. Gửi thưởng giữ catalog, giới hạn và quy tắc nhận quà của game. Kết quả từng người được lưu với mã request và actor. Gửi lại cùng nội dung lấy biên nhận, sửa nội dung dưới cùng mã bị từ chối.
- `run_admin.bat --config <tệp> --check` đã kết nối qua SSH tới PostgreSQL staging. Cấu hình staging dùng cổng Windows 29211 và khóa UI riêng.

Triển khai worker cùng đợt cập nhật Windows. Cấu hình `/etc/bangbang-vie/admin-runtime.json` thuộc root, nhóm `bangbang-vie-data`, quyền `0640`. Chỉ cung cấp DSN trỏ đến role runtime và quyền cần thiết để đọc Unix socket. Hướng dẫn cắt chuyển nằm trong [báo cáo cuối](ACCOUNT_DATABASE_FINAL.md).
