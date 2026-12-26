// File: backend/server/service/voucher.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';

const normalizeDiscountType = (discountType) => {
  if (!discountType) return 'PERCENTAGE';
  const upper = String(discountType).trim().toUpperCase();
  // Backward compatibility alias for clients sending 'FIXED'
  if (upper === 'FIXED') return 'FIXED_COIN';
  if (upper !== 'PERCENTAGE' && upper !== 'FIXED_COIN') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Loại giảm giá không hợp lệ (PERCENTAGE hoặc FIXED_COIN)');
  }
  return upper;
};

const validateVoucherFields = ({
  discountType,
  discountValue,
  minOrderValue,
  maxDiscount,
  usageLimit,
  startDate,
  endDate,
}) => {
  const val = Number(discountValue);
  if (!Number.isFinite(val) || val <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Giá trị giảm giá phải lớn hơn 0');
  }
  if (discountType === 'PERCENTAGE' && val > 100) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Giảm giá theo % không được vượt quá 100');
  }
  if (minOrderValue !== null && minOrderValue !== undefined && Number(minOrderValue) < 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Giá trị đơn hàng tối thiểu không thể âm');
  }
  if (maxDiscount !== null && maxDiscount !== undefined && Number(maxDiscount) < 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Giảm tối đa không thể âm');
  }
  if (usageLimit !== null && usageLimit !== undefined && (!Number.isInteger(Number(usageLimit)) || Number(usageLimit) <= 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Giới hạn lượt sử dụng phải là số nguyên dương');
  }

  const parsedStart = startDate ? new Date(startDate) : null;
  const parsedEnd = endDate ? new Date(endDate) : null;
  if (parsedStart && Number.isNaN(parsedStart.getTime())) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Ngày bắt đầu không hợp lệ');
  }
  if (parsedEnd && Number.isNaN(parsedEnd.getTime())) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Ngày kết thúc không hợp lệ');
  }
  if (parsedStart && parsedEnd && parsedStart > parsedEnd) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Ngày bắt đầu phải trước ngày kết thúc');
  }

  return { parsedStart, parsedEnd };
};

/**
 * [Admin] List vouchers with safe pagination
 */
const getAllVouchers = async (query = {}) => {
  const { isActive } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });

  const where = {};
  if (isActive === 'true' || isActive === true) {
    where.isActive = true;
  } else if (isActive === 'false' || isActive === false) {
    where.isActive = false;
  }

  const [vouchers, total] = await Promise.all([
    prisma.voucher.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.voucher.count({ where }),
  ]);

  return {
    data: vouchers,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

const getVoucherById = async (voucherId) => {
  const voucher = await prisma.voucher.findUnique({
    where: { id: voucherId },
  });

  if (!voucher) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy mã giảm giá');
  }

  return voucher;
};

const createVoucher = async (voucherData) => {
  const {
    code,
    description,
    discountType,
    discountValue,
    minOrderValue,
    maxDiscount,
    usageLimit,
    isActive,
    startDate,
    endDate,
  } = voucherData || {};

  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!normalizedCode || normalizedCode.length > 50) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá không hợp lệ (1-50 ký tự)');
  }

  const normalizedType = normalizeDiscountType(discountType);
  const { parsedStart, parsedEnd } = validateVoucherFields({
    discountType: normalizedType,
    discountValue,
    minOrderValue,
    maxDiscount,
    usageLimit,
    startDate,
    endDate,
  });

  const existing = await prisma.voucher.findUnique({
    where: { code: normalizedCode },
    select: { id: true },
  });
  if (existing) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã tồn tại');
  }

  return prisma.voucher.create({
    data: {
      code: normalizedCode,
      description: description ? String(description).trim().slice(0, 255) : null,
      discountType: normalizedType,
      discountValue: Number(discountValue),
      minOrderValue: minOrderValue !== null && minOrderValue !== undefined && minOrderValue !== '' ? Number(minOrderValue) : null,
      maxDiscount: maxDiscount !== null && maxDiscount !== undefined && maxDiscount !== '' ? Number(maxDiscount) : null,
      usageLimit: usageLimit !== null && usageLimit !== undefined && usageLimit !== '' ? Number(usageLimit) : null,
      isActive: isActive !== false,
      startDate: parsedStart,
      endDate: parsedEnd,
    },
  });
};

const updateVoucher = async (voucherId, updateData = {}) => {
  const voucher = await getVoucherById(voucherId);

  const {
    code,
    description,
    discountType,
    discountValue,
    minOrderValue,
    maxDiscount,
    usageLimit,
    isActive,
    startDate,
    endDate,
  } = updateData;

  const finalType = discountType ? normalizeDiscountType(discountType) : voucher.discountType;
  const finalValue = discountValue !== undefined ? discountValue : parseFloat(voucher.discountValue);
  const finalStart = startDate !== undefined ? startDate : voucher.startDate;
  const finalEnd = endDate !== undefined ? endDate : voucher.endDate;

  const { parsedStart, parsedEnd } = validateVoucherFields({
    discountType: finalType,
    discountValue: finalValue,
    minOrderValue: minOrderValue !== undefined ? minOrderValue : voucher.minOrderValue,
    maxDiscount: maxDiscount !== undefined ? maxDiscount : voucher.maxDiscount,
    usageLimit: usageLimit !== undefined ? usageLimit : voucher.usageLimit,
    startDate: finalStart,
    endDate: finalEnd,
  });

  let normalizedCode;
  if (code !== undefined) {
    normalizedCode = String(code).trim().toUpperCase();
    if (!normalizedCode || normalizedCode.length > 50) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá không hợp lệ');
    }
    if (normalizedCode !== voucher.code) {
      const existing = await prisma.voucher.findUnique({
        where: { code: normalizedCode },
        select: { id: true },
      });
      if (existing) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã tồn tại');
      }
    }
  }

  return prisma.voucher.update({
    where: { id: voucherId },
    data: {
      ...(normalizedCode && { code: normalizedCode }),
      ...(description !== undefined && { description: description ? String(description).trim().slice(0, 255) : null }),
      ...(discountType !== undefined && { discountType: finalType }),
      ...(discountValue !== undefined && { discountValue: Number(discountValue) }),
      ...(minOrderValue !== undefined && {
        minOrderValue: minOrderValue !== null && minOrderValue !== '' ? Number(minOrderValue) : null,
      }),
      ...(maxDiscount !== undefined && {
        maxDiscount: maxDiscount !== null && maxDiscount !== '' ? Number(maxDiscount) : null,
      }),
      ...(usageLimit !== undefined && {
        usageLimit: usageLimit !== null && usageLimit !== '' ? Number(usageLimit) : null,
      }),
      ...(isActive !== undefined && { isActive: Boolean(isActive) }),
      ...(startDate !== undefined && { startDate: parsedStart }),
      ...(endDate !== undefined && { endDate: parsedEnd }),
    },
  });
};

const deleteVoucher = async (voucherId) => {
  await getVoucherById(voucherId);
  await prisma.voucher.delete({ where: { id: voucherId } });
  return { message: 'Xóa mã giảm giá thành công' };
};

/**
 * [Customer] Preview/validate a voucher code against orderTotal (in COIN)
 */
const validateVoucher = async (code, orderTotal) => {
  const normalizedCode = String(code || '').trim().toUpperCase();
  const numericOrderTotal = Number(orderTotal);

  if (!normalizedCode) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá là bắt buộc');
  }
  if (!Number.isFinite(numericOrderTotal) || numericOrderTotal <= 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tổng tiền đơn hàng không hợp lệ');
  }

  const voucher = await prisma.voucher.findUnique({
    where: { code: normalizedCode },
  });

  if (!voucher) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Mã giảm giá không tồn tại');
  }

  if (!voucher.isActive) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã hết hiệu lực');
  }

  const now = new Date();
  if (voucher.startDate && now < voucher.startDate) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá chưa có hiệu lực');
  }

  if (voucher.endDate && now > voucher.endDate) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã hết hạn');
  }

  if (voucher.usageLimit !== null && voucher.usageLimit !== undefined && voucher.usedCount >= voucher.usageLimit) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã hết lượt sử dụng');
  }

  if (voucher.minOrderValue !== null && voucher.minOrderValue !== undefined) {
    const minVal = parseFloat(voucher.minOrderValue);
    if (numericOrderTotal < minVal) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Đơn hàng phải từ ${minVal} xu để áp dụng mã này`
      );
    }
  }

  let discountAmount = 0;
  if (voucher.discountType === 'PERCENTAGE') {
    discountAmount = numericOrderTotal * (parseFloat(voucher.discountValue) / 100);
    if (voucher.maxDiscount !== null && voucher.maxDiscount !== undefined) {
      discountAmount = Math.min(discountAmount, parseFloat(voucher.maxDiscount));
    }
  } else {
    discountAmount = parseFloat(voucher.discountValue);
  }

  if (discountAmount > numericOrderTotal) {
    discountAmount = numericOrderTotal;
  }

  const roundedDiscount = Math.max(0, Math.round(discountAmount));

  return {
    valid: true,
    voucher: {
      id: voucher.id,
      code: voucher.code,
      discountType: voucher.discountType,
      discountValue: voucher.discountValue,
    },
    discountAmount: roundedDiscount,
    finalTotal: Math.max(0, Math.round(numericOrderTotal - roundedDiscount)),
  };
};

/**
 * Atomically increment voucher usage count with usageLimit guard
 */
const useVoucher = async (voucherId, tx = prisma) => {
  const voucher = await tx.voucher.findUnique({ where: { id: voucherId } });
  if (!voucher) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy mã giảm giá');
  }

  if (voucher.usageLimit !== null && voucher.usageLimit !== undefined) {
    const result = await tx.voucher.updateMany({
      where: { id: voucherId, isActive: true, usedCount: { lt: voucher.usageLimit } },
      data: { usedCount: { increment: 1 } },
    });
    if (result.count !== 1) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã hết lượt sử dụng');
    }
    return tx.voucher.findUnique({ where: { id: voucherId } });
  }

  return tx.voucher.update({
    where: { id: voucherId },
    data: { usedCount: { increment: 1 } },
  });
};

export const voucherService = {
  getAllVouchers,
  getVoucherById,
  createVoucher,
  updateVoucher,
  deleteVoucher,
  validateVoucher,
  useVoucher,
};
