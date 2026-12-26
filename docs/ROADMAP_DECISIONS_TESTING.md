# TECHNICAL DEBT, DECISIONS, ROADMAP & TESTING

## 1. Key Engineering Decisions (`DECISIONS`)
1. **Backward-Compatible Voucher Integration Without Destructive DB Changes**: Wired atomic voucher redemption (`usedCount < usageLimit`) directly into `orderService.createOrder` and recorded `[Voucher: CODE -X Xu]` inside `Order.notes` so production databases work immediately without crashing on unmigrated columns. Additive schema columns are planned for the next migration window.
2. **In-Memory Session Revocation & OTP Attempt Lockout (`cache.js`)**: Implemented JTI blacklisting, `revokedBefore(userId)`, and 5-attempt OTP lockout in single-node memory cache (matching current single-instance PM2 VPS architecture). When scaling horizontally to multiple instances, swap `cache.js` backing store to Redis.
3. **Express 5 Compatibility in `validate.js`**: Express 5 defines `req.query` as a read-only getter; `validate.js` writes stripped Zod output back to `req.body` (eliminating mass assignment) and stores parsed query/params on `req.validatedQuery` / `req.validatedParams`.
4. **Native Node 22 Test Runner (`node --test`) for Backend**: Added zero-dependency, fast (~3s) automated test suites covering real security middleware, HTTP integration, and mocked Prisma transactions so CI/local testing works without requiring a live PostgreSQL instance or uninstalled Jest binaries.
5. **Preserved Tech Stack**: Retained Express 5, Prisma 6, React 18, Zustand 5, Tailwind CSS 3, and Socket.io v4 per incremental modernization principles.

## 2. Remaining Technical Debt & Known Limitations
| Priority | Area | Description |
|---|---|---|
| **P1** | Git History & Secret Rotation | `backend/.env.production` is still tracked in Git index (`git rm --cached` + secret rotation + git history scrub required by repo owner). |
| **P1** | Prisma Migration Baseline | Legacy `backend/prisma/migrations/` has duplicate init DDL and missing migrations for newer tables; needs clean baseline on production DB. |
| **P1** | Dependency Patching | Run `npm audit fix` in `backend/` (resolves critical `proxy-addr` & high transitive advisories) and plan Vite migration in `frontend/` to retire `react-scripts@5.0.1`. |
| **P2** | Missing Secondary UI/API | (1) `POST /api/contact` backend endpoint for `ContactPage`; (2) Admin Product Review Moderation UI page; (3) Auto-creating `STAFF`/`SUPPLIER` user account + email upon approving an `Application`; (4) Per-user voucher usage tracking table (`VoucherUsage`); (5) Delivery slot order capacity limits (`maxOrders`). |
| **P2** | Frontend Bundle & Cleanup | Add `React.lazy()` route-based code splitting (current main bundle is ~217 kB gzip); remove unused packages (`react-toastify`, `config-overrides.js`) and dead pages (`PrivacyPage.js`, `SupportPage.js`, `AdminManageCustomers.js`); batch `WishlistButton` checks to avoid N+1 requests on product grids. |
| **P2** | Horizontal Scalability | Replace single-node in-memory `cache.js` and Socket.io adapter with Redis (`ioredis` + `@socket.io/redis-adapter`) only if scaling beyond 1 PM2 instance. |

## 3. Automated Testing Guide (`TESTING`)
### Backend Tests (35 tests across 10 suites)
```bash
cd backend
npm test
```
Covers:
- `tests/security-and-auth.test.mjs`: CSV injection neutralization, XSS/HTML escaping, URL scheme guard, user DTO stripping, strong password policy, JTI/user revocation, `ApiError` metadata, Zod mass-assignment stripping, CSRF origin guard, cookie parsing, and live Express HTTP integration (`X-Request-Id`, scanner blocklist, 404, 401 auth guards, CORS preview block, revoked JWT rejection).
- `tests/business-logic.test.mjs`: Multi-unit conversions (`PIECE`/`STACK`/`SHULKER`), pagination clamping, all Zod validation schemas (including fixed `supplierSubmissionValidation`), duplicate `itemId` aggregation, atomic stock & voucher redemption, inactive item blocking, full PIECE restoration on cancel (`SHULKER = +1728`), concurrent double-cancel 409 guard, supplier self-approval block, multi-unit supplier stock intake (`2 SHULKER = +3456`), circular category cycle detection, voucher `FIXED -> FIXED_COIN` normalization, and `OrderReview` IDOR protection.

### Frontend Tests & Build Verification
```bash
cd frontend
npm test -- --watchAll=false
npm run build
```
Covers:
- `src/App.test.js`: Vietnamese `formatNumber` formatting & multi-unit pricing/stock math.
- `src/store/cartStore.test.js`: 0-quantity ghost item prevention & cross-unit PIECE stock cap across `STACK` + `PIECE` rows.

## 4. Prioritized Implementation Roadmap
- **Completed (Sprint 1 — This Cycle)**: All P0 security & credential scrubbing, all P0 multi-unit stock/concurrency/voucher/supplier-crash fixes, all P1 broken frontend/backend contract fixes, Socket.io auth + wiring, real Inventory Logs API, ErrorBoundary/404, and 39 real automated tests.
- **Next (Sprint 2 — Ops & Dependencies)**: Rotate exposed credentials, untrack `backend/.env.production`, baseline Prisma migrations, run safe `npm audit fix`, add GitHub Actions CI workflow (run backend tests + frontend tests + build on PR).
- **Future (Sprint 3 — Product & Performance)**: Migrate CRA -> Vite, add `React.lazy()` code splitting, implement `POST /api/contact`, Admin Review Moderation UI, per-user voucher limits, and delivery slot capacity.
