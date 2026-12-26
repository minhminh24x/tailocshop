// File: backend/server/service/orderReview.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';

const createReview = async (userId, orderId, reviewData) => {
  const { productRating, serviceRating, staffRating, comment } = reviewData;

  const parsedRatings = {
    productRating: Number(productRating),
    serviceRating: Number(serviceRating),
    staffRating: Number(staffRating),
  };

  for (const [name, rating] of Object.entries(parsedRatings)) {
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new ApiError(httpStatus.BAD_REQUEST, `${name} phải là số nguyên từ 1 đến 5`);
    }
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      id: true,
      customerUserId: true,
      status: true,
      review: { select: { id: true } },
    },
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Đơn hàng không tồn tại');
  }

  if (order.customerUserId !== userId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Bạn không có quyền đánh giá đơn hàng này');
  }

  if (order.status !== 'COMPLETED') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Chỉ đánh giá được đơn hàng đã hoàn thành');
  }

  if (order.review) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Đơn hàng này đã được đánh giá');
  }

  const cleanComment = comment ? String(comment).trim().slice(0, 1000) : null;

  return prisma.orderReview.create({
    data: {
      orderId,
      userId,
      productRating: parsedRatings.productRating,
      serviceRating: parsedRatings.serviceRating,
      staffRating: parsedRatings.staffRating,
      comment: cleanComment,
    },
    include: {
      order: { select: { orderNumber: true } },
      user: { select: { inGameName: true } },
    },
  });
};

/**
 * Get order review with IDOR protection: only order owner or ADMIN/MANAGER/STAFF can access
 */
const getReviewByOrderId = async (orderId, requestingUser) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { id: true, customerUserId: true },
  });

  if (!order) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Đơn hàng không tồn tại');
  }

  const isPrivileged = requestingUser && ['ADMIN', 'MANAGER', 'STAFF'].includes(requestingUser.role);
  if (!isPrivileged && order.customerUserId !== requestingUser?.id) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Bạn không có quyền xem đánh giá của đơn hàng này');
  }

  return prisma.orderReview.findUnique({
    where: { orderId },
    include: {
      user: { select: { inGameName: true } },
      order: {
        select: {
          orderNumber: true,
          staff: { select: { inGameName: true } },
        },
      },
    },
  });
};

const getAllReviews = async (options = {}) => {
  const { staffId } = options;
  const { page, limit, skip, take } = parsePagination(options, { defaultLimit: 20, maxLimit: 100 });

  const where = {};
  if (staffId) {
    where.order = { staffUserId: staffId };
  }

  const [reviews, total] = await Promise.all([
    prisma.orderReview.findMany({
      where,
      skip,
      take,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { id: true, inGameName: true } },
        order: {
          select: {
            id: true,
            orderNumber: true,
            staffUserId: true,
            staff: { select: { inGameName: true } },
          },
        },
      },
    }),
    prisma.orderReview.count({ where }),
  ]);

  return {
    data: reviews,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.ceil(total / take),
    },
  };
};

const getReviewStats = async (staffId = null) => {
  const where = staffId ? { order: { staffUserId: staffId } } : {};

  const stats = await prisma.orderReview.aggregate({
    where,
    _avg: {
      productRating: true,
      serviceRating: true,
      staffRating: true,
    },
    _count: true,
  });

  const ratingDistribution = await prisma.orderReview.groupBy({
    by: ['staffRating'],
    where,
    _count: true,
  });

  return {
    totalReviews: stats._count,
    averages: {
      product: stats._avg.productRating ? parseFloat(stats._avg.productRating.toFixed(1)) : 0,
      service: stats._avg.serviceRating ? parseFloat(stats._avg.serviceRating.toFixed(1)) : 0,
      staff: stats._avg.staffRating ? parseFloat(stats._avg.staffRating.toFixed(1)) : 0,
    },
    ratingDistribution: ratingDistribution.reduce(
      (acc, r) => {
        acc[r.staffRating] = r._count;
        return acc;
      },
      { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }
    ),
  };
};

export const orderReviewService = {
  createReview,
  getReviewByOrderId,
  getAllReviews,
  getReviewStats,
};
