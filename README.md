# API Monitor

**API Monitor** là hệ thống quản lý, thực thi và giám sát API, phục vụ đồ án môn học. Ứng dụng hỗ trợ Request Studio, kiểm thử Collection/Scenario, Mock Server, đối chiếu OpenAPI Contract, Monitor/Incident, Dashboard, báo cáo và cảnh báo.

## Công nghệ

- **Frontend:** React 19, Vite 8, Tailwind CSS 4, React Router.
- **Backend:** Node.js, Express 5, Prisma 7 (`@prisma/adapter-pg`), PostgreSQL.
- **Bảo mật:** Argon2id, JWT/refresh cookie, mã hóa dữ liệu bí mật, kiểm tra SSRF và phân quyền theo tài khoản.
- **Thông báo / tích hợp (tùy cấu hình):** Telegram, Web Push, Google/GitHub OAuth, AI.

## Chạy dự án trên máy phát triển

Yêu cầu: Node.js phiên bản tương thích với Vite 8 và Prisma 7 (khuyến nghị Node.js 26), PostgreSQL.

```powershell
# 1. Cấu hình backend
cd backend
Copy-Item .env.example .env
# Mở .env, thay giá trị mẫu bằng khóa và mật khẩu thật. KHÔNG commit .env.

# 2. Cài dependency và khởi tạo database (chỉ cho database DEV mới)
npm ci
npx prisma generate
npx prisma migrate deploy

# 3. Chạy backend
npm run dev
```

Mở cửa sổ terminal khác:

```powershell
cd frontend
npm ci
npm run dev
```

Mặc định frontend tại `http://localhost:5173`, backend tại `http://127.0.0.1:3000`. Vite proxy chuyển các yêu cầu `/api` tới backend. **Không chạy migration trên database demo đã có dữ liệu nếu chưa backup và kiểm tra phiên bản schema.**

## Kiểm thử và build

```powershell
cd backend
npm test

cd ../frontend
npm run build
npm run lint
```

Một số integration test chỉ chạy khi đã cấu hình `TEST_DATABASE_URL` trỏ tới database thử nghiệm an toàn. Không dùng database demo/production để chạy test có ghi hoặc xóa dữ liệu.

## Tìm code khi bảo vệ

Xem **[Bản đồ code & 26 câu hỏi vấn đáp](BAN_DO_CODE.md)** để mở đúng màn hình, route, service và model Prisma.

- Backend start: [`backend/src/server.js`](backend/src/server.js)
- Đăng ký API routes: [`backend/src/app.js`](backend/src/app.js)
- Đăng ký trang React: [`frontend/src/App.jsx`](frontend/src/App.jsx)
- Database models: [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma)
- Dashboard analytics: [`backend/src/services/analytics.service.js`](backend/src/services/analytics.service.js)

**Lưu ý:** Project không lưu secret, token thật hay database dump trong Git. Những tích hợp tùy chọn chỉ hoạt động khi được cấu hình.
