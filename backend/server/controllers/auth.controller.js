// File: server/controllers/auth.controller.js
import crypto from 'crypto';
import prisma from '../lib/prisma.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import {
  sanitizeEmail,
  sanitizeInGameName,
  sanitizeUserResponse,
} from '../utils/sanitize.js';
import { validatePasswordStrength } from '../service/user.service.js';
import { otpService } from '../service/otp.service.js';
import {
  revokeTokenJti,
  isTokenJtiRevoked,
  revokeUserSessionsBefore,
  isUserSessionRevoked,
} from '../lib/cache.js';

const ACCESS_TOKEN_MAX_AGE_MS = 30 * 60 * 1000; // 30 minutes
const REFRESH_TOKEN_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const BCRYPT_ROUNDS = 12;

const buildCookieOptions = (maxAge) => ({
  httpOnly: true,
  maxAge,
  secure: process.env.NODE_ENV === 'production',
  sameSite: process.env.NODE_ENV === 'production' ? 'None' : 'Lax',
  path: '/',
});

const issueSessionCookies = (res, user) => {
  const secret = process.env.JWT_SECRET_KEY;
  if (!secret) {
    throw new Error('JWT_SECRET_KEY is not configured');
  }

  const accessToken = jwt.sign(
    {
      id: user.id,
      role: user.role,
      type: 'access',
      jti: crypto.randomUUID(),
    },
    secret,
    { algorithm: 'HS256', expiresIn: '30m' }
  );

  const refreshToken = jwt.sign(
    {
      id: user.id,
      role: user.role,
      type: 'refresh',
      jti: crypto.randomUUID(),
    },
    secret,
    { algorithm: 'HS256', expiresIn: '7d' }
  );

  res.cookie('access_token', accessToken, buildCookieOptions(ACCESS_TOKEN_MAX_AGE_MS));
  res.cookie('refresh_token', refreshToken, buildCookieOptions(REFRESH_TOKEN_MAX_AGE_MS));
};

const clearSessionCookies = (res) => {
  const clearOpts = buildCookieOptions(0);
  res.cookie('access_token', '', clearOpts);
  res.cookie('refresh_token', '', clearOpts);
};

// =============================================
// REGISTER
// =============================================
export const register = async (req, res) => {
  const { email, password, inGameName } = req.body || {};

  try {
    if (!email || !password || !inGameName) {
      return res
        .status(400)
        .json({ message: 'Vui lòng cung cấp email, mật khẩu và tên trong game' });
    }

    const sanitizedEmail = sanitizeEmail(email);
    const sanitizedInGameName = sanitizeInGameName(inGameName);

    if (!sanitizedEmail) {
      return res.status(400).json({ message: 'Email không hợp lệ' });
    }

    if (sanitizedInGameName.length < 2) {
      return res.status(400).json({ message: 'Tên trong game phải có ít nhất 2 ký tự' });
    }

    // Enforce strong password policy consistently across register / change / reset
    const passwordErrors = validatePasswordStrength(password);
    if (passwordErrors.length > 0) {
      return res.status(400).json({
        message: `Mật khẩu yếu: ${passwordErrors.join(', ')}`,
      });
    }

    // Enforce email OTP verification before creating the account
    const isOtpVerified = await otpService.checkOTPVerified(sanitizedEmail);
    if (!isOtpVerified) {
      return res.status(400).json({
        message: 'Email chưa được xác thực OTP hoặc mã xác thực đã hết hạn. Vui lòng xác thực email trước khi đăng ký.',
      });
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [{ email: sanitizedEmail }, { inGameName: sanitizedInGameName }],
      },
      select: { id: true },
    });

    if (existingUser) {
      return res
        .status(409)
        .json({ message: 'Email hoặc In-game name đã tồn tại' });
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const newUser = await prisma.user.create({
      data: {
        email: sanitizedEmail,
        inGameName: sanitizedInGameName,
        passwordHash: hashedPassword,
        mustChangePassword: false,
      },
    });

    // Clear consumed OTP immediately after successful registration
    await otpService.clearOTP(sanitizedEmail);

    res.status(201).json({
      message: 'Tạo tài khoản thành công!',
      user: sanitizeUserResponse(newUser),
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({ message: 'Email hoặc In-game name đã tồn tại' });
    }
    console.error('[Auth] Register error:', error.message);
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ' });
  }
};

// =============================================
// LOGIN
// =============================================
export const login = async (req, res) => {
  const { email, password } = req.body || {};

  try {
    if (!email || !password) {
      return res
        .status(400)
        .json({ message: 'Vui lòng cung cấp email và mật khẩu' });
    }

    const sanitizedEmail = sanitizeEmail(email);
    if (!sanitizedEmail) {
      return res.status(400).json({ message: 'Email không hợp lệ' });
    }

    const user = await prisma.user.findUnique({
      where: { email: sanitizedEmail },
    });

    // Mitigate timing & account enumeration: verify password before checking ban status
    if (!user) {
      return res
        .status(401)
        .json({ message: 'Email hoặc mật khẩu không chính xác' });
    }

    const isPasswordCorrect = await bcrypt.compare(password, user.passwordHash);
    if (!isPasswordCorrect) {
      return res
        .status(401)
        .json({ message: 'Email hoặc mật khẩu không chính xác' });
    }

    // Check active ban AFTER verifying password so attackers cannot probe ban status without credentials
    if (user.isBanned) {
      const now = new Date();
      const banExpired = user.banUntil && new Date(user.banUntil) <= now;

      if (!banExpired) {
        const banDuration = user.banUntil
          ? `đến ${new Date(user.banUntil).toLocaleDateString('vi-VN')}`
          : 'vĩnh viễn';
        const banReason = user.banReason || 'Vi phạm quy định';

        return res.status(403).json({
          message: `Tài khoản bị khóa ${banDuration}. Lý do: ${banReason}`,
          code: 'ACCOUNT_BANNED',
          banUntil: user.banUntil,
          banReason,
        });
      }

      // Auto-unban expired temporary ban
      await prisma.user.update({
        where: { id: user.id },
        data: { isBanned: false, banReason: null, banUntil: null, bannedAt: null },
      }).catch(() => {});
      user.isBanned = false;
      user.banReason = null;
      user.banUntil = null;
    }

    issueSessionCookies(res, user);

    res.status(200).json({
      message: 'Đăng nhập thành công!',
      user: sanitizeUserResponse(user),
    });
  } catch (error) {
    console.error('[Auth] Login error:', error.message);
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ' });
  }
};

// =============================================
// REFRESH TOKEN (WITH ROTATION & REUSE DETECTION)
// =============================================
export const refreshSession = async (req, res) => {
  const refreshToken = req.cookies?.refresh_token;

  if (!refreshToken) {
    return res.status(401).json({ message: 'Không tìm thấy refresh token, vui lòng đăng nhập lại' });
  }

  try {
    const payload = jwt.verify(refreshToken, process.env.JWT_SECRET_KEY, {
      algorithms: ['HS256'],
    });

    if (payload.type !== 'refresh') {
      clearSessionCookies(res);
      return res.status(401).json({ message: 'Refresh token không hợp lệ' });
    }

    // Replay / reuse detection: if a rotated refresh JTI is reused, revoke all sessions for this user
    if (isTokenJtiRevoked(payload.jti)) {
      revokeUserSessionsBefore(payload.id);
      clearSessionCookies(res);
      return res.status(401).json({ message: 'Phát hiện phiên bất thường, vui lòng đăng nhập lại' });
    }

    if (isUserSessionRevoked(payload.id, payload.iat)) {
      clearSessionCookies(res);
      return res.status(401).json({ message: 'Phiên đăng nhập đã bị thu hồi' });
    }

    const user = await prisma.user.findUnique({
      where: { id: payload.id },
    });

    if (!user) {
      clearSessionCookies(res);
      return res.status(401).json({ message: 'Tài khoản không tồn tại' });
    }

    const isActivelyBanned = user.isBanned && (!user.banUntil || new Date(user.banUntil) > new Date());
    if (isActivelyBanned) {
      clearSessionCookies(res);
      return res.status(403).json({
        message: 'Tài khoản đã bị khóa',
        code: 'ACCOUNT_BANNED',
      });
    }

    // Rotate refresh token: revoke old JTI and issue fresh access + refresh pair
    revokeTokenJti(payload.jti, Math.ceil(REFRESH_TOKEN_MAX_AGE_MS / 1000));
    issueSessionCookies(res, user);

    return res.status(200).json({
      message: 'Làm mới phiên thành công',
      user: sanitizeUserResponse(user),
    });
  } catch {
    clearSessionCookies(res);
    return res.status(401).json({ message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại' });
  }
};

// =============================================
// LOGOUT (REVOKE TOKENS + CLEAR COOKIES)
// =============================================
export const logout = (req, res) => {
  try {
    const secret = process.env.JWT_SECRET_KEY;

    // Best-effort revoke access & refresh JTIs so stolen cookies cannot be replayed after logout
    for (const [cookieName, fallbackTtl] of [
      ['access_token', 30 * 60],
      ['refresh_token', 7 * 24 * 60 * 60],
    ]) {
      const token = req.cookies?.[cookieName];
      if (token && secret) {
        try {
          const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
          if (decoded.jti) {
            const remainingSec = decoded.exp
              ? Math.max(1, decoded.exp - Math.floor(Date.now() / 1000))
              : fallbackTtl;
            revokeTokenJti(decoded.jti, remainingSec);
          }
        } catch {
          // Ignore expired/invalid token during logout
        }
      }
    }

    clearSessionCookies(res);
    res.status(200).json({ message: 'Đăng xuất thành công!' });
  } catch (error) {
    console.error('[Auth] Logout error:', error.message);
    res.status(500).json({ message: 'Lỗi máy chủ nội bộ' });
  }
};
