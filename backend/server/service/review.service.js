// File: backend/server/service/review.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';

const getItemReviews = async (itemId, query = {}) => {
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 10, maxLimit: 50 });

  const where = {
    itemId,
    isApproved: true,
  };

  const [reviews, total, avgRating] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      include: {
        user: {
          select: { id: true, inGameName: true },
        },
      },
    }),
    prisma.review.count({ where }),
    prisma.review.aggregate({
      where,
      _avg: { rating: true },
      _count: true,
    }),
  ]);

  return {
    data: reviews,
    stats: {
      averageRating: avgRating._avg.rating || 0,
      totalReviews: avgRating._count,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

const createReview = async (userId, reviewData) => {
  const { itemId, rating, comment } = reviewData || {};
  const numericRating = Number(rating);

  if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Rating phải là số nguyên từ 1 đến 5');
  }

  if (!itemId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'ID vật phẩm là bắt buộc');
  }

  const item = await prisma.item.findUnique({ where: { id: itemId }, select: { id: true } });
  if (!item) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy vật phẩm');
  }

  const existingReview = await prisma.review.findUnique({
    where: { userId_itemId: { userId, itemId } },
  });
  if (existingReview) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Bạn đã đánh giá sản phẩm này rồi');
  }

  const hasPurchased = await prisma.orderDetail.findFirst({
    where: {
      itemId,
      order: {
        customerUserId: userId,
        status: 'COMPLETED',
      },
    },
    select: { id: true },
  });

  if (!hasPurchased) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Bạn cần mua sản phẩm này trước khi đánh giá');
  }

  const cleanComment = comment ? String(comment).trim().slice(0, 1000) : null;

  return prisma.review.create({
    data: {
      userId,
      itemId,
      rating: numericRating,
      comment: cleanComment,
      isApproved: true,
    },
    include: {
      user: { select: { inGameName: true } },
      item: { select: { name: true } },
    },
  });
};

const updateMyReview = async (userId, reviewId, updateData = {}) => {
  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đánh giá');
  }
  if (review.userId !== userId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Bạn không có quyền sửa đánh giá này');
  }

  const { rating, comment } = updateData;
  const data = { isApproved: false };

  if (rating !== undefined) {
    const numericRating = Number(rating);
    if (!Number.isInteger(numericRating) || numericRating < 1 || numericRating > 5) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Rating phải là số nguyên từ 1 đến 5');
    }
    data.rating = numericRating;
  }

  if (comment !== undefined) {
    data.comment = comment ? String(comment).trim().slice(0, 1000) : null;
  }

  return prisma.review.update({
    where: { id: reviewId },
    data,
  });
};

const deleteMyReview = async (userId, reviewId) => {
  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đánh giá');
  }
  if (review.userId !== userId) {
    throw new ApiError(httpStatus.FORBIDDEN, 'Bạn không có quyền xóa đánh giá này');
  }

  await prisma.review.delete({ where: { id: reviewId } });
  return { message: 'Xóa đánh giá thành công' };
};

const getAllReviewsAdmin = async (query = {}) => {
  const { isApproved } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });

  const where = {};
  if (isApproved === 'true' || isApproved === true) {
    where.isApproved = true;
  } else if (isApproved === 'false' || isApproved === false) {
    where.isApproved = false;
  }

  const [reviews, total] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
      include: {
        user: { select: { inGameName: true, email: true } },
        item: { select: { name: true, slug: true, allowedUnits: true, baseUnit: true } },
      },
    }),
    prisma.review.count({ where }),
  ]);

  return {
    data: reviews,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

const approveReview = async (reviewId, isApproved) => {
  if (typeof isApproved !== 'boolean') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'isApproved phải là giá trị boolean (true/false)');
  }

  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đánh giá');
  }

  return prisma.review.update({
    where: { id: reviewId },
    data: { isApproved },
  });
};

const deleteReviewAdmin = async (reviewId) => {
  const review = await prisma.review.findUnique({ where: { id: reviewId } });
  if (!review) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đánh giá');
  }

  await prisma.review.delete({ where: { id: reviewId } });
  return { message: 'Xóa đánh giá thành công' };
};

export const reviewService = {
  getItemReviews,
  createReview,
  updateMyReview,
  deleteMyReview,
  getAllReviewsAdmin,
  approveReview,
  deleteReviewAdmin,
};
