// File: backend/server/service/passwordReset.service.js
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { validatePasswordStrength } from './user.service.js';
import { getMailerTransporter, getFromAddress } from '../lib/mailer.js';
import { escapeHtml, sanitizeEmail } from '../utils/sanitize.js';
import { revokeUserSessionsBefore } from '../lib/cache.js';

const BCRYPT_ROUNDS = 12;

const generateResetToken = () => crypto.randomBytes(32).toString('hex');

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

/**
 * Request password reset email (non-enumerating response)
 */
const requestPasswordReset = async (email) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email không hợp lệ');
  }

  const genericMessage = { message: 'Nếu email tồn tại, bạn sẽ nhận được email hướng dẫn.' };

  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      inGameName: true,
      isBanned: true,
      banUntil: true,
    },
  });

  if (!user) {
    return genericMessage;
  }

  const isActivelyBanned = user.isBanned && (!user.banUntil || new Date(user.banUntil) > new Date());
  if (isActivelyBanned) {
    return genericMessage;
  }

  const resetToken = generateResetToken();
  const hashedToken = hashToken(resetToken);
  const resetTokenExpiry = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordResetToken: hashedToken,
      passwordResetExpiry: resetTokenExpiry,
    },
  });

  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
  const resetUrl = `${frontendUrl}/reset-password?token=${resetToken}&email=${encodeURIComponent(normalizedEmail)}`;

  try {
    const transporter = getMailerTransporter();
    const safeName = escapeHtml(user.inGameName);

    await transporter.sendMail({
      from: getFromAddress(),
      to: normalizedEmail,
      subject: 'Đặt lại mật khẩu - Tài Lộc Shop',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #1a1a2e; color: #eee;">
          <h1 style="color: #e94057; text-align: center;">Tài Lộc Shop</h1>
          <h2 style="color: #fff; text-align: center;">Đặt lại mật khẩu</h2>
          <p style="color: #ccc; line-height: 1.6;">
            Xin chào <strong>${safeName}</strong>,
          </p>
          <p style="color: #ccc; line-height: 1.6;">
            Bạn đã yêu cầu đặt lại mật khẩu cho tài khoản của mình. Nhấn nút bên dưới để tiếp tục:
          </p>
          <div style="text-align: center; margin: 30px 0;">
            <a href="${resetUrl}"
               style="background-color: #e94057; color: white; padding: 15px 30px; text-decoration: none; border-radius: 8px; font-weight: bold; display: inline-block;">
              Đặt lại mật khẩu
            </a>
          </div>
          <p style="color: #888; font-size: 12px; line-height: 1.6;">
            Link này sẽ hết hạn sau <strong>1 giờ</strong>.<br>
            Nếu bạn không yêu cầu đặt lại mật khẩu, vui lòng bỏ qua email này.
          </p>
          <hr style="border: none; border-top: 1px solid #333; margin: 20px 0;">
          <p style="color: #666; font-size: 11px; text-align: center;">
            © ${new Date().getFullYear()} Tài Lộc Shop. All rights reserved.
          </p>
        </div>
      `,
    });
  } catch (error) {
    console.error('[Password Reset] Email send error:', error.message);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordResetToken: null,
        passwordResetExpiry: null,
      },
    }).catch(() => {});
    throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, 'Không thể gửi email. Vui lòng thử lại sau.');
  }

  return genericMessage;
};

/**
 * Reset password with hashed token verification + session invalidation
 */
const resetPassword = async (token, email, newPassword) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail || !token) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Thông tin đặt lại mật khẩu không hợp lệ');
  }

  const hashedToken = hashToken(token);

  const user = await prisma.user.findFirst({
    where: {
      email: normalizedEmail,
      passwordResetToken: hashedToken,
      passwordResetExpiry: { gt: new Date() },
    },
  });

  if (!user) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Token không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu đặt lại mật khẩu mới.'
    );
  }

  const isActivelyBanned = user.isBanned && (!user.banUntil || new Date(user.banUntil) > new Date());
  if (isActivelyBanned) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Tài khoản đang bị khóa, không thể đặt lại mật khẩu.');
  }

  const passwordErrors = validatePasswordStrength(newPassword);
  if (passwordErrors.length > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Mật khẩu yếu: ${passwordErrors.join(', ')}`);
  }

  const hashedPassword = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: hashedPassword,
      passwordResetToken: null,
      passwordResetExpiry: null,
      mustChangePassword: false,
    },
  });

  // Invalidate all previously issued JWTs for this user
  revokeUserSessionsBefore(user.id);

  return { message: 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập với mật khẩu mới.' };
};

/**
 * Verify reset token before rendering reset form
 */
const verifyResetToken = async (token, email) => {
  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail || !token) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Token không hợp lệ hoặc đã hết hạn.');
  }

  const hashedToken = hashToken(token);

  const user = await prisma.user.findFirst({
    where: {
      email: normalizedEmail,
      passwordResetToken: hashedToken,
      passwordResetExpiry: { gt: new Date() },
    },
    select: { id: true, inGameName: true, isBanned: true, banUntil: true },
  });

  if (!user) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Token không hợp lệ hoặc đã hết hạn.');
  }

  const isActivelyBanned = user.isBanned && (!user.banUntil || new Date(user.banUntil) > new Date());
  if (isActivelyBanned) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Tài khoản đang bị khóa.');
  }

  return {
    valid: true,
    inGameName: user.inGameName,
  };
};

export const passwordResetService = {
  requestPasswordReset,
  resetPassword,
  verifyResetToken,
};
