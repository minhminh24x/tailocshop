// File: backend/server/service/inventory.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { UNIT_MULTIPLIER } from '../utils/unitConstants.js';
import { emitLowStockAlert } from '../lib/socket.js';

const LOW_STOCK_THRESHOLD = 10;

/**
 * Get paginated real inventory movement logs
 */
const getInventoryLogs = async (query = {}) => {
  const { itemId, reason } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 30, maxLimit: 100 });

  const where = {};
  if (itemId) where.itemId = itemId;
  if (reason && ['SUPPLIER_SUBMISSION_APPROVED', 'ORDER_FULFILLED', 'ADMIN_ADJUSTMENT'].includes(reason)) {
    where.reason = reason;
  }

  const [logs, total] = await Promise.all([
    prisma.inventoryLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      include: {
        item: {
          select: { id: true, name: true, slug: true, baseUnit: true, allowedUnits: true },
        },
        user: {
          select: { id: true, inGameName: true, role: true },
        },
        order: {
          select: { id: true, orderNumber: true },
        },
      },
    }),
    prisma.inventoryLog.count({ where }),
  ]);

  return {
    data: logs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

/**
 * Atomically adjust item stock (positive or negative) and log audit trail
 */
const adjustStock = async (adminUserId, { itemId, quantityChange, unit = 'PIECE', notes }) => {
  if (!Number.isInteger(quantityChange) || quantityChange === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Số lượng điều chỉnh phải là số nguyên khác 0');
  }

  const multiplier = UNIT_MULTIPLIER[unit];
  if (!multiplier) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Đơn vị "${unit}" không hợp lệ`);
  }

  const pieceDelta = quantityChange * multiplier;

  const result = await prisma.$transaction(async (tx) => {
    const item = await tx.item.findUnique({
      where: { id: itemId },
      select: { id: true, name: true, stockQuantity: true },
    });

    if (!item) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy vật phẩm');
    }

    if (pieceDelta < 0) {
      const absDelta = Math.abs(pieceDelta);
      const updated = await tx.item.updateMany({
        where: { id: itemId, stockQuantity: { gte: absDelta } },
        data: { stockQuantity: { decrement: absDelta } },
      });
      if (updated.count !== 1) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Tồn kho hiện tại (${item.stockQuantity} PIECE) không đủ để trừ ${absDelta} PIECE`
        );
      }
    } else {
      await tx.item.update({
        where: { id: itemId },
        data: { stockQuantity: { increment: pieceDelta } },
      });
    }

    const refreshed = await tx.item.findUnique({
      where: { id: itemId },
      select: { id: true, name: true, stockQuantity: true },
    });

    const log = await tx.inventoryLog.create({
      data: {
        itemId,
        userId: adminUserId,
        quantityChange: pieceDelta,
        newStockQuantity: refreshed.stockQuantity,
        reason: 'ADMIN_ADJUSTMENT',
        notes: notes ? String(notes).trim() : `Điều chỉnh thủ công (${quantityChange > 0 ? '+' : ''}${quantityChange} ${unit})`,
      },
      include: {
        item: { select: { id: true, name: true } },
        user: { select: { id: true, inGameName: true } },
      },
    });

    return { item: refreshed, log };
  });

  if (result.item.stockQuantity <= LOW_STOCK_THRESHOLD) {
    try {
      emitLowStockAlert(result.item);
    } catch {
      // Fail-safe
    }
  }

  return result;
};

export const inventoryService = {
  getInventoryLogs,
  adjustStock,
};
