# BÁO CÁO KẾT QUẢ KIỂM TOÁN & NÂNG CẤP TOÀN DIỆN — TAILOCSHOP

- **Ngày thực hiện:** 26/12/2026
- **Phạm vi:** Toàn bộ mã nguồn Backend (`backend/`), Frontend (`frontend/`), Prisma Schema/Seed, Script triển khai và hệ thống tài liệu kỹ thuật.
- **Trạng thái kiểm chứng sau nâng cấp:**
  - **Backend Syntax Check:** 80/80 tệp JavaScript hợp lệ (`0` lỗi).
  - **Backend Automated Tests (`npm test`):** **35/35 tests PASS** (10 suites: bảo mật, CSRF, thu hồi phiên, HTTP integration, nghiệp vụ đơn hàng đa đơn vị, hoàn kho, voucher, nhà cung cấp, chống vòng lặp danh mục, chống IDOR).
  - **Frontend Unit Tests (`npm test -- --watchAll=false`):** **4/4 tests PASS** (2 suites: `formatNumber`, `unitUtils`, `cartStore` chống âm kho / ghost item).
  - **Frontend Production Build (`CI=true npm run build`):** Biên dịch thành công, **0 lỗi, 0 cảnh báo ESLint** (giảm từ 34 cảnh báo xuống 0).

---

## 1. CẢNH BÁO BẢO MẬT KHẨN CẤP (CẦN HÀNH ĐỘNG NGAY TỪ CHỦ DỰ ÁN)

Trong quá trình kiểm toán Phase 0, hệ thống phát hiện **thông tin nhạy cảm thật đang bị commit trong lịch sử Git** (mọi giá trị thật đã được ẩn hoàn toàn khỏi báo cáo này):

| Tài sản bị lộ | Vị trí phát hiện | Đã xử lý trên mã nguồn hiện tại | Việc bạn BẮT BUỘC làm ngay |
|---|---|---|---|
| Mật khẩu SSH root VPS | `backend/DEPLOY_VPS.md` | Đã xóa sạch khỏi file hướng dẫn | **Đổi mật khẩu root VPS ngay lập tức** và chuyển sang SSH Key |
| `DATABASE_URL` PostgreSQL (Render) | `backend/DEPLOY_VPS.md`, `backend/.env.production` | Đã xóa khỏi `DEPLOY_VPS.md`, thêm `backend/.env.production` vào `.gitignore` | **Đổi mật khẩu DB**, chạy `git rm --cached backend/.env.production` và dọn lịch sử Git (`git-filter-repo`) |
| Mật khẩu PostgreSQL VPS (`DB_PASS`) | `backend/quick-deploy.sh` | Đã đổi sang tự sinh ngẫu nhiên / đọc từ biến môi trường | **Đổi mật khẩu user DB trên VPS** |
| Gmail App Password | `backend/DEPLOY_VPS.md`, `backend/quick-deploy.sh`, `backend/.env.production` | Đã thay bằng biến môi trường / nhắc nhập khi chạy | **Thu hồi App Password cũ trên Google Account và tạo mã mới** |
| `JWT_SECRET_KEY` production | `backend/.env.production` | Đã đưa vào `.gitignore` | **Tạo mới chuỗi 64 byte hex** bằng `openssl rand -hex 64` |

---

## 2. TỔNG HỢP CÁC VẤN ĐỀ NGHIÊM TRỌNG (P0 / P1) ĐÃ PHÁT HIỆN & KHẮC PHỤC

### 2.1. Bảo mật & Xác thực (Security Engineering)

1. **Lỗ hổng vượt giới hạn Rate Limit bằng Header giả mạo (`server/index.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* `getClientIP` tin tưởng tuyệt đối `cf-connecting-ip` / `x-forwarded-for`, kết hợp `isWhitelisted` dùng `.includes('127.0.0.1')` mà không bật `trust proxy`. Kẻ tấn công chỉ cần gửi `CF-Connecting-IP: 127.0.0.1` là bỏ qua toàn bộ giới hạn đăng nhập/API; ngược lại `passwordResetLimiter` đứng sau Nginx khiến mọi người dùng bị khóa chung theo `127.0.0.1`.
   - *Giải pháp:* Bật `app.set('trust proxy', 1)`, xóa hàm lấy IP giả mạo và whitelist chuỗi con; toàn bộ limiter dùng `req.ip` chuẩn hóa của Express.

2. **Bỏ qua hoàn toàn bước xác thực Email OTP khi đăng ký + OTP yếu (`auth.controller.js`, `otp.service.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* `POST /api/auth/register` không bao giờ gọi `otpService.checkOTPVerified()`; OTP sinh bằng `Math.random()`, không có giới hạn số lần nhập sai, và gửi lại OTP không reset `verified: false`.
   - *Giải pháp:* Bắt buộc `checkOTPVerified()` + `clearOTP()` trong `register`; chuyển sinh OTP sang `crypto.randomInt(100000, 1000000)` + so sánh hằng thời gian `crypto.timingSafeEqual`; khóa & hủy OTP sau 5 lần nhập sai; thêm `otpLimiter`; đồng bộ quy tắc mật khẩu mạnh (≥ 8 ký tự, chữ HOA, chữ thường, số, ký tự đặc biệt) cho cả đăng ký, đổi mật khẩu và đặt lại mật khẩu.

3. **Tài khoản bị khóa (Ban) vẫn gọi được mọi API & Socket.io (`auth.middleware.js`, `socket.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* Middleware `protect` không kiểm tra `isBanned` / `banUntil`; ban chỉ kiểm tra lúc login.
   - *Giải pháp:* Kiểm tra `isBanned`/`banUntil` trực tiếp trong `protect` và handshake Socket.io; tự động gỡ ban nếu đã quá `banUntil`; thu hồi phiên ngay lập tức khi Admin ban user (`revokeUserSessionsBefore`).

4. **Vượt rào bắt buộc đổi mật khẩu lần đầu (`mustChangePassword`) + Lỗi `ApiError` (`auth.middleware.js`, `ApiError.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* Kiểm tra bằng `req.originalUrl.includes('/api/auth/logout')` (dễ vượt qua bằng query `?/api/auth/logout`) và truyền `{ code: 'MUST_CHANGE_PASSWORD' }` nhầm vào tham số `stack` của `ApiError`.
   - *Giải pháp:* So khớp chính xác theo `req.baseUrl + req.path`; nâng cấp `ApiError` lưu rõ `code` và `details` và trả về thống nhất từ centralized error handler.

5. **WebSocket (Socket.io) không xác thực — Chiếm phòng thông báo & Crash server (`server/lib/socket.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* Ai cũng có thể kết nối và gửi `socket.emit('join', { role: 'ADMIN', userId })` để nghe trộm đơn hàng mới/cảnh báo kho; gửi `null` gây crash Node; CORS thiếu domain production `shop.minhminh24x.me`.
   - *Giải pháp:* Thêm middleware xác thực `io.use` đọc cookie HttpOnly `access_token`, kiểm tra JWT `HS256` + thu hồi phiên + trạng thái ban, tự động gán room phía server (`user:<id>`, `admin-staff`, `supplier:<id>`), bỏ qua dữ liệu `role`/`userId` từ client, dùng chung `corsConfig.js`.

6. **CORS Regex quá mở + Thiếu bảo vệ CSRF cho cookie `SameSite=None` (`index.js`, `csrf.middleware.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* Regex `tailocshop-*.vercel.app` kèm `credentials: true` cho phép domain Vercel bất kỳ của kẻ tấn công gọi API với cookie nạn nhân; không có lớp kiểm tra nguồn gốc cho mutation request.
   - *Giải pháp:* Dùng danh sách origin cho phép chặt chẽ (`server/lib/corsConfig.js`); bổ sung `csrfOriginProtection` xác minh `Origin`/`Referer` trên mọi request `POST/PUT/PATCH/DELETE` có cookie phiên.

7. **Refresh Token Rotation & Thu hồi phiên (`auth.controller.js`, `cache.js`, `apiClient.js`) [P1 — ĐÃ NÂNG CẤP]**
   - Bổ sung HttpOnly `refresh_token` (7 ngày) xoay vòng tại `POST /api/auth/refresh` có phát hiện tái sử dụng token (replay reuse detection); thu hồi JTI khi đăng xuất và thu hồi toàn bộ phiên cũ khi đổi mật khẩu, đặt lại mật khẩu hoặc bị ban; tích hợp Axios single-flight interceptor tự động làm mới token trên frontend khi gặp `401`.

8. **Rò rỉ `passwordResetToken`, IDOR đánh giá đơn, CSV Formula Injection & Mass Assignment [P1 — ĐÃ SỬA]**
   - Tạo `sanitizeUserResponse()` lọc sạch `passwordHash`, `passwordResetToken`, `passwordResetExpiry`.
   - Chặn IDOR tại `GET /api/order-reviews/orders/:orderId` (chỉ chủ đơn hoặc `ADMIN`/`MANAGER`/`STAFF`).
   - Chống CSV Formula Injection (CWE-1236) bằng `escapeCsvCell()` cho toàn bộ 3 API xuất CSV.
   - Chống Mass Assignment trong `validate.js` (ghi đè `req.body` bằng kết quả đã strip của Zod, tương thích Express 5) và whitelist trường cập nhật trong các service.
   - Escape HTML toàn bộ email (`email.service.js`, `otp.service.js`, `passwordReset.service.js`), chặn URL `javascript:`/`data:` cho ảnh sản phẩm, tắt log SQL query Prisma ở production, giới hạn quyền `/api/stats/dashboard` cho `ADMIN`/`MANAGER`.

---

### 2.2. Toàn vẹn Dữ liệu & Nghiệp vụ Lõi (Core Business Logic)

1. **Sai lệch tồn kho nghiêm trọng ở hệ thống Đa Đơn Vị (`order.service.js`, `supplierSubmission.service.js`) [P0 — ĐÃ SỬA]**
   - *Lỗi hủy đơn:* Khi mua 1 `SHULKER` bị trừ 1.728 `PIECE`, nhưng hủy đơn chỉ cộng lại `1` (làm bốc hơi 1.727 piece). Log kho lúc tạo đơn cũng ghi `-detail.quantity` thay vì `-piecesToDeduct`.
   - *Lỗi nhập hàng Supplier:* Khi Admin duyệt phiếu nhập 2 `SHULKER`, kho chỉ cộng `+2` thay vì `+3.456 PIECE`.
   - *Lỗi trùng `itemId` & Race Condition:* Mua cùng 1 vật phẩm ở 2 đơn vị (`1 STACK` + `10 PIECE`) không cộng dồn khi kiểm tra tồn kho; 2 đơn đồng thời có thể bán âm kho; 2 thao tác hủy/hoàn thành đồng thời có thể hoàn kho 2 lần hoặc cộng VIP 2 lần.
   - *Giải pháp:*
     - Cộng dồn tổng số `PIECE` theo từng `itemId` duy nhất (sắp xếp theo ID để tránh deadlock).
     - Dùng lệnh cập nhật nguyên tử có điều kiện `tx.item.updateMany({ where: { id, isActive: true, stockQuantity: { gte: totalPieces } }, data: { stockQuantity: { decrement: totalPieces } } })`.
     - Chặn mua sản phẩm `isActive: false`; tự retry khi trùng `orderNumber` (P2002).
     - Dùng khóa trạng thái nguyên tử `tx.order.updateMany({ where: { id, status: order.status } })` trong `$transaction` trước khi hoàn kho hoặc cộng điểm VIP (trả `409 Conflict` nếu tranh chấp).
     - Hoàn kho khi hủy đơn và cộng kho khi duyệt phiếu Supplier đều nhân đúng `UNIT_MULTIPLIER[unit]`, ghi `InventoryLog` chính xác theo `PIECE`.
     - Sửa truy vấn `orderDetails` include `item` để email hoàn thành hiển thị đúng tên vật phẩm (trước đó luôn hiển thị `'Vật phẩm'`).

2. **Toàn bộ API Phiếu nhập Supplier bị Crash HTTP 500 (`supplierSubmission.validation.js`, `supplierSubmission.service.js`) [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* Schema validation xuất plain JS object thay vì `z.object(...)` gây lỗi `schema.parse is not a function`; `Decimal` import sai (`pkg.Decimal` thay vì `Prisma.Decimal`); không chặn tự duyệt phiếu của chính mình.
   - *Giải pháp:* Bọc chuẩn `z.object(...)`, sửa `Prisma.Decimal`, thêm chặn tự duyệt (`403`) và khóa nguyên tử `PENDING -> APPROVED`.

3. **Voucher chưa được gắn vào quy trình đặt hàng & Lỗi Enum `FIXED` [P0 — ĐÃ SỬA]**
   - *Nguyên nhân:* `CheckoutPage` hiển thị giảm giá voucher nhưng không gửi `voucherCode` lên `POST /orders`, backend cũng bỏ qua hoàn toàn voucher; `AdminManageVouchers` gửi `FIXED` thay vì `FIXED_COIN` gây 500.
   - *Giải pháp:* Tích hợp kiểm tra & trừ lượt voucher nguyên tử (`usedCount < usageLimit`) ngay trong transaction `createOrder`, lưu đối soát `[Voucher: CODE -X Xu]` vào `order.notes`, đồng bộ `CheckoutPage` gửi `voucherCode` và sửa `AdminManageVouchers` sang `FIXED_COIN` (kèm alias an toàn trên backend).

4. **API Lịch sử Kho thật & Sửa lỗi Thống kê/Danh mục/Seed [P1 — ĐÃ SỬA]**
   - Xây mới hoàn chỉnh `GET /api/inventory/logs` và `POST /api/inventory/adjust` (thay thế hoàn toàn dữ liệu giả hardcode trong `AdminManageInventory.js`).
   - Sửa `category.service.js` chặn vòng lặp danh mục cha-con (`A -> B -> A`) và bổ sung `locale: 'vi'` khi cập nhật slug.
   - Sửa `stats.service.js`: `getSupplierSummary` trả đủ `pendingSubmissions`, `approvedSubmissions`, `rejectedSubmissions` và doanh thu Xu thật `SUM(totalValueCoin)` (trước đây trả tổng số lượng item!); sửa mốc cuối tháng trước `lt: startOfMonth` để không mất dữ liệu ngày cuối tháng.
   - Sửa `export.service.js`: thay cột `item.unit` không tồn tại bằng `baseUnit`, `allowedUnits`, `basePriceCoin`, `basePriceUsd`.
   - Sửa `prisma/seed.js` tương thích hoàn toàn với schema đa đơn vị, seed sẵn `DEFAULT_TIMESLOT_ID`, và tự chặn chạy nhầm trên production.
   - Sửa `backend/update.sh`: bỏ `npx prisma db push --accept-data-loss` nguy hiểm, thay bằng backup `pg_dump` tự động + `npx prisma migrate deploy` + kiểm tra `/api/health`.

---

### 2.3. Frontend UX/UI & Tích hợp End-to-End

| Hạng mục | Lỗi cũ | Đã khắc phục |
|---|---|---|
| **Cổng Nhà cung cấp (Supplier Portal)** | `SupplierProtectedRoute` bỏ qua `children` làm mất toàn bộ `SupplierLayout`; `SupplierCreateSubmission` gọi `/items/public` (404); `SupplierMySubmissions` gọi `/supplier-submissions/my` (400); `SupplierSidebar` dùng icon FontAwesome không load; `AdminSubmissionDetailPage` dùng `react-toastify` bị mất thông báo. | Khôi phục đầy đủ `SupplierLayout`, nối đúng `/items` (hỗ trợ chọn đơn vị theo `allowedUnits`), nối `/supplier-submissions` kèm bộ lọc trạng thái, chuyển icon sang `lucide-react`, đồng bộ `react-hot-toast` & dark theme. |
| **Quản lý Đơn hàng Admin & Staff** | Nút Hủy đơn trên `AdminOrderDetailPage` không hoạt động do truyền sai props cho `CancelOrderModal`; modal gửi mã thô `"petrolimex"` thay vì tiếng Việt; `StaffOrderManagement` không hiện tên nhân viên nhận đơn, không đồng bộ `?status=`, nút Hoàn tất lỗi khi chưa thanh toán; `StaffOrderDetailPage` dùng `window.prompt()`. | Đồng bộ `CancelOrderModal` (hỗ trợ Escape, ARIA, gửi đúng nhãn tiếng Việt), gắn vào cả Admin & Staff; include `staff` trong `GET /orders/admin`; đồng bộ query `?status=`; nút Hoàn tất gọi `confirm-complete` khi chưa thanh toán. |
| **Quản lý User & Ban/Unban** | `GET /api/users` thiếu `isBanned` khiến Admin không thấy tài khoản bị khóa và không thể mở khóa; link đơn hàng ở `AdminCustomerDetailPage` trỏ sai `/admin/order/:id` (404); vòng lặp redirect vô hạn sau đổi mật khẩu (`fetchProfile` không tồn tại). | Trả đủ `isBanned`/`banReason`/`banUntil`; sửa link `/admin/orders/:id`; sửa `authStore` có `fetchProfile` + `partialize` + xóa state cũ khi 401/403 + dọn socket & giỏ hàng khi đăng xuất. |
| **Giỏ hàng, Checkout & Đánh giá** | `CartPage` luôn hiển thị VIP 0%; `cartStore` lỗi TDZ rehydrate, cho thêm item số lượng 0 và vượt tồn kho khi gộp nhiều đơn vị; `CheckoutPage` hiện `Request failed with status code 400`; `OrderReviewModal` chưa được gắn; `formatNumber(1234.5)` ra `"1.234.5"`. | Sửa VIP discount trên `CartPage`, sửa `cartStore` cộng dồn tồn kho theo `PIECE` giữa các đơn vị & chặn ghost item 0, ưu tiên thông báo lỗi backend, gắn `OrderReviewModal` vào `MyOrderDetailPage`, sửa `formatNumber` thành `1.234,5`. |
| **Điều hướng, Trang công khai & Realtime** | `FeaturedItems` & `WishlistPage` tạo link `/items/:slug/undefined`; `HeroSection` luôn hiện `---`; `Footer` chứa link Rickroll; Header mobile không có giỏ hàng/yêu thích; thiếu `<ErrorBoundary>` & trang 404; `socket.js` chưa kết nối ở bất kỳ đâu và lỗi `.replace('/api','')` trên domain `api.*`. | Sửa toàn bộ link sang `baseUnit`, đồng bộ stats trên `HeroSection`, gỡ link Rickroll, bổ sung giỏ hàng + wishlist trên mobile header, thêm `<ErrorBoundary>` & `NotFoundPage`, kết nối Socket.io realtime toast trong `App.js`, sửa `new URL(apiUrl).origin`. |
| **Form đăng ký Staff / Supplier / Partner** | `RegisterStaffPage` sai tên trường `experience`; `RegisterSupplierPage` gọi sai chữ ký `register()` rồi báo thành công giả; `RegisterPartnerPage` bỏ comment API (`TODO`). | Sửa đúng trường `previousExperience`, kết nối cả 3 form về `POST /api/applications` với đúng `type` (`STAFF`, `SUPPLIER`, `PARTNER`). |
| **Quản lý Vật phẩm, Tỷ giá & Xuất CSV** | Cột đơn vị ở `AdminManageItems` & `AdminManageInventory` trống; `AdminManageRates` luôn hiện người sửa `N/A`; `AdminExportData` thiếu `READY_FOR_DELIVERY` và không đọc lỗi Blob. | Hiển thị `allowedUnits`/`baseUnit` & `basePriceCoin`, sửa `updatedBy.inGameName`, bổ sung `READY_FOR_DELIVERY` & đọc JSON lỗi từ Blob. |

---

## 3. TÀI LIỆU KỸ THUẬT ĐÃ TẠO & ĐỒNG BỘ

Toàn bộ tài liệu đã được tạo/cập nhật khớp 100% với mã nguồn thực tế:
- `README.md` — Hướng dẫn cài đặt, chạy test và tổng quan dự án chính xác.
- `CHANGELOG.md` — Lịch sử thay đổi chi tiết bản `2.0.0-hardening`.
- `docs/SYSTEM_ARCHITECTURE.md` — Sơ đồ kiến trúc thực tế Backend/Frontend/Socket.io.
- `docs/DATABASE_ARCHITECTURE.md` — Mô hình dữ liệu, cơ chế concurrency và hướng dẫn chuẩn hóa migration.
- `docs/API_DOCUMENTATION.md` — Đặc tả đầy đủ các nhóm endpoint & hợp đồng lỗi.
- `docs/BUSINESS_LOGIC_MAP.md` — Quy tắc đa đơn vị, vòng đời đơn hàng, ma trận RBAC và ma trận tính năng.
- `docs/SECURITY_AUDIT.md` — Báo cáo lỗ hổng bảo mật, kết quả `npm audit` và danh mục xoay vòng secret.
- `docs/ROADMAP_DECISIONS_TESTING.md` — Quyết định kiến trúc, nợ kỹ thuật còn lại, hướng dẫn chạy test và lộ trình tiếp theo.

---

## 4. CÁC HẠNG MỤC CÒN TỒN ĐỌNG / CẦN QUYẾT ĐỊNH TỪ CHỦ DỰ ÁN

Các hạng mục dưới đây không tự ý thực hiện vì liên quan tới hạ tầng production, lịch sử Git, hoặc cần mở rộng schema DB có kiểm soát:

1. **Xoay vòng toàn bộ thông tin bí mật đã lộ & xóa `backend/.env.production` khỏi Git tracking** (mục 1 ở trên).
2. **Chuẩn hóa lịch sử Prisma Migrations trên DB production:** Thư mục `backend/prisma/migrations/` hiện có 2 file init DDL trùng lặp và thiếu migration cho các bảng thêm sau bằng `db push`. Cần sao lưu `pg_dump` và baseline lại bằng `prisma migrate resolve` trong khung bảo trì.
3. **Vá lỗ hổng dependency (`npm audit`):**
   - *Backend:* Chạy `npm audit fix` (không dùng `--force`) để vá lỗ hổng Critical trên `proxy-addr` và các gói transitive mức High. Các bản major (`prisma@8`, `zod@4`, `nodemailer@11`) nên nâng cấp trong một nhánh riêng có kiểm thử tích hợp với PostgreSQL.
   - *Frontend:* 78 cảnh báo `npm audit` chủ yếu đến từ `react-scripts@5.0.1` (CRA đã ngừng bảo trì). Khuyến nghị di trú bundler sang **Vite** ở sprint kế tiếp.
4. **Tính năng mở rộng (P2):**
   - Bổ sung API `POST /api/contact` cho trang Liên hệ (`ContactPage`).
   - Xây trang giao diện duyệt đánh giá sản phẩm cho Admin (backend `/api/reviews/admin` đã sẵn sàng).
   - Tự động tạo tài khoản + gửi email mật khẩu tạm khi Admin duyệt đơn `Application` (`STAFF`/`SUPPLIER`).
   - Mở rộng schema DB trong kỳ migration tới: cột `voucherId`/`voucherDiscountAmountCoin` riêng trên `Order`, bảng `VoucherUsage` giới hạn lượt dùng theo từng khách hàng, cột `maxOrders` cho `DeliveryTimeSlot`, và mở rộng `PendingOTP.otp` lên `VarChar(64)` để lưu hash SHA-256.
   - Tối ưu bundle frontend bằng `React.lazy()` code splitting (hiện bundle chính ~231 kB gzip) và gom batch kiểm tra `WishlistButton` trên danh sách sản phẩm.
