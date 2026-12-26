// File: backend/server/service/order.service.js
import crypto from 'crypto';
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { DEFAULT_TIMESLOT_ID } from '../utils/constants.js';
import { UNIT_MULTIPLIER, calculatePriceForUnit } from '../utils/unitConstants.js';
import { parsePagination } from '../utils/pagination.js';
import { sanitizeInGameName } from '../utils/sanitize.js';
import {
  emitNewOrder as socketEmitNewOrder,
  emitOrderStatusChange as socketEmitOrderStatusChange,
  emitLowStockAlert as socketEmitLowStockAlert,
} from '../lib/socket.js';
import { emailService } from './email.service.js';

const LOW_STOCK_THRESHOLD = 10;

// Round monetary decimal values safely to 2 decimal places
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

const ORDER_STATUS_FLOW = ['PENDING', 'PREPARING', 'READY_FOR_DELIVERY', 'COMPLETED'];

const ALLOWED_STATUS_TRANSITIONS = {
  PENDING: ['PREPARING', 'CANCELLED'],
  PREPARING: ['READY_FOR_DELIVERY', 'CANCELLED'],
  READY_FOR_DELIVERY: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

const emitNewOrder = (order) => {
  try {
    socketEmitNewOrder(order);
  } catch (e) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[Socket.io] Failed to emit new order:', e.message);
    }
  }
};

const emitOrderStatusChange = (order) => {
  try {
    socketEmitOrderStatusChange(order);
  } catch (e) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[Socket.io] Failed to emit order status:', e.message);
    }
  }
};

const emitLowStockAlert = (item) => {
  try {
    socketEmitLowStockAlert(item);
  } catch (e) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[Socket.io] Failed to emit low stock alert:', e.message);
    }
  }
};

/**
 * Recalculate and update user's VIP level based on cumulative totalSpentCoin
 */
const updateUserVipLevel = async (tx, userId, newTotalSpent) => {
  const totalSpentFloat = parseFloat(newTotalSpent) || 0;

  const allVipLevels = await tx.vipLevel.findMany({
    orderBy: { coinThreshold: 'desc' },
  });

  let newVipLevelInt = 0;
  for (const level of allVipLevels) {
    const threshold = parseFloat(level.coinThreshold) || 0;
    if (totalSpentFloat >= threshold) {
      newVipLevelInt = level.level;
      break;
    }
  }

  await tx.user.update({
    where: { id: userId },
    data: { vipLevelInt: newVipLevelInt },
  });
};

/**
 * Generate daily sequential order number (YYMMDD + 4-digit sequence, with collision suffix fallback)
 */
const generateOrderNumber = async (tx, attempt = 0) => {
  const now = new Date();
  const vietnamTime = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const year = vietnamTime.getFullYear().toString().slice(-2);
  const month = (vietnamTime.getMonth() + 1).toString().padStart(2, '0');
  const day = vietnamTime.getDate().toString().padStart(2, '0');
  const datePrefix = `${year}${month}${day}`;

  const lastOrderToday = await tx.order.findFirst({
    where: { orderNumber: { startsWith: datePrefix } },
    orderBy: { orderNumber: 'desc' },
    select: { orderNumber: true },
  });

  let newSequence = 1;
  if (lastOrderToday?.orderNumber) {
    const seqPart = lastOrderToday.orderNumber.slice(6, 10);
    const parsed = parseInt(seqPart, 10);
    if (Number.isFinite(parsed)) {
      newSequence = parsed + 1 + attempt;
    }
  }

  if (attempt >= 2) {
    const randSuffix = crypto.randomInt(10, 99);
    return `${datePrefix}${newSequence.toString().padStart(4, '0')}${randSuffix}`;
  }

  return `${datePrefix}${newSequence.toString().padStart(4, '0')}`;
};

/**
 * Validate and compute voucher discount inside a transaction with atomic usageLimit increment
 */
const applyVoucherInTransaction = async (tx, voucherCode, subTotalCoin, afterVipCoin) => {
  const normalizedCode = String(voucherCode).trim().toUpperCase();
  const voucher = await tx.voucher.findUnique({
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

  if (voucher.minOrderValue !== null && voucher.minOrderValue !== undefined) {
    const minVal = parseFloat(voucher.minOrderValue);
    if (subTotalCoin < minVal) {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        `Đơn hàng phải từ ${minVal} xu để áp dụng mã ${voucher.code}`
      );
    }
  }

  // Atomic concurrency-safe usageLimit increment
  if (voucher.usageLimit !== null && voucher.usageLimit !== undefined) {
    if (voucher.usageLimit <= 0) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã hết lượt sử dụng');
    }
    const updated = await tx.voucher.updateMany({
      where: {
        id: voucher.id,
        isActive: true,
        usedCount: { lt: voucher.usageLimit },
      },
      data: { usedCount: { increment: 1 } },
    });
    if (updated.count !== 1) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Mã giảm giá đã hết lượt sử dụng');
    }
  } else {
    await tx.voucher.update({
      where: { id: voucher.id },
      data: { usedCount: { increment: 1 } },
    });
  }

  let discountAmount = 0;
  if (voucher.discountType === 'PERCENTAGE') {
    discountAmount = round2(subTotalCoin * (parseFloat(voucher.discountValue) / 100));
    if (voucher.maxDiscount !== null && voucher.maxDiscount !== undefined) {
      discountAmount = Math.min(discountAmount, parseFloat(voucher.maxDiscount));
    }
  } else {
    discountAmount = parseFloat(voucher.discountValue) || 0;
  }

  discountAmount = Math.max(0, Math.min(Math.round(discountAmount), Math.max(0, afterVipCoin)));

  return {
    voucherId: voucher.id,
    code: voucher.code,
    discountAmount,
  };
};

/**
 * Create a new order with:
 * - Atomic concurrency-safe PIECE stock deduction (aggregated across duplicate itemIds)
 * - Active-item validation & multi-unit validation
 * - Atomic voucher validation & redemption
 * - Accurate PIECE-based InventoryLog & low-stock alerts
 * - Order-number collision retries
 */
const createOrder = async (userId, orderData) => {
  const {
    items,
    inGameName,
    deliveryTimeSlotId,
    preferredCurrency = 'COIN',
    voucherCode,
    notes,
  } = orderData;

  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Giỏ hàng không được rỗng');
  }

  const cleanInGameName = sanitizeInGameName(inGameName);
  if (!cleanInGameName) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Vui lòng nhập tên trong game');
  }

  if (!deliveryTimeSlotId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Vui lòng chọn khung giờ giao hàng');
  }

  if (!['COIN', 'USD'].includes(preferredCurrency)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Vui lòng chọn loại tiền tệ ưu tiên (COIN hoặc USD)');
  }

  const MAX_RETRIES = 3;
  let lastError;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const txResult = await prisma.$transaction(async (tx) => {
        const newOrderNumber = await generateOrderNumber(tx, attempt);

        const user = await tx.user.findUnique({
          where: { id: userId },
          include: { vipLevel: true },
        });
        if (!user) {
          throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy tài khoản người dùng');
        }

        // Validate delivery time slot (ensure default fallback slot exists if requested)
        if (deliveryTimeSlotId === DEFAULT_TIMESLOT_ID) {
          await tx.deliveryTimeSlot.upsert({
            where: { id: DEFAULT_TIMESLOT_ID },
            update: {},
            create: {
              id: DEFAULT_TIMESLOT_ID,
              displayText: 'Giao hàng sớm nhất có thể',
              isActive: true,
              dayOfWeek: 0,
              startTime: '00:00',
              endTime: '23:59',
            },
          });
        } else {
          const timeSlot = await tx.deliveryTimeSlot.findFirst({
            where: { id: deliveryTimeSlotId, isActive: true },
          });
          if (!timeSlot) {
            throw new ApiError(
              httpStatus.BAD_REQUEST,
              'Khung giờ bạn chọn không còn hợp lệ. Vui lòng chọn lại.'
            );
          }
        }

        // Fetch unique items once
        const uniqueItemIds = Array.from(new Set(items.map((item) => item.itemId)));
        const dbItems = await tx.item.findMany({
          where: { id: { in: uniqueItemIds } },
        });
        const itemsMap = new Map(dbItems.map((item) => [item.id, item]));

        let subTotalCoin = 0;
        let subTotalUsd = 0;
        const orderDetailsData = [];

        // Aggregate total PIECE deductions per unique itemId (handles duplicate itemIds across units)
        const piecesByItemId = new Map();

        for (const cartItem of items) {
          if (!Number.isInteger(cartItem.quantity) || cartItem.quantity <= 0) {
            throw new ApiError(httpStatus.BAD_REQUEST, 'Số lượng vật phẩm phải là số nguyên dương');
          }

          const dbItem = itemsMap.get(cartItem.itemId);
          if (!dbItem) {
            throw new ApiError(httpStatus.NOT_FOUND, `Vật phẩm với ID ${cartItem.itemId} không tồn tại.`);
          }

          if (!dbItem.isActive) {
            throw new ApiError(httpStatus.BAD_REQUEST, `Vật phẩm "${dbItem.name}" hiện đã ngừng bán.`);
          }

          const purchaseUnit = cartItem.unit || dbItem.baseUnit || 'PIECE';
          const unitMultiplier = UNIT_MULTIPLIER[purchaseUnit];
          if (!unitMultiplier) {
            throw new ApiError(httpStatus.BAD_REQUEST, `Đơn vị "${purchaseUnit}" không hợp lệ.`);
          }

          const allowedUnits = dbItem.allowedUnits?.length ? dbItem.allowedUnits : ['PIECE'];
          if (!allowedUnits.includes(purchaseUnit)) {
            throw new ApiError(
              httpStatus.BAD_REQUEST,
              `Vật phẩm "${dbItem.name}" không hỗ trợ đơn vị "${purchaseUnit}". Cho phép: ${allowedUnits.join(', ')}`
            );
          }

          const piecesToDeduct = cartItem.quantity * unitMultiplier;
          const prevTotal = piecesByItemId.get(dbItem.id) || 0;
          const newTotal = prevTotal + piecesToDeduct;

          if (dbItem.stockQuantity < newTotal) {
            const stockInUnit = Math.floor(dbItem.stockQuantity / unitMultiplier);
            throw new ApiError(
              httpStatus.BAD_REQUEST,
              `Vật phẩm "${dbItem.name}" không đủ số lượng (còn ${stockInUnit} ${purchaseUnit}).`
            );
          }
          piecesByItemId.set(dbItem.id, newTotal);

          const basePriceCoin = parseFloat(dbItem.basePriceCoin) || parseFloat(dbItem.priceCoin) || 0;
          const basePriceUsd = parseFloat(dbItem.basePriceUsd) || parseFloat(dbItem.priceUsd) || 0;
          const baseUnit = dbItem.baseUnit || 'PIECE';

          const pricePerUnitCoin = calculatePriceForUnit(basePriceCoin, baseUnit, purchaseUnit);
          const pricePerUnitUsd = calculatePriceForUnit(basePriceUsd, baseUnit, purchaseUnit);

          let price = 0;
          let currencyForThisItem = 'COIN';

          if (preferredCurrency === 'USD' && pricePerUnitUsd > 0) {
            price = pricePerUnitUsd;
            currencyForThisItem = 'USD';
            subTotalUsd = round2(subTotalUsd + round2(price * cartItem.quantity));
          } else if (pricePerUnitCoin > 0) {
            price = pricePerUnitCoin;
            currencyForThisItem = 'COIN';
            subTotalCoin = round2(subTotalCoin + round2(price * cartItem.quantity));
          } else if (pricePerUnitUsd > 0) {
            price = pricePerUnitUsd;
            currencyForThisItem = 'USD';
            subTotalUsd = round2(subTotalUsd + round2(price * cartItem.quantity));
          } else {
            throw new ApiError(httpStatus.BAD_REQUEST, `Vật phẩm "${dbItem.name}" không có thông tin giá.`);
          }

          const lineTotal = round2(price * cartItem.quantity);
          orderDetailsData.push({
            itemId: dbItem.id,
            quantity: cartItem.quantity,
            priceAtPurchase: price,
            unitAtPurchase: purchaseUnit,
            currencyAtPurchase: currencyForThisItem,
            totalLineAmount: lineTotal,
          });
        }

        // VIP discount applies to the COIN portion of the order
        const vipDiscountPercent = user.vipLevel?.discountPercent || 0;
        const vipDiscountAmountCoin = round2(subTotalCoin * (vipDiscountPercent / 100));
        const afterVipCoin = Math.max(0, round2(subTotalCoin - vipDiscountAmountCoin));

        // Optional voucher redemption (atomic inside transaction)
        let voucherApplied = null;
        let voucherDiscountCoin = 0;
        if (voucherCode && String(voucherCode).trim() !== '') {
          if (subTotalCoin <= 0) {
            throw new ApiError(
              httpStatus.BAD_REQUEST,
              'Mã giảm giá chỉ áp dụng cho phần thanh toán bằng Xu.'
            );
          }
          voucherApplied = await applyVoucherInTransaction(tx, voucherCode, subTotalCoin, afterVipCoin);
          voucherDiscountCoin = voucherApplied.discountAmount;
        }

        const totalAmountCoin = Math.ceil(Math.max(0, round2(afterVipCoin - voucherDiscountCoin)));
        const totalAmountUsd = round2(subTotalUsd);

        // Combine user notes with auditable voucher note if voucher was applied
        const noteParts = [];
        if (notes && String(notes).trim()) {
          noteParts.push(String(notes).trim());
        }
        if (voucherApplied) {
          noteParts.push(`[Voucher: ${voucherApplied.code} -${voucherApplied.discountAmount} Xu]`);
        }
        const finalNotes = noteParts.length > 0 ? noteParts.join(' | ') : null;

        // Atomic stock deduction sorted by itemId ascending to eliminate lock-order deadlocks
        const sortedItemIds = Array.from(piecesByItemId.keys()).sort();
        const deductedStockSnapshots = [];

        for (const itemId of sortedItemIds) {
          const totalPieces = piecesByItemId.get(itemId);
          const dbItem = itemsMap.get(itemId);

          const updateResult = await tx.item.updateMany({
            where: {
              id: itemId,
              isActive: true,
              stockQuantity: { gte: totalPieces },
            },
            data: {
              stockQuantity: { decrement: totalPieces },
            },
          });

          if (updateResult.count !== 1) {
            throw new ApiError(
              httpStatus.BAD_REQUEST,
              `Vật phẩm "${dbItem.name}" vừa hết hàng hoặc không đủ tồn kho. Vui lòng thử lại.`
            );
          }

          const refreshedItem = await tx.item.findUnique({
            where: { id: itemId },
            select: { id: true, name: true, stockQuantity: true },
          });

          deductedStockSnapshots.push({
            id: refreshedItem.id,
            name: refreshedItem.name,
            piecesDeducted: totalPieces,
            newStockQuantity: refreshedItem.stockQuantity,
          });
        }

        // Create order + orderDetails
        const createdOrder = await tx.order.create({
          data: {
            orderNumber: newOrderNumber,
            customerUserId: userId,
            inGameName: cleanInGameName,
            status: 'PENDING',
            paymentStatus: 'UNPAID',
            deliveryTimeSlotId,
            subTotalCoin,
            vipDiscountAmountCoin,
            totalAmountCoin,
            subTotalUsd,
            totalAmountUsd,
            notes: finalNotes,
            pendingAt: new Date(),
            orderDetails: {
              createMany: {
                data: orderDetailsData,
              },
            },
          },
          include: {
            orderDetails: true,
          },
        });

        // Write accurate PIECE-based inventory logs for every deducted item
        for (const snap of deductedStockSnapshots) {
          await tx.inventoryLog.create({
            data: {
              itemId: snap.id,
              userId,
              orderId: createdOrder.id,
              quantityChange: -snap.piecesDeducted,
              newStockQuantity: snap.newStockQuantity,
              reason: 'ORDER_FULFILLED',
              notes: `Xuất kho cho đơn hàng #${createdOrder.orderNumber}`,
            },
          });
        }

        return {
          order: {
            ...createdOrder,
            voucherApplied,
          },
          lowStockItems: deductedStockSnapshots.filter((s) => s.newStockQuantity <= LOW_STOCK_THRESHOLD),
        };
      });

      // Emit real-time notifications outside transaction
      emitNewOrder(txResult.order);
      for (const lowItem of txResult.lowStockItems) {
        emitLowStockAlert({
          id: lowItem.id,
          name: lowItem.name,
          stockQuantity: lowItem.newStockQuantity,
        });
      }

      return txResult.order;
    } catch (error) {
      lastError = error;
      // Retry on concurrent orderNumber unique collision
      if (error.code === 'P2002' && attempt < MAX_RETRIES - 1) {
        continue;
      }
      if (error instanceof ApiError) {
        throw error;
      }
      if (error.code === 'P2025' || error.code === 'P2018' || error.code === 'P2003') {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Dữ liệu liên kết không hợp lệ (khung giờ hoặc vật phẩm).');
      }
      throw new ApiError(httpStatus.INTERNAL_SERVER_ERROR, `Không thể tạo đơn hàng: ${error.message}`);
    }
  }

  throw lastError;
};

/**
 * Get current customer's orders
 */
const getMyOrders = async (userId) => {
  return prisma.order.findMany({
    where: { customerUserId: userId },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      totalAmountCoin: true,
      totalAmountUsd: true,
      notes: true,
      createdAt: true,
      review: {
        select: { id: true },
      },
    },
  });
};

/**
 * Get a single order belonging to the logged-in customer
 */
const getMyOrderById = async (orderId, userId) => {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      customerUserId: userId,
    },
    include: {
      deliveryTimeSlot: true,
      staff: {
        select: { id: true, inGameName: true },
      },
      review: true,
      orderDetails: {
        include: {
          item: {
            select: { id: true, name: true, thumbnailImageUrl: true },
          },
        },
      },
    },
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đơn hàng');
  }
  return order;
};

/**
 * Get paginated orders for Admin / Manager / Staff
 */
const getAllOrdersAdmin = async (query = {}) => {
  const { status, paymentStatus, fromDate, toDate, search } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });

  const where = {};
  if (status) {
    where.status = status;
  }
  if (paymentStatus) {
    where.paymentStatus = paymentStatus;
  }
  if (search && String(search).trim()) {
    const keyword = String(search).trim();
    where.OR = [
      { orderNumber: { contains: keyword, mode: 'insensitive' } },
      { inGameName: { contains: keyword, mode: 'insensitive' } },
      { customer: { email: { contains: keyword, mode: 'insensitive' } } },
    ];
  }
  if (fromDate || toDate) {
    where.createdAt = {};
    if (fromDate) {
      const d = new Date(fromDate);
      if (!Number.isNaN(d.getTime())) where.createdAt.gte = d;
    }
    if (toDate) {
      const d = new Date(toDate);
      if (!Number.isNaN(d.getTime())) where.createdAt.lte = d;
    }
    if (Object.keys(where.createdAt).length === 0) delete where.createdAt;
  }

  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      include: {
        customer: {
          select: { inGameName: true, email: true },
        },
        staff: {
          select: { id: true, inGameName: true },
        },
      },
    }),
  ]);

  return {
    data: orders,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

/**
 * Get full order details for Admin / Manager / Staff
 */
const getOrderByIdAdmin = async (orderId) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      customer: {
        select: { id: true, inGameName: true, email: true, vipLevelInt: true },
      },
      staff: {
        select: { id: true, inGameName: true },
      },
      deliveryTimeSlot: true,
      review: true,
      orderDetails: {
        include: {
          item: {
            select: { id: true, name: true, thumbnailImageUrl: true },
          },
        },
      },
    },
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đơn hàng');
  }
  return order;
};

const getNextStatus = (currentStatus) => {
  const currentIndex = ORDER_STATUS_FLOW.indexOf(currentStatus);
  if (currentIndex === -1 || currentIndex >= ORDER_STATUS_FLOW.length - 1) {
    return null;
  }
  return ORDER_STATUS_FLOW[currentIndex + 1];
};

const advanceOrderStatus = async (orderId, adminUserId) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, status: true, paymentStatus: true },
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đơn hàng');
  }

  if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Không thể cập nhật đơn hàng đã hoàn thành hoặc đã hủy.'
    );
  }

  const nextStatus = getNextStatus(order.status);
  if (!nextStatus) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Đơn hàng đã ở trạng thái cuối cùng.');
  }

  if (nextStatus === 'COMPLETED' && order.paymentStatus !== 'PAID') {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Không thể hoàn thành đơn hàng chưa thanh toán. Vui lòng xác nhận thanh toán trước.'
    );
  }

  return updateOrderAdmin(orderId, { status: nextStatus }, adminUserId);
};

const confirmPaymentAndComplete = async (orderId, adminUserId) => {
  return updateOrderAdmin(
    orderId,
    {
      paymentStatus: 'PAID',
      status: 'COMPLETED',
      _allowFastComplete: true,
    },
    adminUserId
  );
};

/**
 * Concurrency-safe Admin/Staff order update:
 * - Reads & locks order inside transaction via conditional updateMany
 * - Enforces state transition machine & prevents PAID -> UNPAID downgrade
 * - Restores full PIECE quantity (quantity * UNIT_MULTIPLIER[unitAtPurchase]) on CANCELLED
 * - Credits VIP points atomically on COMPLETED
 * - Populates item names properly for completion email
 */
const updateOrderAdmin = async (orderId, updateBody, adminUserId) => {
  const { status, paymentStatus, cancelReason, staffUserId, _allowFastComplete } = updateBody;

  const result = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      include: {
        orderDetails: {
          include: {
            item: { select: { id: true, name: true } },
          },
        },
        customer: true,
      },
    });

    if (!order) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đơn hàng');
    }

    if (order.status === 'COMPLETED' || order.status === 'CANCELLED') {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Không thể cập nhật đơn hàng đã hoàn thành hoặc đã hủy.'
      );
    }

    // Check actor role & order ownership
    const currentUser = await tx.user.findUnique({
      where: { id: adminUserId },
      select: { role: true, inGameName: true },
    });

    const isPrivileged = currentUser?.role === 'ADMIN' || currentUser?.role === 'MANAGER';

    if (order.staffUserId && order.staffUserId !== adminUserId && !isPrivileged) {
      const ownerStaff = await tx.user.findUnique({
        where: { id: order.staffUserId },
        select: { inGameName: true },
      });
      throw new ApiError(
        httpStatus.FORBIDDEN,
        `Bạn không có quyền chỉnh sửa đơn hàng này. Đơn hàng đã được giao cho "${ownerStaff?.inGameName || 'Staff khác'}".`
      );
    }

    // Enforce paymentStatus monotonicity (prevent PAID -> UNPAID tampering)
    if (paymentStatus === 'UNPAID' && order.paymentStatus === 'PAID') {
      throw new ApiError(
        httpStatus.BAD_REQUEST,
        'Không thể chuyển đơn hàng đã thanh toán về trạng thái chưa thanh toán.'
      );
    }

    // Enforce valid state machine transitions
    if (status && status !== order.status) {
      const allowed = ALLOWED_STATUS_TRANSITIONS[order.status] || [];
      const isFastCompleteAllowed =
        _allowFastComplete &&
        status === 'COMPLETED' &&
        ['PREPARING', 'READY_FOR_DELIVERY'].includes(order.status);

      if (!allowed.includes(status) && !isFastCompleteAllowed) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          `Không thể chuyển trạng thái từ ${order.status} sang ${status}.`
        );
      }
    }

    // Completion requires PAID
    if (status === 'COMPLETED') {
      const isPaid = paymentStatus === 'PAID' || order.paymentStatus === 'PAID';
      if (!isPaid) {
        throw new ApiError(
          httpStatus.BAD_REQUEST,
          'Không thể hoàn thành đơn hàng chưa thanh toán.'
        );
      }
    }

    const updateData = {};
    if (status) updateData.status = status;
    if (paymentStatus) updateData.paymentStatus = paymentStatus;

    // Staff assignment tracking
    if (staffUserId !== undefined && isPrivileged) {
      updateData.staffUserId = staffUserId;
    } else if (!order.staffUserId && status && ['PREPARING', 'READY_FOR_DELIVERY', 'COMPLETED'].includes(status)) {
      updateData.staffUserId = adminUserId;
    }

    // Status timeline timestamps
    if (status) {
      const now = new Date();
      switch (status) {
        case 'PENDING':
          updateData.pendingAt = now;
          break;
        case 'PREPARING':
          updateData.preparingAt = now;
          break;
        case 'READY_FOR_DELIVERY':
          updateData.readyForDeliveryAt = now;
          break;
        case 'COMPLETED':
          updateData.completedAt = now;
          break;
        case 'CANCELLED':
          updateData.cancelledAt = now;
          if (cancelReason) {
            updateData.cancelReason = String(cancelReason).trim();
          }
          break;
      }
    }

    // Atomic conditional update FIRST so concurrent CANCEL/COMPLETE requests cannot double-apply side effects
    const claimResult = await tx.order.updateMany({
      where: {
        id: orderId,
        status: order.status,
      },
      data: updateData,
    });

    if (claimResult.count !== 1) {
      throw new ApiError(
        httpStatus.CONFLICT,
        'Đơn hàng vừa được cập nhật bởi thao tác khác. Vui lòng tải lại trang.'
      );
    }

    // SIDE EFFECT 1: Restore multi-unit PIECE stock when transitioning to CANCELLED
    if (status === 'CANCELLED') {
      const restorePiecesByItem = new Map();
      for (const detail of order.orderDetails) {
        const multiplier = UNIT_MULTIPLIER[detail.unitAtPurchase] || 1;
        const piecesToRestore = detail.quantity * multiplier;
        restorePiecesByItem.set(
          detail.itemId,
          (restorePiecesByItem.get(detail.itemId) || 0) + piecesToRestore
        );
      }

      const sortedItemIds = Array.from(restorePiecesByItem.keys()).sort();
      for (const itemId of sortedItemIds) {
        const piecesToRestore = restorePiecesByItem.get(itemId);
        const updatedItem = await tx.item.update({
          where: { id: itemId },
          data: { stockQuantity: { increment: piecesToRestore } },
          select: { id: true, stockQuantity: true },
        });

        await tx.inventoryLog.create({
          data: {
            itemId,
            userId: adminUserId,
            orderId: order.id,
            quantityChange: piecesToRestore,
            newStockQuantity: updatedItem.stockQuantity,
            reason: 'ADMIN_ADJUSTMENT',
            notes: cancelReason
              ? `Hoàn kho do hủy đơn #${order.orderNumber}: ${cancelReason}`
              : `Hoàn kho do hủy đơn #${order.orderNumber}`,
          },
        });
      }
    }

    // SIDE EFFECT 2: Credit cumulative spend & recalculate VIP level on COMPLETED
    if (status === 'COMPLETED' && order.customerUserId && order.customer) {
      const totalUsd = parseFloat(order.totalAmountUsd) || 0;
      const totalCoin = parseFloat(order.totalAmountCoin) || 0;
      let usdSpentInCoinValue = 0;

      if (totalUsd > 0) {
        const xuToUsdRateEntry = await tx.currencyExchangeRate.findUnique({
          where: { rateType: 'XU_TO_USD' },
        });

        if (!xuToUsdRateEntry || !xuToUsdRateEntry.rate || parseFloat(xuToUsdRateEntry.rate) <= 0) {
          throw new ApiError(
            httpStatus.INTERNAL_SERVER_ERROR,
            'Lỗi hệ thống: Tỷ giá XU sang USD không hợp lệ. Không thể cộng điểm VIP.'
          );
        }

        const conversionRate = parseFloat(xuToUsdRateEntry.rate);
        usdSpentInCoinValue = Math.floor(totalUsd / conversionRate);
      }

      const totalEquivalentSpent = round2(totalCoin + usdSpentInCoinValue);

      if (totalEquivalentSpent > 0) {
        const updatedUser = await tx.user.update({
          where: { id: order.customerUserId },
          data: {
            totalSpentCoin: { increment: totalEquivalentSpent },
          },
          select: { totalSpentCoin: true },
        });

        await updateUserVipLevel(tx, order.customerUserId, updatedUser.totalSpentCoin);
      }
    }

    const updatedOrder = await tx.order.findUnique({
      where: { id: orderId },
    });

    return {
      order: updatedOrder,
      customerUserId: order.customerUserId,
      shouldSendEmail: status === 'COMPLETED' && Boolean(order.customer?.email),
      emailData:
        status === 'COMPLETED'
          ? {
              customerEmail: order.customer?.email,
              customerName: order.inGameName,
              orderNumber: order.orderNumber,
              orderDetails: order.orderDetails.map((d) => ({
                itemName: d.item?.name || 'Vật phẩm',
                quantity: d.quantity,
                unitAtPurchase: d.unitAtPurchase,
                totalLineAmount: d.totalLineAmount,
                currencyAtPurchase: d.currencyAtPurchase,
              })),
              totalAmountCoin: parseFloat(order.totalAmountCoin) || 0,
              totalAmountUsd: parseFloat(order.totalAmountUsd) || 0,
              staffUserId: updatedOrder.staffUserId || adminUserId,
            }
          : null,
    };
  });

  // Real-time update outside transaction
  emitOrderStatusChange({
    ...result.order,
    customerUserId: result.customerUserId,
  });

  // Fire-and-forget completion email outside transaction
  if (result.shouldSendEmail && result.emailData) {
    (async () => {
      try {
        const staffUser = await prisma.user.findUnique({
          where: { id: result.emailData.staffUserId },
          select: { inGameName: true },
        });

        await emailService.sendOrderCompletionEmail({
          ...result.emailData,
          staffName: staffUser?.inGameName || 'Admin',
          completedAt: result.order.completedAt || new Date(),
        });
      } catch (emailError) {
        console.error('[Email] Failed to send completion email:', emailError.message);
      }
    })();
  }

  return result.order;
};

export const orderService = {
  createOrder,
  getMyOrders,
  getMyOrderById,
  getAllOrdersAdmin,
  getOrderByIdAdmin,
  updateOrderAdmin,
  advanceOrderStatus,
  confirmPaymentAndComplete,
  getNextStatus,
  ALLOWED_STATUS_TRANSITIONS,
};
