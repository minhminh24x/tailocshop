# TaiLocShop — Gaming-Item E-commerce Platform

**TaiLocShop** là nền tảng thương mại điện tử Full-stack cho giao dịch vật phẩm Minecraft (KingMC - MegaEarth), hỗ trợ hệ thống đa đơn vị (`PIECE`, `STACK`, `SHULKER`), đa tiền tệ (`COIN` / `USD`), phân quyền RBAC 5 vai trò, cổng Nhà cung cấp và thông báo real-time.

- **Production Web:** https://shop.minhminh24x.me
- **Production API:** https://api.minhminh24x.me

---

## Tính năng chính (Đã xác minh)

- **Xác thực & Bảo mật:** JWT HttpOnly cookies (`access_token` 30 phút + rotating `refresh_token` 7 ngày), xác thực Email OTP (CSPRNG + giới hạn 5 lần thử), mật khẩu mạnh, thu hồi phiên khi logout/đổi mật khẩu/ban, CSRF Origin protection, chống CSV Formula Injection.
- **Phân quyền RBAC:** `ADMIN`, `MANAGER`, `STAFF`, `SUPPLIER`, `CUSTOMER` kiểm soát tập trung ở backend và socket handshake.
- **Sản phẩm & Kho đa đơn vị:** Cây danh mục cha-con (chặn vòng lặp), quy đổi `PIECE` (1) / `STACK` (64) / `SHULKER` (1728), trừ/hoàn kho nguyên tử (chống bán vượt tồn kho), nhật ký kho thực (`/api/inventory/logs`) và điều chỉnh kho thủ công.
- **Đơn hàng, VIP & Voucher:** Quy trình `PENDING → PREPARING → READY_FOR_DELIVERY → COMPLETED` / `CANCELLED`, áp dụng giảm giá VIP + Voucher nguyên tử trên phần thanh toán bằng Xu, khung giờ giao hàng, đánh giá đơn hàng 3 tiêu chí và đánh giá sản phẩm đã mua.
- **Cổng Nhà cung cấp (Supplier Portal):** Tạo phiếu nhập hàng đa đơn vị, theo dõi trạng thái duyệt, Admin chốt giá và tự động cộng kho theo đúng hệ số đơn vị.
- **Real-time Socket.io:** Thông báo đơn hàng mới, cập nhật trạng thái đơn và cảnh báo sắp hết hàng qua kết nối WebSocket có xác thực cookie.

---

## Tech Stack

- **Frontend:** React 18, React Router v6, Zustand v5, TanStack React Query v5, Axios (refresh interceptor), Tailwind CSS 3, Framer Motion, Socket.io-client v4, `react-hot-toast`.
- **Backend:** Node.js (v20+/v22), Express 5.1, Prisma ORM v6.19, PostgreSQL, Zod v3, Socket.io v4, Helmet, Express Rate Limit, Nodemailer.

---

## Cài đặt & Chạy Local

### Yêu cầu
- Node.js >= 20
- PostgreSQL >= 14

### 1. Backend
```bash
cd backend
npm install
cp .env.example .env
# Cấu hình DATABASE_URL, JWT_SECRET_KEY (>= 32 ký tự), EMAIL_USERNAME, EMAIL_PASSWORD
npx prisma generate
npx prisma migrate deploy
npm run dev
```
> Chỉ chạy `npx prisma db seed` trên môi trường development (script tự chặn chạy trên `NODE_ENV=production`).

### 2. Frontend
```bash
cd frontend
npm install
npm start
```

---

## Kiểm thử & Build

```bash
# Backend automated security & business logic tests (35 tests)
cd backend && npm test

# Frontend unit tests & production build
cd frontend && npm test -- --watchAll=false && npm run build
```

---

## Tài liệu kỹ thuật

- [Báo cáo kiểm toán & nâng cấp toàn diện (Tiếng Việt)](./BAO_CAO_KET_QUA.md)
- [Kiến trúc hệ thống](./docs/SYSTEM_ARCHITECTURE.md)
- [Kiến trúc Cơ sở dữ liệu](./docs/DATABASE_ARCHITECTURE.md)
- [Tài liệu API](./docs/API_DOCUMENTATION.md)
- [Bản đồ nghiệp vụ & Ma trận tính năng](./docs/BUSINESS_LOGIC_MAP.md)
- [Báo cáo kiểm toán bảo mật](./docs/SECURITY_AUDIT.md)
- [Nợ kỹ thuật, Quyết định, Kiểm thử & Lộ trình](./docs/ROADMAP_DECISIONS_TESTING.md)
- [Hướng dẫn Deploy VPS](./backend/DEPLOY_VPS.md)
- [Lịch sử thay đổi (CHANGELOG)](./CHANGELOG.md)
