# BUSINESS LOGIC MAP & FEATURE MATRIX — TaiLocShop

> Verified end-to-end against actual source code & automated tests on 2026-12-26.

## 1. Core Domain Rules

### 1.1 Multi-Unit Minecraft Inventory System
- **Canonical Storage Unit**: `Item.stockQuantity` and `InventoryLog.quantityChange` are ALWAYS stored in `PIECE`.
- **Conversion Multipliers (`unitConstants.js`)**:
  - `PIECE = 1`
  - `STACK = 64`
  - `SHULKER = 1728` (`64 × 27`)
- **Invariants**:
  - Every item defines `allowedUnits` (subset of `[PIECE, STACK, SHULKER]`) and `baseUnit ∈ allowedUnits`.
  - Unit price = `round2(basePrice * (UNIT_MULTIPLIER[targetUnit] / UNIT_MULTIPLIER[baseUnit]))`.
  - Order creation deducts `sum(quantity * UNIT_MULTIPLIER[unitAtPurchase])` per unique `itemId` atomically.
  - Order cancellation restores `sum(quantity * UNIT_MULTIPLIER[unitAtPurchase])` per unique `itemId` atomically.
  - Supplier submission approval adds `sum(quantity * UNIT_MULTIPLIER[unit])` per unique `itemId` atomically.

### 1.2 Order Lifecycle & State Machine
```
PENDING ──► PREPARING ──► READY_FOR_DELIVERY ──► COMPLETED (requires paymentStatus = PAID)
   │            │                  │
   └────────────┴──────────────────┴──► CANCELLED (restores full PIECE stock + InventoryLog)
```
- `COMPLETED` and `CANCELLED` are terminal states; mutations are rejected.
- `paymentStatus` cannot transition backwards from `PAID` to `UNPAID`.
- Fast-complete (`POST /api/orders/admin/:id/confirm-complete`) is allowed from `PREPARING` / `READY_FOR_DELIVERY` and atomically sets `PAID` + `COMPLETED` + `staffUserId` (if unassigned).
- **Staff Ownership**: Once a staff claims an order (`PREPARING`), only that staff or `ADMIN`/`MANAGER` may modify it.

### 1.3 Payment & Currency Model (Actual Implementation)
- **Important Fact**: TaiLocShop does **not** hold a custodial on-site Coin wallet balance on `User` and does **not** integrate an automated USD payment gateway (Stripe/PayPal).
- **Actual Workflow**:
  - Customers place orders selecting `preferredCurrency` (`COIN` or `USD`), and pay in-game (Xu) or via external donation confirmation during delivery (`READY_FOR_DELIVERY`), which Staff/Admin manually confirms (`paymentStatus = PAID`) before completing the order.
  - **VIP Discount**: Applied exclusively to `subTotalCoin` (`vipDiscountAmountCoin = round2(subTotalCoin * discountPercent / 100)`).
  - **Voucher Discount**: Applied to `subTotalCoin` after VIP discount, capped at `maxDiscount` and remaining Coin total. Final Coin total = `Math.ceil(max(0, subTotalCoin - vipDiscount - voucherDiscount))`.
  - **VIP Spend Accumulation**: Credited ONLY when an order transitions to `COMPLETED` (`PAID`): `totalSpentCoin += totalAmountCoin + Math.floor(totalAmountUsd / XU_TO_USD_rate)`, then `vipLevelInt` is recalculated against `vip_levels`.

### 1.4 RBAC Permission Matrix
| Capability | ADMIN | MANAGER | STAFF | SUPPLIER | CUSTOMER |
|---|:---:|:---:|:---:|:---:|:---:|
| Public Catalog / Cart / Checkout | ✓ | ✓ | ✓ | ✓ | ✓ |
| Own Orders / Wishlist / Reviews | ✓ | ✓ | ✓ | ✓ | ✓ |
| Handle Orders (Advance / Confirm / Cancel) | ✓ (all) | ✓ (all) | ✓ (own/unclaimed) | ✗ | ✗ |
| Shop Revenue Dashboard (`/stats/dashboard`) | ✓ | ✓ | ✗ | ✗ | ✗ |
| Staff Summary & Order Reviews Analytics | ✓ | ✓ | ✓ | ✗ | ✗ |
| Inventory Logs & Manual Stock Adjust | ✓ | ✓ | ✗ | ✗ | ✗ |
| Create Supplier Submissions | ✗ | ✗ | ✗ | ✓ | ✗ |
| View/Approve/Reject Submissions | ✓ | ✓ | ✓ | View own only | ✗ |
| Manage Catalog / Rates / VIP / Vouchers / Users / Export / Applications | ✓ | View Users | ✗ | ✗ | ✗ |

## 2. Feature Verification Matrix

| Feature | Status | Verification Notes |
|---|---|---|
| Registration with Email OTP & Strong Password | **IMPLEMENTED** | OTP verified & cleared on register; 5-attempt lockout; CSPRNG OTP; strong password enforced FE+BE. (Live SMTP delivery depends on valid `.env` credentials.) |
| Login, Refresh Token Rotation, Logout Revocation | **IMPLEMENTED** | HttpOnly cookies (`access_token` 30m + `refresh_token` 7d), JTI/user session revocation, Axios 401 single-flight auto-refresh. |
| Forced First-Login Password Change | **IMPLEMENTED** | Path-safe check (query-spoof immune), `code: MUST_CHANGE_PASSWORD`, fixed infinite redirect loop in `ChangePasswordPage`. |
| User Ban / Unban Enforcement | **IMPLEMENTED** | Enforced on every `protect` & Socket.io request; sessions revoked immediately; `GET /api/users` now returns `isBanned` so Admin can unban. |
| Multi-Unit Catalog & Category Tree | **IMPLEMENTED** | Circular parent cycle guard; `baseUnit ∈ allowedUnits` invariant; `pricesPerUnit` enriched; safe thumbnail URL check. |
| Cart & Multi-Unit Checkout + Vouchers | **IMPLEMENTED** | Cross-unit stock cap in cart & backend; duplicate itemId aggregation; atomic stock & voucher redemption; consistent FE/BE rounding. |
| Order Lifecycle, Stock Restore & VIP Upgrade | **IMPLEMENTED** | Atomic claim locks prevent double-cancel/double-VIP; full PIECE restore on cancel; accurate email item names. |
| Inventory Logs & Manual Adjustment | **IMPLEMENTED** | Real `GET /api/inventory/logs` + `POST /api/inventory/adjust` replacing hardcoded mock data. |
| Supplier Portal & Submissions E2E | **IMPLEMENTED** | Fixed broken Zod wrapper (500), fixed `SupplierProtectedRoute` layout bypass, fixed `/items` & `/supplier-submissions` endpoints, fixed multi-unit PIECE intake & real Coin earnings stats. |
| Order Reviews (3-Category Rating) | **IMPLEMENTED** | Wired `OrderReviewModal` in `MyOrderDetailPage`; fixed IDOR on `GET /order-reviews/orders/:orderId`. |
| Product Reviews & Wishlist | **PARTIAL** | Customer create/view works; Admin product review moderation UI page still pending (backend API exists). |
| CSV Exports (Orders, Inventory, Customers) | **IMPLEMENTED** | Formula-injection protected (`escapeCsvCell`); fixed multi-unit inventory columns & `READY_FOR_DELIVERY` filter. |
| Staff / Supplier / Partner Applications | **PARTIAL** | All 3 forms now submit cleanly to `POST /api/applications`; Admin approve/reject updates status atomically, but auto-provisioning user account on approval is not yet automated. |
| Real-Time Notifications (Socket.io) | **IMPLEMENTED** | Authenticated cookie handshake, server-enforced rooms, wired in `App.js` with logout cleanup. |
| Contact Form (`POST /api/contact`) | **MISSING** | Backend has no `/api/contact` endpoint yet (documented in `TECHNICAL_DEBT.md`). |
