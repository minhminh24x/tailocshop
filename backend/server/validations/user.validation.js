// File: backend/server/validations/user.validation.js
import { z } from 'zod';

const adminCreateUser = z.object({
  body: z.object({
    email: z.string().trim().email('Email không hợp lệ'),
    inGameName: z.string().trim().min(2, 'Tên in-game phải có ít nhất 2 ký tự').max(100),
    role: z.enum(['STAFF', 'SUPPLIER', 'MANAGER'], {
      required_error: 'Chỉ có thể tạo role STAFF, SUPPLIER hoặc MANAGER',
    }),
  }),
});

const changeMyPassword = z.object({
  body: z
    .object({
      oldPassword: z.string().min(1, 'Mật khẩu cũ là bắt buộc'),
      newPassword: z.string().min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự'),
      confirmNewPassword: z.string().min(1, 'Xác nhận mật khẩu là bắt buộc'),
    })
    .refine((data) => data.newPassword === data.confirmNewPassword, {
      message: 'Mật khẩu mới không khớp',
      path: ['confirmNewPassword'],
    }),
});

const getUserDetail = z.object({
  params: z.object({
    userId: z.string().uuid('ID người dùng không hợp lệ'),
  }),
});

const adminBanUser = z.object({
  params: z.object({
    userId: z.string().uuid('ID người dùng không hợp lệ'),
  }),
  body: z.object({
    banned: z.boolean({ required_error: 'Trạng thái banned là bắt buộc' }),
    reason: z.string().trim().max(500).optional().nullable(),
    banUntil: z.string().optional().nullable(),
  }),
});

export const userValidation = {
  adminCreateUser,
  changeMyPassword,
  getUserDetail,
  adminBanUser,
};
