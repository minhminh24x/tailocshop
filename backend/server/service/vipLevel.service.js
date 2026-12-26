// File: backend/server/service/vipLevel.service.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';

const getAllVipLevels = async () => {
  return prisma.vipLevel.findMany({
    orderBy: { coinThreshold: 'asc' },
  });
};

const getVipLevelByLevel = async (level) => {
  const levelInt = parseInt(level, 10);
  if (Number.isNaN(levelInt)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Level phải là số nguyên');
  }

  const vipLevel = await prisma.vipLevel.findUnique({
    where: { level: levelInt },
  });
  if (!vipLevel) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy cấp độ VIP');
  }
  return vipLevel;
};

const createVipLevel = async (vipLevelBody) => {
  const { level, name, coinThreshold, discountPercent } = vipLevelBody;

  const existingLevel = await prisma.vipLevel.findUnique({ where: { level } });
  if (existingLevel) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Đã tồn tại cấp độ VIP level ${level}.`);
  }

  const existingThreshold = await prisma.vipLevel.findFirst({ where: { coinThreshold } });
  if (existingThreshold) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Đã tồn tại cấp độ VIP với mốc chi tiêu này.');
  }

  return prisma.vipLevel.create({
    data: {
      level,
      name: String(name).trim(),
      coinThreshold,
      discountPercent: discountPercent || 0,
    },
  });
};

const updateVipLevelByLevel = async (level, updateBody) => {
  const vipLevel = await getVipLevelByLevel(level);

  const data = {};
  if (updateBody.name !== undefined) data.name = String(updateBody.name).trim();
  if (updateBody.discountPercent !== undefined) data.discountPercent = updateBody.discountPercent;

  if (updateBody.coinThreshold !== undefined) {
    if (parseFloat(updateBody.coinThreshold) !== parseFloat(vipLevel.coinThreshold)) {
      const existing = await prisma.vipLevel.findFirst({
        where: {
          coinThreshold: updateBody.coinThreshold,
          level: { not: vipLevel.level },
        },
      });
      if (existing) {
        throw new ApiError(httpStatus.BAD_REQUEST, 'Đã tồn tại cấp độ VIP khác với mốc chi tiêu này.');
      }
    }
    data.coinThreshold = updateBody.coinThreshold;
  }

  return prisma.vipLevel.update({
    where: { level: vipLevel.level },
    data,
  });
};

const deleteVipLevelByLevel = async (level) => {
  const vipLevel = await getVipLevelByLevel(level);

  if (vipLevel.level === 0 || parseFloat(vipLevel.coinThreshold) === 0) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Không thể xóa cấp độ VIP mặc định (VIP 0).');
  }

  const usersInLevel = await prisma.user.count({
    where: { vipLevelInt: vipLevel.level },
  });

  if (usersInLevel > 0) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      'Không thể xóa, vẫn còn user ở cấp độ này. Hãy chuyển họ sang cấp khác trước.'
    );
  }

  await prisma.vipLevel.delete({ where: { level: vipLevel.level } });
  return { message: 'Xóa cấp độ VIP thành công' };
};

export const vipLevelService = {
  getAllVipLevels,
  getVipLevelByLevel,
  createVipLevel,
  updateVipLevelByLevel,
  deleteVipLevelByLevel,
};
