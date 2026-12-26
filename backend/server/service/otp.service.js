// File: backend/server/service/otp.service.js
import crypto from 'crypto';
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import cache from '../lib/cache.js';
import { getMailerTransporter, getFromAddress } from '../lib/mailer.js';
import { escapeHtml, sanitizeEmail, sanitizeInGameName } from '../utils/sanitize.js';

const OTP_EXPIRY_MINUTES = 10;
const MAX_OTP_VERIFY_ATTEMPTS = 5;
const OTP_ATTEMPT_PREFIX = 'otp_attempts:';

/**
 * Generate a cryptographically secure 6-digit OTP using crypto.randomInt
 */
const generateOTP = () => {
  return crypto.randomInt(100000, 1000000).toString();
};

/**
 * Constant-time string comparison to avoid timing side-channels
 */
const safeEqual = (a, b) => {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
};

/**
 * Send registration OTP email
 */
const sendRegistrationOTP = async (email, inGameName) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email không hợp lệ');
  }

  const cleanInGameName = sanitizeInGameName(inGameName);
  if (cleanInGameName.length < 2) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tên trong game phải có ít nhất 2 ký tự');
  }

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });

  if (existingUser) {
    throw new ApiError(httpStatus.CONFLICT, 'Email này đã được đăng ký!');
  }

  const otp = generateOTP();
  const expiryTime = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);

  // Always reset verified=false when issuing a fresh OTP and clear failed attempt counter
  await prisma.pendingOTP.upsert({
    where: { email: normalizedEmail },
    create: {
      email: normalizedEmail,
      otp,
      verified: false,
      expiresAt: expiryTime,
      type: 'REGISTRATION',
    },
    update: {
      otp,
      verified: false,
      expiresAt: expiryTime,
    },
  });

  cache.del(`${OTP_ATTEMPT_PREFIX}${normalizedEmail}`);

  try {
    const transporter = getMailerTransporter();
    const safeDisplayName = escapeHtml(cleanInGameName);

    await transporter.sendMail({
      from: getFromAddress(),
      to: normalizedEmail,
      subject: 'Mã xác thực đăng ký - Tài Lộc Shop',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #1a1a2e; color: #eee;">
          <h1 style="color: #e94057; text-align: center;">Tài Lộc Shop</h1>
          <h2 style="color: #fff; text-align: center;">Xác Thực Email Đăng Ký</h2>
          <p style="color: #ccc; line-height: 1.6;">
            Xin chào <strong>${safeDisplayName}</strong>,
          </p>
          <p style="color: #ccc; line-height: 1.6;">
            Cảm ơn bạn đã đăng ký tài khoản tại Tài Lộc Shop. Đây là mã xác thực của bạn:
          </p>
          <div style="text-align: center; margin: 30px 0;">
            <div style="background-color: #2d2d44; padding: 20px 40px; border-radius: 12px; display: inline-block; border: 2px solid #e94057;">
              <span style="font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #e94057;">
                ${otp}
              </span>
            </div>
          </div>
          <p style="color: #888; font-size: 12px; line-height: 1.6; text-align: center;">
            Mã này sẽ hết hạn sau <strong>${OTP_EXPIRY_MINUTES} phút</strong>.<br>
            Nếu bạn không yêu cầu đăng ký, vui lòng bỏ qua email này.
          </p>
          <hr style="border: none; border-top: 1px solid #333; margin: 20px 0;">
          <p style="color: #666; font-size: 11px; text-align: center;">
            © ${new Date().getFullYear()} Tài Lộc Shop. All rights reserved.
          </p>
        </div>
      `,
    });

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[OTP] Sent verification code to: ${normalizedEmail}`);
    }
    return { message: 'Mã xác thực đã được gửi đến email của bạn!' };
  } catch (error) {
    console.error('[OTP] Email send error:', error.message);
    await prisma.pendingOTP.delete({
      where: { email: normalizedEmail },
    }).catch(() => {});
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Không thể gửi email. Vui lòng thử lại sau.');
  }
};

/**
 * Verify OTP with constant-time comparison and 5-attempt lockout
 */
const verifyOTP = async (email, otp) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email không hợp lệ');
  }

  const trimmedOtp = String(otp || '').trim();
  if (!/^\d{6}$/.test(trimmedOtp)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã OTP phải gồm 6 chữ số');
  }

  const pendingOTP = await prisma.pendingOTP.findUnique({
    where: { email: normalizedEmail },
  });

  if (!pendingOTP) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Không tìm thấy mã OTP. Vui lòng yêu cầu mã mới.');
  }

  if (new Date() > pendingOTP.expiresAt) {
    await prisma.pendingOTP.delete({ where: { email: normalizedEmail } }).catch(() => {});
    cache.del(`${OTP_ATTEMPT_PREFIX}${normalizedEmail}`);
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã OTP đã hết hạn. Vui lòng yêu cầu mã mới.');
  }

  const attemptKey = `${OTP_ATTEMPT_PREFIX}${normalizedEmail}`;
  const attempts = cache.get(attemptKey) || 0;

  if (!safeEqual(pendingOTP.otp, trimmedOtp)) {
    const nextAttempts = attempts + 1;
    if (nextAttempts >= MAX_OTP_VERIFY_ATTEMPTS) {
      await prisma.pendingOTP.delete({ where: { email: normalizedEmail } }).catch(() => {});
      cache.del(attemptKey);
      throw new ApiError(
        httpStatus.TOO_MANY_REQUESTS,
        'Bạn đã nhập sai mã OTP quá nhiều lần. Mã OTP đã bị hủy, vui lòng yêu cầu mã mới.'
      );
    }

    cache.set(attemptKey, nextAttempts, OTP_EXPIRY_MINUTES * 60);
    const remaining = MAX_OTP_VERIFY_ATTEMPTS - nextAttempts;
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Mã OTP không đúng. Bạn còn ${remaining} lần thử.`
    );
  }

  cache.del(attemptKey);

  await prisma.pendingOTP.update({
    where: { email: normalizedEmail },
    data: { verified: true },
  });

  return { verified: true, message: 'Xác thực thành công!' };
};

/**
 * Check if email OTP is verified and within grace window
 */
const checkOTPVerified = async (email) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail) return false;

  const pendingOTP = await prisma.pendingOTP.findUnique({
    where: { email: normalizedEmail },
  });

  if (!pendingOTP || !pendingOTP.verified) {
    return false;
  }

  const gracePeriod = new Date(pendingOTP.expiresAt.getTime() + 5 * 60 * 1000);
  if (new Date() > gracePeriod) {
    await prisma.pendingOTP.delete({ where: { email: normalizedEmail } }).catch(() => {});
    return false;
  }

  return true;
};

/**
 * Delete consumed OTP record
 */
const clearOTP = async (email) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail) return;
  cache.del(`${OTP_ATTEMPT_PREFIX}${normalizedEmail}`);
  await prisma.pendingOTP.delete({ where: { email: normalizedEmail } }).catch(() => {});
};

export const otpService = {
  sendRegistrationOTP,
  verifyOTP,
  checkOTPVerified,
  clearOTP,
};
