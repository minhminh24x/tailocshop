// File: backend/server/middleware/auth.middleware.js
import jwt from 'jsonwebtoken';
import httpStatus from 'http-status';
import asyncHandler from '../utils/asyncHandler.js';
import ApiError from '../utils/ApiError.js';
import prisma from '../lib/prisma.js';
import { isTokenJtiRevoked, isUserSessionRevoked } from '../lib/cache.js';

const getClearCookieOptions = () => ({
  httpOnly: true,
  maxAge: 0,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'None' : 'Lax',
  path: '/',
});

const ALLOWED_MUST_CHANGE_PASSWORD_PATHS = new Set([
  '/api/users/change-password',
  '/api/auth/logout',
  '/api/auth/refresh',
]);

/**
 * Middleware 'protect': verifies HttpOnly JWT cookie, revocation status,
 * active ban status, and forced first-login password change.
 */
export const protect = asyncHandler(async (req, res, next) => {
  const token = req.cookies?.access_token;

  if (!token) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Bạn chưa đăng nhập, vui lòng đăng nhập');
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET_KEY, {
      algorithms: ['HS256'],
    });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw new ApiError(httpStatus.UNAUTHORIZED, 'Phiên đăng nhập đã hết hạn', true, {
        code: 'TOKEN_EXPIRED',
      });
    }
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Token không hợp lệ');
  }

  if (payload.type && payload.type !== 'access') {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Loại token không hợp lệ');
  }

  if (isTokenJtiRevoked(payload.jti) || isUserSessionRevoked(payload.id, payload.iat)) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Phiên đăng nhập đã bị thu hồi, vui lòng đăng nhập lại');
  }

  const currentUser = await prisma.user.findUnique({
    where: { id: payload.id },
    select: {
      id: true,
      email: true,
      role: true,
      inGameName: true,
      mustChangePassword: true,
      isBanned: true,
      banReason: true,
      banUntil: true,
    },
  });

  if (!currentUser) {
    throw new ApiError(httpStatus.UNAUTHORIZED, 'Người dùng của phiên này không còn tồn tại');
  }

  // Enforce active ban on every authenticated request (auto-unban if banUntil has passed)
  if (currentUser.isBanned) {
    const now = new Date();
    const banExpired = currentUser.banUntil && new Date(currentUser.banUntil) <= now;

    if (banExpired) {
      await prisma.user.update({
        where: { id: currentUser.id },
        data: { isBanned: false, banReason: null, banUntil: null, bannedAt: null },
      }).catch(() => {});
      currentUser.isBanned = false;
    } else {
      const clearOpts = getClearCookieOptions();
      res.cookie('access_token', '', clearOpts);
      res.cookie('refresh_token', '', clearOpts);

      const banDuration = currentUser.banUntil
        ? `đến ${new Date(currentUser.banUntil).toLocaleDateString('vi-VN')}`
        : 'vĩnh viễn';
      const banReason = currentUser.banReason || 'Vi phạm quy định';

      throw new ApiError(
        httpStatus.FORBIDDEN,
        `Tài khoản bị khóa ${banDuration}. Lý do: ${banReason}`,
        true,
        {
          code: 'ACCOUNT_BANNED',
          details: { banUntil: currentUser.banUntil, banReason },
        }
      );
    }
  }

  // Enforce mustChangePassword using normalized route pathname (immune to query string spoofing)
  if (currentUser.mustChangePassword) {
    const normalizedPath = `${req.baseUrl || ''}${req.path || ''}`.replace(/\/+$/, '');
    if (!ALLOWED_MUST_CHANGE_PASSWORD_PATHS.has(normalizedPath)) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        'Bạn phải đổi mật khẩu lần đầu tiên để tiếp tục',
        true,
        { code: 'MUST_CHANGE_PASSWORD' }
      );
    }
  }

  req.user = {
    id: currentUser.id,
    email: currentUser.email,
    role: currentUser.role,
    inGameName: currentUser.inGameName,
    mustChangePassword: currentUser.mustChangePassword,
  };
  req.tokenPayload = payload;

  next();
});

/**
 * Role-based authorization middleware.
 * @param {...string} requiredRoles
 */
export const authorize = (...requiredRoles) => {
  return (req, res, next) => {
    if (!req.user || !requiredRoles.includes(req.user.role)) {
      throw new ApiError(
        httpStatus.FORBIDDEN,
        'Bạn không có quyền truy cập chức năng này'
      );
    }
    next();
  };
};

/**
 * Shortcut middleware requiring ADMIN role.
 */
export const isAdmin = (req, res, next) => {
  if (req.user && req.user.role === 'ADMIN') {
    next();
  } else {
    next(new ApiError(httpStatus.FORBIDDEN, 'Bạn không có quyền thực hiện hành động này'));
  }
};
