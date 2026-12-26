// File: backend/server/service/application.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { parsePagination } from '../utils/pagination.js';
import { sanitizeEmail, sanitizeInGameName } from '../utils/sanitize.js';

const VALID_TYPES = ['STAFF', 'SUPPLIER', 'PARTNER'];
const VALID_DECISIONS = ['APPROVED', 'REJECTED'];

const submitApplication = async (applicationData) => {
  const { type, email, inGameName, discord, formData } = applicationData || {};

  const normalizedType = String(type || '').trim().toUpperCase();
  if (!VALID_TYPES.includes(normalizedType)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Loại đơn đăng ký không hợp lệ (STAFF, SUPPLIER, PARTNER)');
  }

  const normalizedEmail = sanitizeEmail(email);
  if (!normalizedEmail) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Email không hợp lệ');
  }

  const cleanInGameName = sanitizeInGameName(inGameName);
  if (cleanInGameName.length < 2) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Tên trong game phải có ít nhất 2 ký tự');
  }

  const safeFormData = formData && typeof formData === 'object' ? formData : {};
  if (JSON.stringify(safeFormData).length > 16384) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Dữ liệu đơn đăng ký quá lớn');
  }

  const existing = await prisma.application.findFirst({
    where: {
      email: normalizedEmail,
      type: normalizedType,
      status: 'PENDING',
    },
    select: { id: true },
  });

  if (existing) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Bạn đã có đơn đăng ký đang chờ duyệt. Vui lòng đợi phản hồi.'
    );
  }

  return prisma.application.create({
    data: {
      type: normalizedType,
      email: normalizedEmail,
      inGameName: cleanInGameName,
      discord: discord ? String(discord).trim().slice(0, 100) : null,
      formData: safeFormData,
    },
  });
};

const getApplications = async (query = {}) => {
  const { type, status } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 });

  const whereClause = {};
  if (type && VALID_TYPES.includes(String(type).toUpperCase())) {
    whereClause.type = String(type).toUpperCase();
  }
  if (status && ['PENDING', 'APPROVED', 'REJECTED'].includes(String(status).toUpperCase())) {
    whereClause.status = String(status).toUpperCase();
  }

  const [total, applications] = await Promise.all([
    prisma.application.count({ where: whereClause }),
    prisma.application.findMany({
      where: whereClause,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
  ]);

  return {
    data: applications,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

const getApplicationById = async (id) => {
  const application = await prisma.application.findUnique({ where: { id } });
  if (!application) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đơn đăng ký');
  }
  return application;
};

const updateApplicationStatus = async (id, updateData, adminUserId) => {
  const { status, rejectReason } = updateData || {};

  const normalizedStatus = String(status || '').trim().toUpperCase();
  if (!VALID_DECISIONS.includes(normalizedStatus)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Trạng thái duyệt không hợp lệ (APPROVED hoặc REJECTED)');
  }

  const application = await prisma.application.findUnique({ where: { id } });
  if (!application) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy đơn đăng ký');
  }

  if (application.status !== 'PENDING') {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Đơn đăng ký đã được xử lý');
  }

  // Atomic conditional update prevents concurrent double-processing
  const claim = await prisma.application.updateMany({
    where: { id, status: 'PENDING' },
    data: {
      status: normalizedStatus,
      rejectReason: normalizedStatus === 'REJECTED' ? (rejectReason ? String(rejectReason).trim().slice(0, 500) : null) : null,
      reviewedBy: adminUserId,
      reviewedAt: new Date(),
    },
  });

  if (claim.count !== 1) {
    throw new ApiError(httpStatus.CONFLICT, 'Đơn đăng ký vừa được xử lý bởi thao tác khác');
  }

  return prisma.application.findUnique({ where: { id } });
};

export const applicationService = {
  submitApplication,
  getApplications,
  getApplicationById,
  updateApplicationStatus,
};
