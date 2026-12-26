# DATABASE ARCHITECTURE — TaiLocShop

> Verified against `backend/prisma/schema.prisma` and `backend/prisma/migrations/` on 2026-12-26.

## 1. Engine & ORM
- **Database**: PostgreSQL
- **ORM**: Prisma v6.19.0 (`backend/prisma/schema.prisma`)
- **Primary Keys**: UUID (`@db.Uuid`) across all models except `VipLevel` (`level Int @id`).
- **Monetary Precision**: PostgreSQL `DECIMAL(12, 2)` for prices/totals/VIP thresholds; `DECIMAL(15, 2)` for exchange rates; `INT` for `stockQuantity` (stored strictly in base `PIECE` units).

## 2. Entity Relationship Summary

| Domain | Model | Table | Key Columns & Relationships |
|---|---|---|---|
| **Auth & Users** | `VipLevel` | `vip_levels` | `level` (PK), `name`, `coinThreshold`, `discountPercent`; 1:N `User`. |
| | `User` | `users` | `id`, `email` (unique), `inGameName` (unique), `passwordHash`, `role` (`ADMIN\|MANAGER\|STAFF\|SUPPLIER\|CUSTOMER`), `totalSpentCoin`, `mustChangePassword`, `vipLevelInt` -> `VipLevel`, `isBanned`, `banReason`, `banUntil`, `passwordResetToken` (SHA-256), `passwordResetExpiry`. |
| | `PendingOTP` | `pending_otps` | `email` (unique), `otp` (`VarChar(10)`), `type`, `verified`, `expiresAt`. |
| | `Application` | `applications` | `type` (`STAFF\|SUPPLIER\|PARTNER`), `status` (`PENDING\|APPROVED\|REJECTED`), `email`, `inGameName`, `discord`, `formData` (`Json`), `reviewedBy`, `reviewedAt`, `rejectReason`. |
| **Catalog** | `Category` | `categories` | Self-referencing tree (`parentId` -> `Category`, `onDelete: SetNull`), `slug` (unique). Circular references prevented at service layer. |
| | `Item` | `items` | `categoryId` -> `Category`, `slug` (unique), `allowedUnits` (`String[]`), `baseUnit` (`PIECE\|STACK\|SHULKER`), `basePriceCoin`, `basePriceUsd`, legacy `priceCoin`/`priceUsd` (kept synced for compatibility), `stockQuantity` (always in `PIECE`), `isActive`. |
| | `CurrencyExchangeRate` | `currency_exchange_rates` | `rateType` (unique, e.g. `XU_TO_USD`), `rate`, `updatedById` -> `User`. |
| **Orders** | `DeliveryTimeSlot` | `delivery_time_slots` | `displayText`, `dayOfWeek` (`0..6`), `startTime`, `endTime`, `isActive`. Includes system default slot `00000000-0000-0000-0000-000000000000`. |
| | `Order` | `orders` | `orderNumber` (unique `YYMMDDxxxx`), `customerUserId`, `staffUserId`, `deliveryTimeSlotId` (`onDelete: Restrict`), `status` (`PENDING\|PREPARING\|READY_FOR_DELIVERY\|COMPLETED\|CANCELLED`), `paymentStatus` (`UNPAID\|PAID`), separated COIN & USD totals (`subTotalCoin`, `vipDiscountAmountCoin`, `totalAmountCoin`, `subTotalUsd`, `totalAmountUsd`), `notes` (includes `[Voucher: CODE -X Xu]` audit tag), timeline timestamps (`pendingAt`..`cancelledAt`), `cancelReason`. |
| | `OrderDetail` | `order_details` | `orderId` (`Cascade`), `itemId` (`Restrict`), `quantity`, `unitAtPurchase`, `currencyAtPurchase`, `priceAtPurchase`, `totalLineAmount`. |
| **Inventory & Supply** | `InventoryLog` | `inventory_logs` | `itemId`, `userId`, `orderId?`, `quantityChange` (always in `PIECE`s), `newStockQuantity`, `reason` (`SUPPLIER_SUBMISSION_APPROVED\|ORDER_FULFILLED\|ADMIN_ADJUSTMENT`), `notes`. |
| | `SupplierSubmission` | `supplier_submissions` | `supplierUserId`, `approvedByUserId`, `status` (`PENDING\|APPROVED\|REJECTED`), `totalValueCoin`, `supplierNotes`, `adminNotes`. |
| | `SupplierSubmissionDetail` | `supplier_submission_details` | `submissionId` (`Cascade`), `itemId` (`Restrict`), `quantity`, `unit`, `suggestedPricePerUnitCoin`, `finalPricePerUnitCoin`. |
| **Engagement** | `Wishlist` | `wishlists` | Unique `(userId, itemId)`. |
| | `Review` | `reviews` | Product review, unique `(userId, itemId)`, verified purchase enforced in service, `isApproved`. |
| | `OrderReview` | `order_reviews` | Unique `orderId`, `productRating`, `serviceRating`, `staffRating` (1..5), `comment`. |
| | `Voucher` | `vouchers` | `code` (unique), `discountType` (`PERCENTAGE\|FIXED_COIN`), `discountValue`, `minOrderValue`, `maxDiscount`, `usageLimit`, `usedCount`, `isActive`, `startDate`, `endDate`. |

## 3. Concurrency & Transaction Controls
- **Order Creation (`order.service.js`)**: Executes inside `prisma.$transaction`. Aggregates total `PIECE` deductions across duplicate `itemId` lines, sorts `itemId`s ascending to prevent deadlocks, and uses atomic `tx.item.updateMany({ where: { id, isActive: true, stockQuantity: { gte: totalPieces } }, data: { stockQuantity: { decrement: totalPieces } } })`.
- **Voucher Redemption**: Uses atomic `tx.voucher.updateMany({ where: { id, isActive: true, usedCount: { lt: usageLimit } }, data: { usedCount: { increment: 1 } } })`.
- **Order Cancellation / Completion**: Atomically claims the row via `tx.order.updateMany({ where: { id, status: expectedStatus }, data })` inside `$transaction` BEFORE restoring `PIECE` stock or incrementing VIP `totalSpentCoin`.
- **Supplier Approval**: Atomically claims `PENDING -> APPROVED` via `tx.supplierSubmission.updateMany({ where: { id, status: 'PENDING' } })` BEFORE incrementing `Item.stockQuantity` by `quantity * UNIT_MULTIPLIER[unit]`.

## 4. Known Migration History Drift (Documented Blocker)
The existing `backend/prisma/migrations/` folder contains legacy drift created by earlier `prisma db push` workflows:
1. Both `20251109180613_fix_order_number_column` and `20251114091447_init` include duplicate `CREATE TYPE`/`CREATE TABLE` DDL.
2. Models added via `db push` (`Application`, `Wishlist`, `Review`, `Voucher`, `PendingOTP`, `OrderReview`, `UserRole.MANAGER`, ban/reset/timeline columns) do not have historical SQL migration files.
3. **Recommended Production Remediation**: Baseline the live PostgreSQL database cleanly using `prisma migrate diff` + `prisma migrate resolve --applied` during a scheduled maintenance window after taking a verified `pg_dump` backup. Do NOT run `prisma db push --accept-data-loss` in production.

## 5. Future Recommended Additive Schema Enhancements
When a migration window is scheduled:
- Add explicit `voucherId`, `voucherCode`, `voucherDiscountAmountCoin` columns to `orders` and a `voucher_usages` table for per-customer voucher limits.
- Add `maxOrders` capacity column to `delivery_time_slots`.
- Add indexes on `orders(created_at)`, `orders(staff_user_id)`, `orders(completed_at)`, and `items(is_active, stock_quantity)`.
- Widen `pending_otps.otp` to `VarChar(64)` to allow storing SHA-256 OTP hashes in DB.
- Add PostgreSQL `CHECK (stock_quantity >= 0)` constraint on `items`.
