// File: backend/server/validations/supplierSubmission.validation.js
import { z } from 'zod';

const ItemUnitEnum = z.enum(['PIECE', 'STACK', 'SHULKER']);

const positiveMoney = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() !== '' ? Number(val) : val),
  z.number({ invalid_type_error: 'Giá phải là số hợp lệ' }).positive('Giá đề xuất phải lớn hơn 0')
);

const nonNegativeMoney = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() !== '' ? Number(val) : val),
  z.number({ invalid_type_error: 'Giá phải là số hợp lệ' }).nonnegative('Giá chốt không thể âm')
);

// POST /
const createSubmission = z.object({
  body: z.object({
    supplierNotes: z.string().trim().max(1000).optional().nullable(),
    details: z
      .array(
        z.object({
          itemId: z.string().uuid('ID vật phẩm không hợp lệ'),
          quantity: z.coerce.number().int('Số lượng phải là số nguyên').positive('Số lượng phải lớn hơn 0'),
          unit: ItemUnitEnum.default('PIECE'),
          suggestedPricePerUnitCoin: positiveMoney,
        })
      )
      .min(1, 'Phiếu nhập phải có ít nhất 1 vật phẩm')
      .max(100, 'Phiếu nhập tối đa 100 dòng vật phẩm'),
  }),
});

// PUT /:submissionId/approve
const approveSubmission = z.object({
  params: z.object({
    submissionId: z.string().uuid('ID phiếu nhập không hợp lệ'),
  }),
  body: z.object({
    adminNotes: z.string().trim().max(1000).optional().nullable(),
    finalPrices: z
      .array(
        z.object({
          detailId: z.string().uuid('ID chi tiết phiếu không hợp lệ'),
          finalPricePerUnitCoin: nonNegativeMoney,
        })
      )
      .min(1, 'Cần cung cấp giá chốt cho ít nhất 1 dòng'),
  }),
});

// PUT /:submissionId/reject
const rejectSubmission = z.object({
  params: z.object({
    submissionId: z.string().uuid('ID phiếu nhập không hợp lệ'),
  }),
  body: z.object({
    adminNotes: z.string().trim().max(1000).optional().nullable(),
  }),
});

// GET /:submissionId
const getSubmissionById = z.object({
  params: z.object({
    submissionId: z.string().uuid('ID phiếu nhập không hợp lệ'),
  }),
});

export const supplierSubmissionValidation = {
  createSubmission,
  approveSubmission,
  rejectSubmission,
  getSubmissionById,
};
