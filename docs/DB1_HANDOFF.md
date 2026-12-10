# Bàn giao DB1

Ngày 05/12/2026. Game production đang chạy khi lấy snapshot đọc nhất quán. Container kiểm thử `bangbang-vie-account-stage` dùng 2 CPU, 2 GiB RAM và 8 GiB đĩa trên `incusbr-test`. PostgreSQL 16 chỉ lắng nghe loopback trong container kiểm thử. Máy chủ còn khoảng 17 GiB RAM khả dụng và 245 GiB trong pool LVM trước khi cấp tài nguyên.

- `storage.connection()` chọn PostgreSQL bằng `BB_POSTGRES_DSN_FILE` hoặc `BB_POSTGRES_DSN`. Pool mặc định tối đa 12 kết nối, hàng đợi 24 và timeout 4 giây. GATE chỉ mượn kết nối khi truy vấn hoặc mở giao dịch. Advisory lock giữ ngữ nghĩa một lượt ghi tại một thời điểm của SQLite.
- Công cụ `tools/migrate_account_database.py` có `snapshot`, `prepare`, `migrate`, `backup`, `restore` và `reverse`. `prepare` tạo bản làm việc riêng cho schema mới. `reverse` kiểm tra schema trước khi xuất và đối chiếu nội dung từng bảng. Dump cần áp lại quyền runtime sau restore.
- Snapshot production được di trú thử vào DB riêng. Đối chiếu thành công 141 bảng và 78.325 dòng, rồi dump, restore, xuất lại SQLite và đối chiếu lại cùng số lượng. Bản dữ liệu này được giữ trong vùng đĩa riêng trên host và container kiểm thử.
- Fixture PostgreSQL đã kiểm tra dữ liệu nhị phân, tiếng Việt, khóa ngoại, ID vượt 32 bit, sequence đã cấp rồi xóa và lượt ghi mới sau di trú. VERIFY chạy trận 1v1, reconnect và settlement qua PostgreSQL, rồi dump, restore và xuất lại SQLite sau lượt ghi mới.

Trước cutover cần cấp quyền role PostgreSQL, kiểm tra cả game và admin trên DSN runtime, khóa tất cả nguồn ghi và giữ khóa HMAC của Access Key cùng bản SQLite cuối. Sau khi mở ghi trên PostgreSQL, phục hồi bằng dump mới nhất hoặc SQLite xuất từ DB đã khóa ghi.
