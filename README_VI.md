# API Monitor v4.0 – Testing Center AUDITED (TEST ONLY)

**Bản duy nhất để cài, THAY THẾ ZIP v4.0 FULL trước đó.** Không cài Alpha/FULL cũ trước. Cơ sở là GitHub `main` tại **a3bcfa48bc6ae3f29f8e955d2330d8918e920473**. Không commit/push GitHub; không sửa nghiệp vụ Monitors/Incidents/Notifications.

## Phạm vi 10 chức năng

- Tạo/sửa/xóa và lưu Collection trong PostgreSQL (tối đa 30 API khác nhau / Collection, 100 Collection / user).
- Runner chạy tuần tự; hỗ trợ dừng khi một bước FAIL.
- Lưu Run History và trạng thái PASS/FAIL/SKIPPED/CANCELLED; tối đa 200 run / Collection.
- Xem tiến độ đang chạy, tự cập nhật 1,5 giây khi tab đang hiển thị.
- Assertion Details đã lọc bỏ actual/expected/target nhạy cảm.
- Hủy Run: nếu PENDING thì hủy tức thì; nếu RUNNING thì sau khi hoàn tất bước HTTP hiện tại.
- Xuất báo cáo JSON/CSV; CSV đã bảo vệ công thức spreadsheet; không xuất URL, body, headers hoặc token.
- Tìm kiếm theo tên, lọc Collection đã chạy/chưa chạy, phân trang.
- Chạy lại Collection đã lưu.
- So sánh hai Run theo **requestId**, không ghép nhầm khi thay đổi thứ tự bước.

## Những thay đổi sau audit (so với ZIP v4.0 FULL cũ)

1. **Race condition**: bổ sung khóa duy nhất trong PostgreSQL (`test_runs_one_active_per_user`) để giới hạn một run đang hoạt động/user kể cả hai lệnh tạo đồng thời. Chỉ dựa vào `count()` như bản cũ là chưa đủ. Không tự chạy lại các request gây tác dụng phụ.
2. **Tính nhất quán khi thay đổi Request**: lưu `request_updated_at` lúc tạo Run. Nếu request bị sửa trước lượt thực thi thì bước đó FAIL `REQUEST_CHANGED`, thay vì âm thầm chạy cấu hình khác. Lưu tên/method cho lịch sử nhưng **chưa phải snapshot nội dung HTTP bất biến**; thiết kế workflow v4.1 sẽ mở rộng.
3. **Hủy hàng đợi**: PENDING -> CANCELLED lập tức; giải phóng khóa Run. RUNNING chỉ dừng sau bước đang chạy.
4. **Khởi động lại**: các RUNNING bị gián đoạn được đánh FAILED và đánh dấu bước còn lại SKIPPED; không tự replay request POST/DELETE. Backend tắt bình thường sẽ chờ bước đang chạy, không nhận thêm bước mới.
5. **So sánh**: căn theo Request ID để không nhầm dữ liệu khi Collection đổi thứ tự.
6. **UI**: không cho Run khi Collection có chỉnh sửa chưa lưu; tách RunSummary và tiện ích xuất báo cáo khỏi component chính.
7. **Cài đặt**: đối chiếu Git blob SHA 5 file gốc với checkpoint; không ghi đè bản đã chỉnh sửa, sao lưu bên ngoài repo để không vô tình commit backup; copy thất bại sẽ khôi phục source đã sửa.
8. **Xóa Collection**: dùng transaction Serializable và yêu cầu xác nhận; **xóa cả lịch sử chạy**. Muốn lưu lịch sử vĩnh viễn trước khi xóa thì export trước.

## Hướng dẫn cài một lần – Windows 11 / PowerShell

1. **Dừng frontend/backend**. Kiểm tra local đã ở baseline `a3bcfa4` và CHƯA cài các ZIP Testing Center cũ. Đảm bảo không có thay đổi chưa commit ở 5 file tích hợp: `backend/src/app.js`, `backend/src/server.js`, `backend/prisma/schema.prisma`, `frontend/src/App.jsx`, `frontend/src/config/navigation.js`.
2. **Backup PostgreSQL và source hiện tại**; làm trước khi migrate. Không reset DB.
3. Giải nén ZIP ra thư mục riêng, ví dụ `D:\Downloads\API_Monitor_v4_0_AUDITED`.
4. Tại thư mục gốc dự án, chạy:

```powershell
powershell -ExecutionPolicy Bypass -File "D:\Downloads\API_Monitor_v4_0_AUDITED\INSTALL.ps1" -ProjectRoot (Get-Location).Path
```

Installer kiểm tra Git blob hash (hỗ trợ lọc CRLF/LF bằng Git), sau đó sao lưu 5 file vào thư mục `_api_monitor_v4_0_backup_*` **cùng cấp** với thư mục project. Nếu bị báo khác checkpoint, DỪNG, không ép cài.

5. Test code và validate schema **trước migration**:

```powershell
cd backend
npx prisma validate
npx prisma generate
node --test test/testingRules.test.js
cd ../frontend
node --test test/testingReport.test.js
npm run build
```

6. Nếu đều PASS và database đã được backup, mới chạy migration bổ sung:

```powershell
cd ../backend
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
npm run dev
```

7. Ở terminal khác:

```powershell
cd frontend
npm run dev
```

8. Mở `http://localhost:5173/testing`. Tạo Collection có hai GET API đã lưu; lưu, chạy, xem lịch sử, hủy, xuất báo cáo và so sánh.

**Nếu Prisma báo reset/drift/lỗi migration: không chạy `migrate reset` / `db push`, gửi nguyên log.** Migration chỉ tạo hai enum, bốn bảng, index và FK. Không chỉnh/drop bảng v3.x.

## Kiểm thử cần làm trên máy có PostgreSQL thật

- Account A chỉ thấy Collection/Run của A, account B không thể xem/sửa/xóa hay đọc báo cáo của A.
- Nhấn chạy 2 lần rất nhanh: phải chỉ có một Run đang hoạt động / user.
- Bấm Hủy lúc PENDING và RUNNING; kiểm tra trạng thái đúng, không gửi thêm HTTP sau hủy.
- Thay đổi URL/body/method của request sau khi Run được tạo nhưng trước khi chạy bước đó: phải FAIL `REQUEST_CHANGED`.
- Dừng backend giữa POST: sau restart phải FAIL, không tự chạy lại POST.
- Đổi thứ tự bước, chạy lại, so sánh: so theo tên/request ID đúng.
- Export CSV với tên Request bắt đầu `=`, `+`, `-`, `@`: không thực thi công thức.
- Thử Monitor, Incident, Dashboard, Web Push, Request Studio và auth như trước.

## Giới hạn vẫn còn (không được nhầm thành đã production-ready)

- **Chưa kiểm thử end-to-end trên DB/PostgreSQL thật hoặc build Vite đầy đủ trong môi trường tạo ZIP.** Bài test hiện có chỉ xác minh logic thuần, CSV và cú pháp JS/JSX.
- Worker hướng tới **một backend instance**. Chưa có cơ chế lease/claim toàn diện cho xử lý crash hay chạy đa instance; không scale worker ngang trong bản này.
- Lịch sử chỉ snapshot tên, method, `updatedAt`, trạng thái/assertions; không snapshot URL/body/headers/token vì bảo mật. Request sửa sau khi tạo Run có thể dẫn tới `REQUEST_CHANGED`; đây là an toàn chủ đích.
- Hủy RUNNING không abort HTTP đã bắt đầu; hoàn tất bước đó rồi mới dừng.
- Giữ dữ liệu Run trong PostgreSQL nhưng xóa Collection thì lịch sử Run liên quan cũng bị xóa (cascade).
- Tính năng export chạy ở client sau khi lấy báo cáo an toàn từ backend. Chưa hỗ trợ xuất PDF hay scheduler cho Collection (thuộc roadmap sau).
- Cơ chế Snapshot immutable và Workflow chained token sẽ thuộc v4.1, không hứa quá mức ở v4.0.

## Rollback an toàn

- Nếu **chưa chạy migrate deploy**, dừng server, dùng `ROLLBACK_SOURCE.ps1` với `-DatabaseAtPreV4State` và đường dẫn backup đã sinh. Không xóa thủ công thư mục Git backup vì backup đặt ngoài project.
- Nếu **đã migrate**, **không chỉ rollback source/schema** vì DB/migration sẽ mất đồng bộ. Muốn rollback về v3 phải khôi phục PostgreSQL từ backup trước migration hoặc chuẩn bị down-migration đã được kiểm định trước; sau đó mới chạy rollback source với `-DatabaseAtPreV4State`.
- Script rollback chỉ chấp nhận khi user xác nhận DB ở trạng thái pre-v4, không tự đụng đến DB. Không chạy `prisma migrate reset`.

```powershell
powershell -ExecutionPolicy Bypass -File "D:\Downloads\API_Monitor_v4_0_AUDITED\ROLLBACK_SOURCE.ps1" -ProjectRoot "D:\workspace\Project API Monitor" -BackupPath "D:\workspace\_api_monitor_v4_0_backup_YYYYMMDD_HHMMSS" -DatabaseAtPreV4State
```

**GitHub:** không có thao tác ghi lên remote trong bản audit này. Chỉ commit sau khi test tích hợp đạt.
