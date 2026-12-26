// server/validations/item.validation.js
import { z } from 'zod';
import pkg from '@prisma/client';
import { isSafeUrl } from '../utils/sanitize.js';

const { ItemUnit } = pkg;

const safeThumbnailUrl = z
  .string()
  .trim()
  .max(2048, 'URL hình ảnh quá dài')
  .refine((val) => isSafeUrl(val), {
    message: 'URL hình ảnh phải sử dụng giao thức http(s) hoặc đường dẫn hợp lệ',
  })
  .optional()
  .nullable();

const createItemSchema = z.object({
  body: z.object({
    name: z.string().trim().min(3, 'Tên vật phẩm phải có ít nhất 3 ký tự').max(255),
    description: z.string().trim().max(5000).optional().nullable(),
    thumbnailImageUrl: safeThumbnailUrl,
    categoryId: z.string().uuid('ID danh mục không hợp lệ'),

    allowedUnits: z
      .array(z.nativeEnum(ItemUnit))
      .min(1, 'Phải có ít nhất 1 đơn vị')
      .default(['PIECE']),
    baseUnit: z
      .nativeEnum(ItemUnit, {
        errorMap: () => ({ message: 'Đơn vị cơ sở không hợp lệ (PIECE, STACK, SHULKER)' }),
      })
      .default('PIECE'),

    basePriceCoin: z.number().positive('Giá Xu phải lớn hơn 0').optional().nullable(),
    basePriceUsd: z.number().positive('Giá USD phải lớn hơn 0').optional().nullable(),

    // Legacy compatibility (mapped into basePriceCoin/Usd inside service, never spread directly)
    priceCoin: z.number().positive('Giá Coin phải lớn hơn 0').optional().nullable(),
    priceUsd: z.number().positive('Giá USD phải lớn hơn 0').optional().nullable(),

    stockQuantity: z.number().int().min(0, 'Số lượng tồn kho không thể âm').default(0),
    isActive: z.boolean().default(true),
  }),
});

const updateItemSchema = z.object({
  params: z.object({
    id: z.string().uuid('ID vật phẩm không hợp lệ'),
  }),
  body: createItemSchema.shape.body.partial(),
});

const getItemSchema = z.object({
  params: z.object({
    slug: z.string().min(1, 'Slug là bắt buộc'),
    unit: z.nativeEnum(ItemUnit).optional(),
  }),
});

const deleteItemSchema = z.object({
  params: z.object({
    id: z.string().uuid('ID vật phẩm không hợp lệ'),
  }),
});

export const itemValidation = {
  createItemSchema,
  updateItemSchema,
  getItemSchema,
  deleteItemSchema,
};
