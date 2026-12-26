# API DOCUMENTATION — TaiLocShop

> Base URL: `/api` | Auth: HttpOnly cookies `access_token` (30m) + `refresh_token` (7d) | Correlation Header: `X-Request-Id`

## Standard Error Response
```json
{
  "status": "fail | error",
  "message": "Human-readable Vietnamese message",
  "code": "OPTIONAL_MACHINE_CODE (e.g. MUST_CHANGE_PASSWORD, ACCOUNT_BANNED, TOKEN_EXPIRED)",
  "requestId": "uuid"
}
```

## 1. Health & System
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| `GET` | `/api` | Public | API welcome check |
| `GET` | `/api/health` | Public | Health + PostgreSQL `SELECT 1` connectivity check (`200 ok` / `503 degraded`) |

## 2. Authentication (`/api/auth`)
| Method | Endpoint | Auth / Rate Limit | Description |
|---|---|---|---|
| `POST` | `/api/auth/send-otp` | Public (`otpLimiter` 10/15m) | Sends 6-digit CSPRNG OTP to email (`{ email, inGameName }`) |
| `POST` | `/api/auth/verify-otp` | Public (`otpLimiter` 10/15m) | Verifies OTP (max 5 failed attempts before invalidation) |
| `POST` | `/api/auth/register` | Public (`authLimiter`) | Registers `CUSTOMER`; requires verified OTP + strong password |
| `POST` | `/api/auth/login` | Public (`authLimiter` + `slowDown`) | Verifies credentials, checks active ban, sets HttpOnly `access_token` + `refresh_token` |
| `POST` | `/api/auth/refresh` | `refresh_token` cookie | Rotates refresh token (with replay reuse detection) & reissues `access_token` |
| `POST` | `/api/auth/logout` | Cookie optional | Revokes JWT JTIs & clears cookies |
| `POST` | `/api/auth/forgot-password` | Public (`passwordResetLimiter` 5/h) | Sends hashed reset link (non-enumerating response) |
| `POST` | `/api/auth/verify-reset-token` | Public (`passwordResetLimiter`) | Verifies reset token validity |
| `POST` | `/api/auth/reset-password` | Public (`passwordResetLimiter`) | Resets password (strong policy) & revokes prior sessions |

## 3. Users (`/api/users`)
| Method | Endpoint | Roles | Description |
|---|---|---|---|
| `GET` | `/api/users/profile` | Authenticated | Current profile + VIP level + next VIP level |
| `PUT` | `/api/users/change-password` | Authenticated | Changes password, clears `mustChangePassword` & revokes older sessions |
| `GET` | `/api/users` | `ADMIN`, `MANAGER` | Paginated users (`page`, `limit`, `roles`, `search`) including `isBanned`, `banReason`, `banUntil` |
| `POST` | `/api/users` | `ADMIN` | Creates `STAFF` / `SUPPLIER` / `MANAGER` with strong temp password emailed |
| `GET` | `/api/users/:userId` | `ADMIN`, `MANAGER` | User detail + recent orders/submissions/handled orders (tokens stripped) |
| `PUT` | `/api/users/:userId/ban` | `ADMIN` | Bans/unbans user (blocks banning `ADMIN`) + revokes sessions immediately |

## 4. Catalog (`/api/categories`, `/api/items`, `/api/rates`, `/api/vip-levels`)
| Method | Endpoint | Roles | Description |
|---|---|---|---|
| `GET` | `/api/categories` / `/:slug` | Public | Category list / detail |
| `POST/PATCH/DELETE` | `/api/categories` (`/:id`) | `ADMIN` | Category CRUD (blocks circular parent cycles) |
| `GET` | `/api/items`, `/featured`, `/:slug` | Public | Active items enriched with `pricesPerUnit` (`page`, `limit`, `categoryId`, `search`, `sortBy`) |
| `GET` | `/api/items/admin/all` | `ADMIN` | All items including inactive, enriched with `pricesPerUnit` |
| `POST/PATCH/DELETE` | `/api/items` (`/:id`) | `ADMIN` | Multi-unit item CRUD (enforces `baseUnit ∈ allowedUnits` and safe `http(s)` image URL) |
| `GET` | `/api/rates/:rateType` | Public | Exchange rate (e.g., `XU_TO_USD`) |
| `GET/PATCH` | `/api/rates` (`/:rateType`) | `ADMIN` | List & update exchange rates |
| `GET` | `/api/vip-levels/public` | Public | Public VIP tier list |
| `GET/POST/PATCH/DELETE` | `/api/vip-levels` (`/:level`) | `ADMIN` | VIP tier CRUD (blocks deleting VIP 0 or tiers with users) |

## 5. Orders & Delivery Slots (`/api/orders`, `/api/delivery-time-slots`)
| Method | Endpoint | Roles | Description |
|---|---|---|---|
| `GET` | `/api/delivery-time-slots/active` | Public | Active customer delivery slots |
| `GET/POST/PATCH/DELETE` | `/api/delivery-time-slots` (`/:id`) | `ADMIN` | Slot CRUD (`startTime < endTime`, blocks deleting default or in-use slots) |
| `POST` | `/api/orders` | Authenticated | Creates order (`inGameName`, `deliveryTimeSlotId`, `preferredCurrency`, `voucherCode?`, `notes?`, `items[]`); atomic stock & voucher deduction |
| `GET` | `/api/orders/my-orders` (`/:id`) | Authenticated | Own orders & order detail (with `staff`, `review`, `orderDetails`) |
| `GET` | `/api/orders/admin` (`/:id`) | `ADMIN`, `MANAGER`, `STAFF` | Paginated orders with `customer` & `staff` relations (`page`, `limit`, `status`, `paymentStatus`, `search`, `fromDate`, `toDate`) |
| `PATCH` | `/api/orders/admin/:id` | `ADMIN`, `MANAGER`, `STAFF` | State-machine validated status/payment update; full multi-unit PIECE stock restore on `CANCELLED`; VIP credit on `COMPLETED` |
| `POST` | `/api/orders/admin/:id/advance` | `ADMIN`, `MANAGER`, `STAFF` | Advances `PENDING -> PREPARING -> READY_FOR_DELIVERY -> COMPLETED` |
| `POST` | `/api/orders/admin/:id/confirm-complete` | `ADMIN`, `MANAGER`, `STAFF` | Marks `PAID` + `COMPLETED` atomically |

## 6. Inventory & Supplier Portal (`/api/inventory`, `/api/supplier-submissions`)
| Method | Endpoint | Roles | Description |
|---|---|---|---|
| `GET` | `/api/inventory/logs` | `ADMIN`, `MANAGER` | Paginated real `InventoryLog` history (`itemId`, `reason`, `page`, `limit`) |
| `POST` | `/api/inventory/adjust` | `ADMIN`, `MANAGER` | Atomic manual stock adjustment (`itemId`, `quantityChange`, `unit`, `notes`) |
| `POST` | `/api/supplier-submissions` | `SUPPLIER` | Create stock intake submission (`details[]`, `supplierNotes`) |
| `GET` | `/api/supplier-submissions` (`/my`, `/:submissionId`) | `ADMIN`, `MANAGER`, `STAFF`, `SUPPLIER` | List/detail (strictly scoped to own submissions for `SUPPLIER`) |
| `PUT` | `/api/supplier-submissions/:submissionId/approve` | `ADMIN`, `MANAGER`, `STAFF` | Approves submission (blocks self-approval), adds `quantity * UNIT_MULTIPLIER[unit]` PIECEs to stock |
| `PUT` | `/api/supplier-submissions/:submissionId/reject` | `ADMIN`, `MANAGER`, `STAFF` | Rejects pending submission atomically |

## 7. Engagement, Vouchers, Stats, Applications & Export
| Method | Endpoint | Roles | Description |
|---|---|---|---|
| `POST` | `/api/vouchers/validate` | Authenticated | Validates voucher code against COIN subtotal |
| `GET/POST/PATCH/DELETE` | `/api/vouchers` (`/:voucherId`) | `ADMIN` | Voucher CRUD (`PERCENTAGE` / `FIXED_COIN`) |
| `GET/POST/DELETE` | `/api/wishlist` (`/toggle`, `/check/:itemId`, `/:itemId`) | Authenticated | User-scoped wishlist |
| `GET` | `/api/reviews/item/:itemId` | Public | Approved product reviews + average rating |
| `POST/PATCH/DELETE` | `/api/reviews` (`/:reviewId`) | Authenticated | Verified-purchase product reviews (owner-scoped edit/delete) |
| `GET/PATCH/DELETE` | `/api/reviews/admin` (`/:reviewId/approve`) | `ADMIN` | Product review moderation |
| `POST/GET` | `/api/order-reviews/orders/:orderId` | Owner or `ADMIN`/`MANAGER`/`STAFF` | 3-category order review (`productRating`, `serviceRating`, `staffRating`) with IDOR protection |
| `GET` | `/api/order-reviews` (`/stats`) | `ADMIN`, `MANAGER`, `STAFF` | Order reviews list & staff rating analytics |
| `GET` | `/api/stats/public` | Public | Public KPI counts (cached 60s) |
| `GET` | `/api/stats/dashboard` | `ADMIN`, `MANAGER` | Shop-wide revenue, orders, customer & inventory KPIs (cached 30s) |
| `GET` | `/api/stats/recent-orders`, `/low-stock`, `/staff-summary` | `ADMIN`, `MANAGER`, `STAFF` | Operational queues & staff summary |
| `GET` | `/api/stats/supplier-summary` | `SUPPLIER`, `MANAGER`, `ADMIN` | Supplier status counts + real Coin earnings (`SUM(totalValueCoin)`) |
| `POST` | `/api/applications` | Public | Submit `STAFF` / `SUPPLIER` / `PARTNER` application |
| `GET/PUT` | `/api/applications` (`/:id`, `/:id/status`) | `ADMIN` | Review & approve/reject applications atomically |
| `GET` | `/api/export/orders`, `/inventory`, `/customers` | `ADMIN` | Formula-injection-safe UTF-8 CSV downloads |
