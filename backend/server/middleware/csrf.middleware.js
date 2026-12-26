// File: backend/server/middleware/csrf.middleware.js
// Defense-in-depth CSRF protection for cookie-authenticated state-changing requests
import httpStatus from 'http-status';
import { isOriginAllowed } from '../lib/corsConfig.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Validates Origin/Referer against the strict CORS allowlist whenever an
 * authenticated session cookie accompanies a state-changing request.
 * Blocks cross-site simple HTML form POSTs even when SameSite=None is needed cross-domain.
 */
export const csrfOriginProtection = (req, res, next) => {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  const hasSessionCookie = Boolean(req.cookies?.access_token || req.cookies?.refresh_token);
  if (!hasSessionCookie) {
    return next();
  }

  const origin = req.headers.origin;
  const referer = req.headers.referer;

  if (origin) {
    if (!isOriginAllowed(origin)) {
      return res.status(httpStatus.FORBIDDEN).json({
        status: 'fail',
        message: 'Yêu cầu bị từ chối do nguồn gốc không hợp lệ (CSRF protection)',
      });
    }
    return next();
  }

  if (referer) {
    try {
      const refererOrigin = new URL(referer).origin;
      if (!isOriginAllowed(refererOrigin)) {
        return res.status(httpStatus.FORBIDDEN).json({
          status: 'fail',
          message: 'Yêu cầu bị từ chối do nguồn gốc không hợp lệ (CSRF protection)',
        });
      }
      return next();
    } catch {
      return res.status(httpStatus.FORBIDDEN).json({
        status: 'fail',
        message: 'Referer header không hợp lệ',
      });
    }
  }

  // Non-browser API clients (curl/tests without Origin/Referer) are allowed only when not sending form-urlencoded
  const contentType = (req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('application/x-www-form-urlencoded') || contentType.includes('text/plain')) {
    return res.status(httpStatus.FORBIDDEN).json({
      status: 'fail',
      message: 'Thiếu Origin header cho yêu cầu thay đổi dữ liệu',
    });
  }

  return next();
};

export default csrfOriginProtection;
