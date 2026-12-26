# SYSTEM ARCHITECTURE — TaiLocShop

> Verified against actual source code on 2026-12-26.

## 1. High-Level Topology

```
[Browser / React 18 SPA (Vercel: shop.minhminh24x.me)]
        |  HTTPS REST (Axios + HttpOnly Cookies + X-Requested-With)
        |  WSS Socket.io (HttpOnly access_token Cookie Handshake)
        v
[Nginx Reverse Proxy (HTTPS / TLS Termination, X-Forwarded-For)]
        |  HTTP/1.1 + Upgrade
        v
[Node.js 22 / Express 5.1 API + Socket.io v4 (PM2 on VPS: api.minhminh24x.me)]
        |  Prisma ORM v6.19
        v
[PostgreSQL Database]
        +
[Gmail SMTP via Nodemailer (OTP, Temp Password, Reset, Order Completion)]
```

## 2. Backend Layering (`backend/server/`)

| Layer | Directory | Responsibility |
|---|---|---|
| **Entry & HTTP App** | `server/index.js` | `createApp()` factory (importable for tests without port binding), `trust proxy: 1`, `X-Request-Id`, strict CORS allowlist, Helmet, Compression, Morgan, CSRF Origin guard, Rate Limiting (`express-rate-limit` + `express-slow-down`), `/api/health`, centralized error handler, graceful shutdown (`SIGTERM`/`SIGINT`). |
| **Routes** | `server/routes/*.route.js` | Endpoint mounting, authentication (`protect`), RBAC (`authorize`/`isAdmin`), Zod schema validation (`validate`). 16 route modules including new `/api/inventory`. |
| **Controllers** | `server/controllers/*.controller.js` | Thin HTTP adapters extracting `req.user`, `req.params`, `req.query`, `req.body` and formatting HTTP status codes via `asyncHandler`. |
| **Services** | `server/service/*.service.js` | Domain business logic, Prisma interactive transactions (`$transaction`), atomic concurrency guards (`updateMany`), multi-unit calculations, email triggers, and socket notifications. |
| **Validations** | `server/validations/*.validation.js` | Zod v3 schemas validating & stripping `req.body` to prevent mass assignment. |
| **Middleware** | `server/middleware/` | `auth.middleware.js` (JWT HS256, JTI/user session revocation, live ban check, path-safe `mustChangePassword` enforcement), `validate.js` (Express 5-safe Zod parser), `csrf.middleware.js` (Origin/Referer check for cookie mutations). |
| **Shared Libraries** | `server/lib/` | `prisma.js` (singleton PrismaClient), `socket.js` (cookie-authenticated Socket.io v4 server with server-enforced rooms), `cache.js` (in-memory TTL cache + token/user revocation store with `.unref()` timers), `corsConfig.js` (shared strict allowlist), `mailer.js` (unified SMTP transporter). |
| **Utilities** | `server/utils/` | `ApiError.js`, `asyncHandler.js`, `constants.js`, `pagination.js`, `sanitize.js` (HTML escaping, CSV formula neutralization, safe URL validation, user DTO stripping), `unitConstants.js`. |

## 3. Frontend Architecture (`frontend/src/`)

| Layer | Directory | Responsibility |
|---|---|---|
| **App Shell** | `src/App.js` | React Router v6 routes, `<ErrorBoundary>`, `<Toaster>` (`react-hot-toast`), session hydration (`checkAuthStatus`), authenticated Socket.io real-time toast listeners, 404 `<NotFoundPage />`. |
| **Route Guards** | `src/components/auth/` | `UserProtectedRoute`, `AdminProtectedRoute`, `StaffProtectedRoute`, `SupplierProtectedRoute` — all wait for `isAuthLoading`, enforce role checks, and redirect `mustChangePassword` users to `/change-password`. |
| **State Management** | `src/store/` | Zustand v5 stores persisted to `sessionStorage`: `authStore` (partialized user/VIP state, silent refresh coordination, logout cleanup), `cartStore` (cross-unit PIECE stock validation, multi-unit pricing), `currencyStore` (XU_TO_USD rate). |
| **Data Fetching** | `src/services/`, `src/hooks/` | Axios `apiClient.js` with `withCredentials: true`, 20s timeout, single-flight `401 -> POST /api/auth/refresh` queue, `403 ACCOUNT_BANNED` / `MUST_CHANGE_PASSWORD` handlers; TanStack React Query v5 hooks (`useItems`, `useCategories`). |
| **Portals** | `src/pages/` | Public storefront, Customer portal, Admin/Manager dashboard (`/admin/*`), Staff dashboard (`/staff/*`), Supplier portal (`/supplier/*`). |

## 4. Real-Time Communication Architecture

- **Handshake Auth**: Socket.io `io.use` extracts `access_token` from `socket.handshake.headers.cookie`, verifies HS256 JWT + revocation + live `User.isBanned` status.
- **Server-Enforced Rooms**:
  - `user:<userId>` — receives `order-status` updates.
  - `admin-staff` (for `ADMIN`, `MANAGER`, `STAFF`) — receives `new-order` and `low-stock` alerts.
  - `supplier:<userId>` (for `SUPPLIER`) — isolated supplier channel.
- Client-supplied `userId`/`role` on socket events are ignored to prevent room hijacking.
