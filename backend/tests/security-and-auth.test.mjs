// File: backend/tests/security-and-auth.test.mjs
// Real automated security, auth, middleware, CSRF, Socket.io & HTTP integration tests
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET_KEY = 'test-super-secret-jwt-key-minimum-32-chars-long';

import {
  escapeHtml,
  escapeCsvCell,
  isSafeUrl,
  sanitizeUserResponse,
  sanitizeEmail,
  sanitizeInGameName,
} from '../server/utils/sanitize.js';
import cache, {
  revokeTokenJti,
  isTokenJtiRevoked,
  revokeUserSessionsBefore,
  isUserSessionRevoked,
} from '../server/lib/cache.js';
import { validatePasswordStrength } from '../server/service/user.service.js';
import validate from '../server/middleware/validate.js';
import { csrfOriginProtection } from '../server/middleware/csrf.middleware.js';
import { parseCookieHeader } from '../server/lib/socket.js';
import ApiError from '../server/utils/ApiError.js';
import { createApp } from '../server/index.js';
import { z } from 'zod';

describe('Security Utilities (XSS, CSV Injection, URL & DTO Sanitization)', () => {
  it('escapeCsvCell neutralizes Excel formula injection prefixes (=, +, -, @, tab, CR)', () => {
    assert.equal(escapeCsvCell('=CMD|\'/C calc\'!A0'), `"'=CMD|'/C calc'!A0"`);
    assert.equal(escapeCsvCell('+SUM(A1:A2)'), `"'` + `+SUM(A1:A2)"`);
    assert.equal(escapeCsvCell('-2+3'), `"'-2+3"`);
    assert.equal(escapeCsvCell('@HYPERLINK("http://evil")'), `"'@HYPERLINK(""http://evil"")"`);
    assert.equal(escapeCsvCell('NormalPlayer'), '"NormalPlayer"');
    assert.equal(escapeCsvCell(null), '""');
  });

  it('escapeHtml escapes angle brackets, quotes, and ampersands', () => {
    const escaped = escapeHtml('<script>alert("xss")</script>');
    assert.equal(escaped.includes('<script>'), false);
    assert.equal(escaped.includes('&lt;script&gt;'), true);
  });

  it('isSafeUrl allows http(s)/relative URLs and blocks javascript: and data: schemes', () => {
    assert.equal(isSafeUrl('https://cdn.example.com/item.png'), true);
    assert.equal(isSafeUrl('/images/item.png'), true);
    assert.equal(isSafeUrl(''), true);
    assert.equal(isSafeUrl(null), true);
    assert.equal(isSafeUrl('javascript:alert(1)'), false);
    assert.equal(isSafeUrl('data:text/html,<script>alert(1)</script>'), false);
    assert.equal(isSafeUrl('//evil.com/phish.png'), false);
  });

  it('sanitizeUserResponse strips passwordHash, passwordResetToken, and passwordResetExpiry', () => {
    const safe = sanitizeUserResponse({
      id: 'u1',
      email: 'a@b.com',
      passwordHash: '$2b$12$secret',
      passwordResetToken: 'sha256-reset-token',
      passwordResetExpiry: new Date(),
      role: 'CUSTOMER',
    });
    assert.equal(safe.passwordHash, undefined);
    assert.equal(safe.passwordResetToken, undefined);
    assert.equal(safe.passwordResetExpiry, undefined);
    assert.equal(safe.email, 'a@b.com');
  });

  it('sanitizeEmail and sanitizeInGameName normalize and sanitize input', () => {
    assert.equal(sanitizeEmail('  User@Example.COM  '), 'user@example.com');
    assert.equal(sanitizeEmail('invalid-email'), null);
    assert.equal(sanitizeInGameName('  Steve<script>  '), 'Stevescript');
  });
});

describe('Password Strength Policy', () => {
  it('rejects weak passwords and accepts compliant strong passwords', () => {
    assert.ok(validatePasswordStrength('123456').length > 0);
    assert.ok(validatePasswordStrength('password123').length > 0);
    assert.ok(validatePasswordStrength('Password123').length > 0);
    assert.deepEqual(validatePasswordStrength('StrongPass1!'), []);
  });
});

describe('Cache & Session Revocation', () => {
  it('revokes individual JTIs and user-level sessions before timestamp', () => {
    cache.flush();
    revokeTokenJti('jti-abc', 60);
    assert.equal(isTokenJtiRevoked('jti-abc'), true);
    assert.equal(isTokenJtiRevoked('jti-other'), false);

    const oldIat = Math.floor(Date.now() / 1000) - 10;
    revokeUserSessionsBefore('user-1', 60);
    assert.equal(isUserSessionRevoked('user-1', oldIat), true);
    assert.equal(isUserSessionRevoked('user-1', Math.floor(Date.now() / 1000) + 5), false);
  });

  it('delPattern safely escapes regex metacharacters', () => {
    cache.flush();
    cache.set('stats.v1:dashboard', { ok: true }, 60);
    cache.set('statsXv1:dashboard', { ok: true }, 60);
    const removed = cache.delPattern('stats.v1:*');
    assert.equal(removed, 1);
    assert.equal(cache.has('statsXv1:dashboard'), true);
  });
});

describe('ApiError, Validate Middleware & CSRF Protection', () => {
  it('ApiError preserves custom code & details metadata', () => {
    const err = new ApiError(403, 'Must change password', true, {
      code: 'MUST_CHANGE_PASSWORD',
      details: { field: 'password' },
    });
    assert.equal(err.statusCode, 403);
    assert.equal(err.code, 'MUST_CHANGE_PASSWORD');
    assert.deepEqual(err.details, { field: 'password' });
  });

  it('validate middleware strips unknown mass-assignment properties from req.body', () => {
    const schema = z.object({
      body: z.object({ name: z.string() }),
    });
    const req = { body: { name: 'Diamond', role: 'ADMIN', isBanned: false }, query: {}, params: {} };
    const res = { status: () => ({ json: () => {} }) };
    let nextErr;
    validate(schema)(req, res, (err) => {
      nextErr = err;
    });
    assert.equal(nextErr, undefined);
    assert.deepEqual(req.body, { name: 'Diamond' });
    assert.equal(req.body.role, undefined);
  });

  it('csrfOriginProtection blocks cross-origin cookie-authenticated POSTs and allows trusted origins', () => {
    const makeRes = () => {
      const out = { statusCode: 200, body: null };
      out.status = (code) => {
        out.statusCode = code;
        return { json: (b) => { out.body = b; return out; } };
      };
      return out;
    };

    // Malicious cross-site origin with session cookie -> 403
    let calledNext = false;
    const resEvil = makeRes();
    csrfOriginProtection(
      { method: 'POST', cookies: { access_token: 'abc' }, headers: { origin: 'https://evil-phish.example' } },
      resEvil,
      () => { calledNext = true; }
    );
    assert.equal(calledNext, false);
    assert.equal(resEvil.statusCode, 403);

    // Trusted production origin -> allowed
    calledNext = false;
    const resGood = makeRes();
    csrfOriginProtection(
      { method: 'POST', cookies: { access_token: 'abc' }, headers: { origin: 'https://shop.minhminh24x.me' } },
      resGood,
      () => { calledNext = true; }
    );
    assert.equal(calledNext, true);
  });

  it('parseCookieHeader parses HttpOnly cookie strings accurately', () => {
    const cookies = parseCookieHeader('foo=bar; access_token=jwt.payload.sig; theme=dark');
    assert.equal(cookies.access_token, 'jwt.payload.sig');
    assert.equal(cookies.foo, 'bar');
  });
});

describe('Express App HTTP Integration Tests', () => {
  let server;
  let baseUrl;

  before(async () => {
    const app = createApp();
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    cache.flush();
  });

  it('GET /api returns welcome message and X-Request-Id header', async () => {
    const res = await fetch(`${baseUrl}/api`);
    assert.equal(res.status, 200);
    assert.ok(res.headers.get('x-request-id'));
    const body = await res.json();
    assert.match(body.message, /Tài Lộc Shop API/);
  });

  it('blocks scanner root paths (/.env, /wp-admin) with 403', async () => {
    const res1 = await fetch(`${baseUrl}/.env`);
    assert.equal(res1.status, 403);
    const res2 = await fetch(`${baseUrl}/wp-admin/index.php`);
    assert.equal(res2.status, 403);
  });

  it('returns structured 404 JSON on unknown routes', async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.status, 'error');
    assert.ok(body.requestId);
  });

  it('rejects unauthenticated requests to protected endpoints with 401', async () => {
    const resOrder = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(resOrder.status, 401);

    const resInv = await fetch(`${baseUrl}/api/inventory/logs`);
    assert.equal(resInv.status, 401);
  });

  it('rejects cross-origin credentialed requests from arbitrary Vercel preview domain', async () => {
    const res = await fetch(`${baseUrl}/api`, {
      headers: { Origin: 'https://tailocshop-attacker123.vercel.app' },
    });
    assert.equal(res.status, 403);
  });

  it('rejects revoked JWT immediately without DB hit', async () => {
    const jti = 'revoked-test-jti-001';
    revokeTokenJti(jti, 300);
    const token = jwt.sign(
      { id: '00000000-0000-0000-0000-000000000001', role: 'CUSTOMER', type: 'access', jti },
      process.env.JWT_SECRET_KEY,
      { algorithm: 'HS256', expiresIn: '10m' }
    );
    const res = await fetch(`${baseUrl}/api/users/profile`, {
      headers: { Cookie: `access_token=${token}` },
    });
    assert.equal(res.status, 401);
  });
});
