// server/validations/order.validation.js
import { z } from 'zod';
import pkg from '@prisma/client';

const { CurrencyType, OrderStatus, PaymentStatus, ItemUnit } = pkg;

const cartItemSchema = z.object({
  itemId: z
    .string({ required_error: 'ID vật phẩm là bắt buộc' })
    .uuid('ID vật phẩm không hợp lệ'),
  quantity: z
    .number({ required_error: 'Số lượng là bắt buộc' })
    .int('Số lượng phải là số nguyên')
    .positive('Số lượng phải lớn hơn 0')
    .max(100000, 'Số lượng quá lớn'),
  unit: z.nativeEnum(ItemUnit, {
    errorMap: () => ({ message: 'Đơn vị không hợp lệ (PIECE, STACK, SHULKER)' }),
  }).optional(),
  currencyAtPurchase: z
    .nativeEnum(CurrencyType, {
      errorMap: () => ({ message: 'Loại tiền tệ không hợp lệ (USD hoặc COIN)' }),
    })
    .optional(),
});

const createOrderSchema = z.object({
  body: z.object({
    inGameName: z
      .string({ required_error: 'Tên nhân vật trong game là bắt buộc' })
      .trim()
      .min(1, 'Tên nhân vật không được để trống')
      .max(100, 'Tên nhân vật tối đa 100 ký tự'),

    deliveryTimeSlotId: z
      .string({ required_error: 'Khung giờ giao hàng là bắt buộc' })
      .uuid('ID khung giờ giao hàng không hợp lệ'),

    preferredCurrency: z
      .nativeEnum(CurrencyType, {
        errorMap: () => ({ message: 'Loại tiền tệ ưu tiên không hợp lệ (USD hoặc COIN)' }),
      })
      .default('COIN'),

    voucherCode: z.string().trim().max(50, 'Mã giảm giá tối đa 50 ký tự').optional().nullable(),

    notes: z.string().trim().max(500, 'Ghi chú tối đa 500 ký tự').optional().nullable(),

    items: z
      .array(cartItemSchema)
      .min(1, 'Giỏ hàng không được để trống')
      .max(100, 'Đơn hàng tối đa 100 dòng vật phẩm'),
  }),
});

const getOrderSchema = z.object({
  params: z.object({
    id: z.string().uuid('ID đơn hàng không hợp lệ'),
  }),
});

const updateOrderAdminSchema = z.object({
  params: z.object({
    id: z.string().uuid('ID đơn hàng không hợp lệ'),
  }),
  body: z
    .object({
      status: z
        .nativeEnum(OrderStatus, {
          errorMap: () => ({ message: 'Trạng thái đơn hàng không hợp lệ' }),
        })
        .optional(),
      paymentStatus: z
        .nativeEnum(PaymentStatus, {
          errorMap: () => ({ message: 'Trạng thái thanh toán không hợp lệ' }),
        })
        .optional(),
      staffUserId: z.string().uuid('ID nhân viên không hợp lệ').nullable().optional(),
      cancelReason: z.string().trim().max(500, 'Lý do hủy tối đa 500 ký tự').optional().nullable(),
    })
    .refine(
      (data) =>
        data.status !== undefined ||
        data.paymentStatus !== undefined ||
        data.staffUserId !== undefined,
      {
        message: 'Cần cung cấp ít nhất một trường để cập nhật',
      }
    ),
});

export const orderValidation = {
  createOrderSchema,
  getOrderSchema,
  updateOrderAdminSchema,
};
