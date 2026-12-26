# SECURITY AUDIT REPORT — TaiLocShop

> Audit & Remediation Date: 2026-12-26 | Reference Standards: OWASP ASVS v4, OWASP Cheat Sheet Series

## 1. URGENT: Exposed Credentials Requiring Immediate Rotation

During Phase 0 inspection, real credentials were found committed in repository history (values **redacted** — never logged):

| Exposed Asset | File(s) Found | Remediation Applied in Code | Required User Action |
|---|---|---|---|
| VPS Root SSH Password | `backend/DEPLOY_VPS.md` | Scrubbed from document | **Rotate VPS root password immediately & switch to SSH keys** |
| Render PostgreSQL `DATABASE_URL` | `backend/DEPLOY_VPS.md`, `backend/.env.production` | Scrubbed from `DEPLOY_VPS.md`; added `backend/.env.production` to `.gitignore` | **Rotate DB password**, run `git rm --cached backend/.env.production`, scrub Git history (`git-filter-repo`) |
| VPS PostgreSQL `DB_PASS` | `backend/quick-deploy.sh` | Replaced with random generator / env input | **Rotate VPS DB user password** |
| Gmail SMTP App Password | `backend/DEPLOY_VPS.md`, `backend/quick-deploy.sh`, `backend/.env.production` | Replaced with placeholders / env input | **Revoke Google App Password & issue a new one** |
| Production `JWT_SECRET_KEY` | `backend/.env.production` | Added to `.gitignore` | **Rotate `JWT_SECRET_KEY` (64 hex bytes)** |

## 2. Remediated Security Vulnerabilities (P0 / P1)

| ID | Severity | Vulnerability | Fix Implemented & Verified |
|---|---|---|---|
| SEC-01 | **P0** | Rate-limit bypass via spoofable `CF-Connecting-IP` / `X-Forwarded-For` + substring `isWhitelisted` (`127.0.0.1`) | Enabled `app.set('trust proxy', 1)`; removed spoofable header parser & substring whitelist; rate limiters use verified `req.ip`. |
| SEC-02 | **P0** | Email OTP registration completely bypassed (`register` never verified `PendingOTP`), `Math.random()` OTP, no brute-force limit | Enforced `otpService.checkOTPVerified()` + `clearOTP()` in `register`; switched to `crypto.randomInt` + `timingSafeEqual`; added 5-attempt lockout + `otpLimiter`; reset `verified=false` on resend. |
| SEC-03 | **P0** | Banned users retained full API access until JWT expiry | Added live `isBanned`/`banUntil` check in `protect` & Socket.io handshake; auto-unbans expired temporary bans; revokes sessions immediately in `adminBanUser`. |
| SEC-04 | **P0** | `mustChangePassword` bypass via `req.originalUrl.includes(...)` query string spoofing + broken `ApiError` code | Switched to normalized `req.baseUrl + req.path` allowlist; fixed `ApiError` to carry `.code` & `.details` in error JSON. |
| SEC-05 | **P0** | Unauthenticated Socket.io allowing client-supplied `join({ role: 'ADMIN', userId })` room hijacking & null-deref crash | Added `io.use` HttpOnly cookie JWT + ban/revocation handshake auth; enforced server-side room assignment; removed client-controlled room join. |
| SEC-06 | **P0** | Overly permissive CORS regex `tailocshop-*.vercel.app` with `credentials: true` + missing CSRF defense on `SameSite=None` cookies | Replaced regex with strict origin allowlist (`corsConfig.js`); added `csrfOriginProtection` middleware verifying `Origin`/`Referer` on cookie-authenticated mutations. |
| SEC-07 | **P1** | Sensitive token leakage (`passwordResetToken`, `passwordResetExpiry`) in login & admin user detail + plaintext password logs + prod SQL query logs | Created `sanitizeUserResponse()` stripping all credential/reset fields; masked all sensitive body keys in dev logger; disabled Prisma SQL query logs by default. |
| SEC-08 | **P1** | IDOR on `GET /api/order-reviews/orders/:orderId` | Enforced owner or `ADMIN`/`MANAGER`/`STAFF` check in `orderReviewService.getReviewByOrderId`. |
| SEC-09 | **P1** | CSV Formula Injection (CWE-1236) in all 3 export endpoints | Implemented `escapeCsvCell()` neutralizing leading `=`, `+`, `-`, `@`, `\t`, `\r` across all CSV exports. |
| SEC-10 | **P1** | Mass Assignment via discarded Zod parse output + Prisma body spreading | Updated `validate.js` to write parsed/stripped `req.body` back; refactored services (`item`, `category`, `deliveryTimeSlot`, `vipLevel`) to explicit field whitelists. |
| SEC-11 | **P1** | Account & Ban status enumeration on login (`404` vs `403` pre-password vs `401`) | Standardized invalid email/password to `401` and moved ban check AFTER `bcrypt.compare`. |
| SEC-12 | **P1** | Weak password registration & no session revocation on password change/reset/logout | Enforced `validatePasswordStrength` in `register` & frontend forms; upgraded bcrypt to 12 rounds; added JTI + `revokedBefore` revocation in `cache.js`. |
| SEC-13 | **P1** | HTML Injection in transactional emails & unsafe `javascript:` thumbnail URLs | Escaped all user/item/staff strings via `escapeHtml()` in all email templates; added `isSafeUrl()` check in `itemValidation`. |
| SEC-14 | **P1** | Over-privileged `STAFF` access to shop-wide revenue KPIs (`/stats/dashboard`) | Restricted `/api/stats/dashboard` to `ADMIN` and `MANAGER`. |

## 3. Dependency Vulnerability Scan (`npm audit` Baseline — 2026-12-26)
- **Backend**: 24 advisories (1 critical `proxy-addr`, 19 high, 4 moderate). Most non-major packages (`proxy-addr`, `body-parser`, `compression`, `engine.io`, `ws`, `jws`, `path-to-regexp`, `socket.io-parser`) have semver-compatible patches via `npm audit fix`. Major upgrades (`prisma` 8, `zod` 4, `nodemailer` 11) require planned migration testing.
- **Frontend**: 78 advisories (4 critical, 45 high, 18 moderate, 11 low) — predominantly transitive dependencies of legacy `react-scripts@5.0.1` (CRA, unmaintained upstream). Migrating frontend bundler to **Vite** is recommended as a P2 modernization milestone to eliminate CRA build-time CVEs.
