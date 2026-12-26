# CHANGELOG — TaiLocShop

## [2.0.0-hardening] - 2026-12-26

### Security (P0 / P1)
- Scrubbed hardcoded VPS password, Render `DATABASE_URL`, VPS DB password, and Gmail App Password from `backend/DEPLOY_VPS.md` and `backend/quick-deploy.sh`; updated `.gitignore` to exclude `backend/.env.production`.
- Enabled `app.set('trust proxy', 1)` and removed spoofable `CF-Connecting-IP`/`X-Forwarded-For` rate-limit bypass & substring whitelist.
- Enforced email OTP verification and strong password policy in `POST /api/auth/register`; upgraded OTP generation to `crypto.randomInt` + `crypto.timingSafeEqual` + 5-attempt lockout + `otpLimiter`.
- Implemented rotating HttpOnly `refresh_token` (`POST /api/auth/refresh`) with replay reuse detection and JTI/user session revocation on logout, password change, password reset, and user ban.
- Enforced active ban checks in `protect` middleware and authenticated Socket.io v4 cookie handshake with server-enforced rooms (eliminating anonymous room hijacking and null-dereference server crash).
- Added `csrfOriginProtection` middleware and tightened CORS allowlist (removed open `tailocshop-*.vercel.app` regex).
- Fixed `mustChangePassword` query-string bypass and `ApiError` metadata propagation (`code`, `details`).
- Eliminated `passwordResetToken`/`passwordResetExpiry` leakage via `sanitizeUserResponse`, masked sensitive dev request logs, and disabled production Prisma SQL query logging.
- Fixed IDOR on `GET /api/order-reviews/orders/:orderId`.
- Mitigated CSV Formula Injection (CWE-1236) across all CSV export endpoints via `escapeCsvCell`.
- Fixed mass assignment by writing stripped Zod `req.body` in `validate.js` and whitelisting Prisma update fields.
- Escaped HTML in all transactional email templates and blocked `javascript:`/`data:` thumbnail URLs.
- Restricted `/api/stats/dashboard` to `ADMIN` and `MANAGER`.

### Data Integrity & Core Business Logic (P0 / P1)
- Fixed critical multi-unit stock corruption: cancelling orders now restores `quantity * UNIT_MULTIPLIER[unitAtPurchase]` PIECEs (instead of raw quantity) and approving supplier submissions increments `quantity * UNIT_MULTIPLIER[unit]` PIECEs.
- Fixed `supplierSubmission.validation.js` plain-object crash (`schema.parse is not a function` -> 500) across all 4 supplier submission endpoints.
- Added atomic concurrency-safe stock deduction (`updateMany` with `stockQuantity >= totalPieces`), duplicate `itemId` aggregation, inactive-item rejection, and `orderNumber` collision retries in `orderService.createOrder`.
- Wired atomic voucher validation & redemption (`usedCount < usageLimit`) end-to-end across `CheckoutPage` and `orderService.createOrder`.
- Added concurrency-safe conditional status claim locks (`409 Conflict` on race), strict state transition enforcement, `PAID -> UNPAID` downgrade protection, and item-name population for completion emails in `orderService.updateOrderAdmin`.
- Added self-approval guard on supplier submissions and circular parent-cycle prevention on categories.
- Added real `GET /api/inventory/logs` & `POST /api/inventory/adjust` endpoints replacing hardcoded frontend mock data.
- Fixed `adminGetUsers` omitting `isBanned`, `statsService.getSupplierSummary` returning item count instead of Coin earnings, `statsService.getDashboardStats` dropping last day of prior month, `exportInventoryCSV` referencing removed `item.unit`, and broken `prisma/seed.js`.

### Frontend UX, Integration & Reliability
- Added single-flight 401 refresh-token retry and `ACCOUNT_BANNED` / `MUST_CHANGE_PASSWORD` interceptors in `apiClient.js`.
- Fixed `authStore` stale session persistence, `partialize` flags, logout cleanup (socket + cart), and `ChangePasswordPage` infinite redirect loop.
- Fixed `cartStore` TDZ rehydration crash, 0-quantity ghost items, and cross-unit PIECE stock capping.
- Fixed `SupplierProtectedRoute` bypassing `SupplierLayout`, `SupplierCreateSubmission` (`/items/public` -> `/items`), `SupplierMySubmissions` (`/supplier-submissions/my` -> `/supplier-submissions`), and `SupplierSidebar` missing FontAwesome icons.
- Fixed `AdminOrderDetailPage` broken Cancel button (`CancelOrderModal` props + Vietnamese label), `StaffOrderDetailPage` prompt modal, `StaffOrderManagement` URL filter sync & unpaid completion, `AdminManageVouchers` `FIXED` -> `FIXED_COIN` enum crash, `AdminManageInventory` real logs, `AdminManageItems` unit column, `AdminManageRates` updater name, `AdminCustomerDetailPage` broken order link & supplier count, `AdminSubmissionDetailPage` silent `react-toastify` replacement, and `AdminExportData` filters & blob error parsing.
- Fixed `CartPage` VIP discount (always 0%), `ItemDetailPage` unit reset, `MyOrderDetailPage` wired `OrderReviewModal`, `WishlistPage` & `FeaturedItems` `/undefined` links, `HeroSection` public stats keys, `Header` mobile cart/wishlist & `totalItems` badge, `Footer` Rickroll links, `formatNumber` decimal separator, `RegisterStaffPage`/`RegisterSupplierPage`/`RegisterPartnerPage` application submissions, `<ErrorBoundary>`, `<NotFoundPage />`, and `<html lang="vi">`.

### Testing & DevOps
- Added 35 real backend automated tests (`npm test` via Node 22 `node --test`) and 4 frontend unit tests (`npm test -- --watchAll=false`) — all passing.
- Replaced destructive `npx prisma db push --accept-data-loss` in `backend/update.sh` with pre-migration `pg_dump` backup + `npx prisma migrate deploy` + `/api/health` check.
