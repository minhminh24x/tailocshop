// File: backend/server/controllers/user.controller.js
import httpStatus from 'http-status';
import prisma from '../lib/prisma.js';
import { userService } from '../service/user.service.js';
import asyncHandler from '../utils/asyncHandler.js';

const adminCreateUser = asyncHandler(async (req, res) => {
  const user = await userService.adminCreateUser(req.body);
  res.status(httpStatus.CREATED).send(user);
});

const adminGetUsers = asyncHandler(async (req, res) => {
  const result = await userService.adminGetUsers(req.query);
  res.status(httpStatus.OK).send(result);
});

const adminGetUserDetail = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const user = await userService.adminGetUserDetail(userId);
  res.status(httpStatus.OK).send(user);
});

const getMyProfile = asyncHandler(async (req, res) => {
  const userId = req.user.id;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      inGameName: true,
      role: true,
      totalSpentCoin: true,
      createdAt: true,
      mustChangePassword: true,
      vipLevelInt: true,
      vipLevel: {
        select: {
          level: true,
          name: true,
          coinThreshold: true,
          discountPercent: true,
        },
      },
    },
  });

  if (!user) {
    return res.status(httpStatus.NOT_FOUND).json({ message: 'Không tìm thấy người dùng' });
  }

  const currentVipCoins = user.vipLevel?.coinThreshold || 0;

  const nextVipLevel = await prisma.vipLevel.findFirst({
    where: {
      coinThreshold: { gt: currentVipCoins },
    },
    orderBy: { coinThreshold: 'asc' },
    select: {
      name: true,
      coinThreshold: true,
    },
  });

  let effectiveVipLevel = user.vipLevel;
  if (!effectiveVipLevel) {
    const defaultVip = await prisma.vipLevel.findUnique({
      where: { level: 0 },
      select: {
        level: true,
        name: true,
        coinThreshold: true,
        discountPercent: true,
      },
    });
    effectiveVipLevel = defaultVip || {
      level: 0,
      name: 'Thành viên mới',
      coinThreshold: 0,
      discountPercent: 0,
    };
  }

  res.status(httpStatus.OK).json({
    user: {
      ...user,
      totalCoinPurchased: user.totalSpentCoin,
      vipLevel: {
        ...effectiveVipLevel,
        requiredCoins: effectiveVipLevel.coinThreshold,
      },
    },
    nextVipLevel: nextVipLevel
      ? {
          ...nextVipLevel,
          requiredCoins: nextVipLevel.coinThreshold,
        }
      : null,
  });
});

const changeMyPassword = asyncHandler(async (req, res) => {
  const userId = req.user.id;
  await userService.changeMyPassword(userId, req.body);
  res.status(httpStatus.OK).json({ message: 'Đổi mật khẩu thành công!' });
});

const adminBanUser = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const result = await userService.adminBanUser(userId, req.body);
  res.status(httpStatus.OK).json({
    message: result.isBanned ? 'Đã khóa tài khoản' : 'Đã mở khóa tài khoản',
    user: result,
  });
});

export const userController = {
  adminCreateUser,
  adminGetUsers,
  adminGetUserDetail,
  getMyProfile,
  changeMyPassword,
  adminBanUser,
};
