// File: backend/server/service/supplierSubmission.service.js
import httpStatus from 'http-status';
import pkg from '@prisma/client';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { UNIT_MULTIPLIER } from '../utils/unitConstants.js';

const { Prisma } = pkg;
const Decimal = Prisma.Decimal;

/**
 * Create a supplier stock submission
 */
const createSubmission = async (supplierUserId, submissionData) => {
  const { details, supplierNotes } = submissionData;

  const supplier = await prisma.user.findFirst({
    where: { id: supplierUserId, role: 'SUPPLIER' },
    select: { id: true },
  });
  if (!supplier) {
    throw new ApiError(httpStatus.FORBIDDEN, 'User không có quyền Supplier');
  }

  // Verify all unique Item IDs exist and support the chosen unit
  const uniqueItemIds = Array.from(new Set(details.map((d) => d.itemId)));
  const items = await prisma.item.findMany({
    where: { id: { in: uniqueItemIds } },
    select: { id: true, name: true, isActive: true, allowedUnits: true },
  });

  if (items.length !== uniqueItemIds.length) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Một hoặc nhiều Item ID không tồn tại');
  }

  const itemsMap = new Map(items.map((item) => [item.id, item]));
  let totalValue = new Decimal(0);

  for (const detail of details) {
    const item = itemsMap.get(detail.itemId);
    if (!item.isActive) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Vật phẩm "${item.name}" đã ngừng hoạt động`);
    }
    const allowedUnits = item.allowedUnits?.length ? item.allowedUnits : ['PIECE'];
    if (!allowedUnits.includes(detail.unit)) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Vật phẩm "${item.name}" không hỗ trợ đơn vị "${detail.unit}"`
      );
    }

    totalValue = totalValue.add(
      new Decimal(detail.suggestedPricePerUnitCoin).times(detail.quantity)
    );
  }

  return prisma.supplierSubmission.create({
    data: {
      supplierUserId,
      supplierNotes: supplierNotes || null,
      totalValueCoin: totalValue,
      status: 'PENDING',
      supplierSubmissionDetails: {
        createMany: {
          data: details.map((d) => ({
            itemId: d.itemId,
            quantity: d.quantity,
            unit: d.unit,
            suggestedPricePerUnitCoin: d.suggestedPricePerUnitCoin,
            finalPricePerUnitCoin: 0,
          })),
        },
      },
    },
    include: {
      supplierSubmissionDetails: true,
    },
  });
};

/**
 * Approve supplier submission (atomic concurrency-safe status lock + multi-unit PIECE stock increment)
 */
const approveSubmission = async (submissionId, adminUserId, approvalData) => {
  const { adminNotes, finalPrices } = approvalData;

  return prisma.$transaction(async (tx) => {
    const submission = await tx.supplierSubmission.findUnique({
      where: { id: submissionId },
      include: {
        supplierSubmissionDetails: true,
      },
    });

    if (!submission) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy phiếu nhập');
    }
    if (submission.supplierUserId === adminUserId) {
      throw new ApiError(httpStatus.FORBIDDEN, 'Không thể tự duyệt phiếu nhập hàng của chính mình');
    }
    if (submission.status !== 'PENDING') {
      throw new ApiError(httpStatus.BAD_REQUEST, `Không thể duyệt phiếu ở trạng thái ${submission.status}`);
    }
    if (submission.supplierSubmissionDetails.length !== finalPrices.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Số lượng giá chốt không khớp với số lượng chi tiết phiếu');
    }

    const priceByDetailId = new Map(finalPrices.map((p) => [p.detailId, p.finalPricePerUnitCoin]));
    let totalFinalValue = new Decimal(0);

    // Pre-validate all prices & aggregate PIECE increments per unique itemId
    const piecesByItemId = new Map();
    const validatedDetails = [];

    for (const detail of submission.supplierSubmissionDetails) {
      if (!priceByDetailId.has(detail.id)) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Thiếu giá chốt cho chi tiết ${detail.id}`);
      }

      const finalPrice = new Decimal(priceByDetailId.get(detail.id));
      if (finalPrice.isNegative()) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Giá chốt không thể âm');
      }

      totalFinalValue = totalFinalValue.add(finalPrice.times(detail.quantity));

      const unitMultiplier = UNIT_MULTIPLIER[detail.unit] || 1;
      const piecesToAdd = detail.quantity * unitMultiplier;
      piecesByItemId.set(detail.itemId, (piecesByItemId.get(detail.itemId) || 0) + piecesToAdd);

      validatedDetails.push({ detail, finalPrice });
    }

    // Atomically transition PENDING -> APPROVED first so concurrent requests cannot double-increment stock
    const claimResult = await tx.supplierSubmission.updateMany({
      where: { id: submissionId, status: 'PENDING' },
      data: {
        status: 'APPROVED',
        approvedByUserId: adminUserId,
        adminNotes: adminNotes || null,
        totalValueCoin: totalFinalValue,
      },
    });

    if (claimResult.count !== 1) {
      throw new ApiError(httpStatus.CONFLICT, 'Phiếu nhập đã được xử lý bởi thao tác khác');
    }

    // Update detail final prices
    for (const { detail, finalPrice } of validatedDetails) {
      await tx.supplierSubmissionDetail.update({
        where: { id: detail.id },
        data: { finalPricePerUnitCoin: finalPrice },
      });
    }

    // Increment Item stock by PIECEs (sorted by itemId to avoid deadlocks) and record accurate InventoryLog
    const sortedItemIds = Array.from(piecesByItemId.keys()).sort();
    for (const itemId of sortedItemIds) {
      const piecesToAdd = piecesByItemId.get(itemId);
      const updatedItem = await tx.item.update({
        where: { id: itemId },
        data: { stockQuantity: { increment: piecesToAdd } },
        select: { stockQuantity: true },
      });

      await tx.inventoryLog.create({
        data: {
          itemId,
          userId: adminUserId,
          quantityChange: piecesToAdd,
          newStockQuantity: updatedItem.stockQuantity,
          reason: 'SUPPLIER_SUBMISSION_APPROVED',
          notes: `Nhập kho từ phiếu nhà cung cấp ${submission.id}`,
        },
      });
    }

    return tx.supplierSubmission.findUnique({
      where: { id: submissionId },
      include: {
        supplierSubmissionDetails: true,
      },
    });
  });
};

/**
 * Reject a pending supplier submission (concurrency-safe)
 */
const rejectSubmission = async (submissionId, adminUserId, adminNotes) => {
  const submission = await prisma.supplierSubmission.findUnique({
    where: { id: submissionId },
  });

  if (!submission) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy phiếu nhập');
  }
  if (submission.supplierUserId === adminUserId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Không thể tự từ chối phiếu nhập hàng của chính mình');
  }
  if (submission.status !== 'PENDING') {
    throw new ApiError(httpStatus.BAD_REQUEST, `Không thể từ chối phiếu ở trạng thái ${submission.status}`);
  }

  const claimResult = await prisma.supplierSubmission.updateMany({
    where: { id: submissionId, status: 'PENDING' },
    data: {
      status: 'REJECTED',
      approvedByUserId: adminUserId,
      adminNotes: adminNotes || null,
    },
  });

  if (claimResult.count !== 1) {
    throw new ApiError(httpStatus.CONFLICT, 'Phiếu nhập đã được xử lý bởi thao tác khác');
  }

  return prisma.supplierSubmission.findUnique({
    where: { id: submissionId },
  });
};

/**
 * List submissions (Supplier sees only their own; Admin/Manager/Staff sees all)
 */
const getSubmissions = async (user, filters = {}) => {
  const where = {};
  if (filters.status && ['PENDING', 'APPROVED', 'REJECTED'].includes(filters.status)) {
    where.status = filters.status;
  }

  if (user.role === 'SUPPLIER') {
    where.supplierUserId = user.id;
  }

  return prisma.supplierSubmission.findMany({
    where,
    include: {
      supplier: { select: { inGameName: true, id: true } },
      approvedBy: { select: { inGameName: true, id: true } },
      supplierSubmissionDetails: {
        include: {
          item: { select: { id: true, name: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
};

/**
 * Get single submission detail (IDOR protected for SUPPLIER)
 */
const getSubmissionById = async (submissionId, user) => {
  const submission = await prisma.supplierSubmission.findUnique({
    where: { id: submissionId },
    include: {
      supplier: { select: { inGameName: true, id: true } },
      approvedBy: { select: { inGameName: true, id: true } },
      supplierSubmissionDetails: {
        include: {
          item: { select: { name: true, thumbnailImageUrl: true, allowedUnits: true, baseUnit: true } },
        },
      },
    },
  });

  if (!submission) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy phiếu');
  }

  if (user.role === 'SUPPLIER' && submission.supplierUserId !== user.id) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Không có quyền xem phiếu này');
  }

  return submission;
};

export const supplierSubmissionService = {
  createSubmission,
  approveSubmission,
  rejectSubmission,
  getSubmissions,
  getSubmissionById,
};
