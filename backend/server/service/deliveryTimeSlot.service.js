// File: backend/server/service/deliveryTimeSlot.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { DEFAULT_TIMESLOT_ID } from '../utils/constants.js';

const createDeliveryTimeSlot = async (timeSlotBody) => {
  const { displayText, dayOfWeek = 0, startTime = '00:00', endTime = '23:59', isActive = true } = timeSlotBody;
  return prisma.deliveryTimeSlot.create({
    data: {
      displayText: String(displayText).trim(),
      dayOfWeek,
      startTime,
      endTime,
      isActive,
    },
  });
};

const getAllDeliveryTimeSlots = async () => {
  return prisma.deliveryTimeSlot.findMany({
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
  });
};

const getPublicDeliveryTimeSlots = async () => {
  return prisma.deliveryTimeSlot.findMany({
    where: {
      isActive: true,
      id: { not: DEFAULT_TIMESLOT_ID },
    },
    orderBy: [{ dayOfWeek: 'asc' }, { startTime: 'asc' }],
  });
};

const getDeliveryTimeSlotById = async (id) => {
  const timeSlot = await prisma.deliveryTimeSlot.findUnique({ where: { id } });
  if (!timeSlot) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy khung giờ');
  }
  return timeSlot;
};

const updateDeliveryTimeSlotById = async (id, updateBody) => {
  await getDeliveryTimeSlotById(id);

  const data = {};
  if (updateBody.displayText !== undefined) data.displayText = String(updateBody.displayText).trim();
  if (updateBody.dayOfWeek !== undefined) data.dayOfWeek = updateBody.dayOfWeek;
  if (updateBody.startTime !== undefined) data.startTime = updateBody.startTime;
  if (updateBody.endTime !== undefined) data.endTime = updateBody.endTime;
  if (updateBody.isActive !== undefined) data.isActive = Boolean(updateBody.isActive);

  return prisma.deliveryTimeSlot.update({
    where: { id },
    data,
  });
};

const deleteDeliveryTimeSlotById = async (id) => {
  if (id === DEFAULT_TIMESLOT_ID) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Không thể xóa khung giờ mặc định của hệ thống');
  }

  await getDeliveryTimeSlotById(id);

  const linkedOrdersCount = await prisma.order.count({
    where: { deliveryTimeSlotId: id },
  });
  if (linkedOrdersCount > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `Không thể xóa khung giờ này vì đang có ${linkedOrdersCount} đơn hàng liên kết. Hãy tắt kích hoạt (isActive = false) thay vì xóa.`
    );
  }

  await prisma.deliveryTimeSlot.delete({ where: { id } });
  return { message: 'Xóa khung giờ thành công' };
};

export const deliveryTimeSlotService = {
  createDeliveryTimeSlot,
  getAllDeliveryTimeSlots,
  getPublicDeliveryTimeSlots,
  getDeliveryTimeSlotById,
  updateDeliveryTimeSlotById,
  deleteDeliveryTimeSlotById,
};
