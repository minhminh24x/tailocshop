// File: backend/server/service/user.service.js
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { emailService } from './email.service.js';
import { parsePagination } from '../utils/pagination.js';
import { sanitizeEmail, sanitizeInGameName, sanitizeUserResponse } from '../utils/sanitize.js';
import { revokeUserSessionsBefore } from '../lib/cache.js';

const BCRYPT_ROUNDS = 12;

/**
 * Validate password strength consistently across registration, change, and reset
 * @param {string} password
 * @returns {string[]}
 */
export const validatePasswordStrength = (password) => {
  const errors = [];

  if (!password || typeof password !== 'string' || password.length < 8) {
    errors.push('Mật khẩu phải có ít nhất 8 ký tự');
  }
  if (!/[A-Z]/.test(password || '')) {
    errors.push('Cần có ít nhất 1 chữ HOA');
  }
  if (!/[a-z]/.test(password || '')) {
    errors.push('Cần có ít nhất 1 chữ thường');
  }
  if (!/[0-9]/.test(password || '')) {
    errors.push('Cần có ít nhất 1 số');
  }
  if (!/[!@#$%^&*(),.?":{}|<>_\-+=[\]\\/;'`~]/.test(password || '')) {
    errors.push('Cần có ít nhất 1 ký tự đặc biệt (!@#$%^&*...)');
  }

  return errors;
};

/**
 * Generate a cryptographically strong temporary password satisfying all strength rules
 */
const generateTemporaryPassword = () => {
  const core = crypto.randomBytes(9).toString('base64url'); // 12 high-entropy chars
  return `Tl!9${core}`;
};

/**
 * [Admin] Create a Staff / Supplier / Manager account
 */
const adminCreateUser = async (userData) => {
  const normalizedEmail = sanitizeEmail(userData.email);
  const cleanInGameName = sanitizeInGameName(userData.inGameName);
  const { role } = userData;

  if (!normalizedEmail) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email không hợp lệ');
  }
  if (cleanInGameName.length < 2) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tên in-game phải có ít nhất 2 ký tự');
  }

  const existingUser = await prisma.user.findFirst({
    where: {
      OR: [{ email: normalizedEmail }, { inGameName: cleanInGameName }],
    },
    select: { id: true },
  });
  if (existingUser) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email hoặc Tên in-game đã tồn tại');
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, BCRYPT_ROUNDS);

  const newUser = await prisma.user.create({
    data: {
      email: normalizedEmail,
      inGameName: cleanInGameName,
      passwordHash,
      role,
      mustChangePassword: true,
    },
    select: {
      id: true,
      email: true,
      inGameName: true,
      role: true,
      isBanned: true,
      mustChangePassword: true,
      createdAt: true,
    },
  });

  let emailSent = true;
  try {
    await emailService.sendTemporaryPasswordEmail(normalizedEmail, cleanInGameName, temporaryPassword);
  } catch (emailError) {
    emailSent = false;
    console.warn(`[User] Created ${normalizedEmail}, but temp password email failed: ${emailError.message}`);
  }

  return {
    ...newUser,
    emailSent,
  };
};

/**
 * [User] Change own password, clear reset tokens, and revoke older sessions
 */
const changeMyPassword = async (userId, passwordData) => {
  const { oldPassword, newPassword } = passwordData;

  const user = await prisma.user.findUnique({
    where: { id: userId },
  });
  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy người dùng');
  }

  const isPasswordMatch = await bcrypt.compare(oldPassword, user.passwordHash);
  if (!isPasswordMatch) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mật khẩu cũ không chính xác');
  }

  const passwordErrors = validatePasswordStrength(newPassword);
  if (passwordErrors.length > 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Mật khẩu yếu: ${passwordErrors.join(', ')}`);
  }

  const isSameAsOld = await bcrypt.compare(newPassword, user.passwordHash);
  if (isSameAsOld) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mật khẩu mới không được trùng với mật khẩu hiện tại');
  }

  const newPasswordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);

  await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: newPasswordHash,
      mustChangePassword: false,
      passwordResetToken: null,
      passwordResetExpiry: null,
    },
  });

  // Revoke any pre-existing sessions issued before password change
  revokeUserSessionsBefore(userId);
};

/**
 * [Admin] List users with safe pagination, search, role filters, and ban status
 */
const adminGetUsers = async (query = {}) => {
  const { roles, search } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });

  const whereClause = {};

  if (roles) {
    const validRoles = new Set(['ADMIN', 'MANAGER', 'STAFF', 'SUPPLIER', 'CUSTOMER']);
    const roleArray = (Array.isArray(roles) ? roles : String(roles).split(','))
      .map((r) => r.trim().toUpperCase())
      .filter((r) => validRoles.has(r));
    if (roleArray.length > 0) {
      whereClause.role = { in: roleArray };
    }
  }

  if (search && String(search).trim()) {
    const keyword = String(search).trim();
    whereClause.OR = [
      { email: { contains: keyword, mode: 'insensitive' } },
      { inGameName: { contains: keyword, mode: 'insensitive' } },
    ];
  }

  const [total, users] = await Promise.all([
    prisma.user.count({ where: whereClause }),
    prisma.user.findMany({
      where: whereClause,
      select: {
        id: true,
        email: true,
        inGameName: true,
        role: true,
        isBanned: true,
        banReason: true,
        banUntil: true,
        bannedAt: true,
        createdAt: true,
        totalSpentCoin: true,
        vipLevel: {
          select: {
            level: true,
            name: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
  ]);

  return {
    data: users,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

/**
 * [Admin] User detail (strips passwordHash + reset tokens, includes submission details)
 */
const adminGetUserDetail = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      vipLevel: true,
      orders: {
        orderBy: { createdAt: 'desc' },
        take: 20,
      },
      supplierSubmissions: {
        orderBy: { createdAt: 'desc' },
        take: 20,
        include: {
          supplierSubmissionDetails: {
            select: { id: true, quantity: true, unit: true, finalPricePerUnitCoin: true },
          },
        },
      },
      handledOrders: {
        orderBy: { createdAt: 'desc' },
        take: 20,
      },
    },
  });

  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy người dùng');
  }

  return sanitizeUserResponse(user);
};

/**
 * [Admin] Ban / Unban user + immediately revoke active sessions when banning
 */
const adminBanUser = async (userId, banData) => {
  const { banned, reason, banUntil } = banData;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true },
  });

  if (!user) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy người dùng');
  }

  if (user.role === 'ADMIN') {
    throw new ApiError(httpStatus.FORBIDDEN, 'Không thể ban Admin');
  }

  const isBanning = Boolean(banned);
  let parsedBanUntil = null;
  if (isBanning && banUntil) {
    parsedBanUntil = new Date(banUntil);
    if (Number.isNaN(parsedBanUntil.getTime())) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Ngày hết hạn khóa không hợp lệ');
    }
  }

  const updatedUser = await prisma.user.update({
    where: { id: userId },
    data: {
      isBanned: isBanning,
      banReason: isBanning ? (String(reason || '').trim() || 'Vi phạm quy định') : null,
      bannedAt: isBanning ? new Date() : null,
      banUntil: parsedBanUntil,
    },
    select: {
      id: true,
      email: true,
      inGameName: true,
      role: true,
      isBanned: true,
      banReason: true,
      banUntil: true,
      bannedAt: true,
    },
  });

  if (isBanning) {
    revokeUserSessionsBefore(userId);
  }

  return updatedUser;
};

export const userService = {
  adminCreateUser,
  changeMyPassword,
  adminGetUsers,
  adminGetUserDetail,
  adminBanUser,
};
