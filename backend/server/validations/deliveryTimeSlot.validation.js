// server/validations/deliveryTimeSlot.validation.js
import { z } from 'zod';

const timeRegex = /^([0-1][0-9]|2[0-3]):[0-5][0-9]$/;

const baseSlotBody = z.object({
  displayText: z.string().trim().min(3, 'Nội dung hiển thị phải có ít nhất 3 ký tự').max(100),
  dayOfWeek: z.number().int().min(0).max(6).default(0),
  startTime: z.string().regex(timeRegex, 'Giờ bắt đầu không hợp lệ (HH:mm, ví dụ 08:00)'),
  endTime: z.string().regex(timeRegex, 'Giờ kết thúc không hợp lệ (HH:mm, ví dụ 12:00)'),
  isActive: z.boolean().default(true).optional(),
});

const createSlotSchema = z.object({
  body: baseSlotBody.refine((data) => data.startTime < data.endTime, {
    message: 'Giờ kết thúc phải sau giờ bắt đầu',
    path: ['endTime'],
  }),
});

const updateSlotSchema = z.object({
  params: z.object({
    id: z.string().uuid('ID khung giờ không hợp lệ'),
  }),
  body: baseSlotBody
    .partial()
    .refine(
      (data) => !(data.startTime && data.endTime) || data.startTime < data.endTime,
      {
        message: 'Giờ kết thúc phải sau giờ bắt đầu',
        path: ['endTime'],
      }
    ),
});

const deleteSlotSchema = z.object({
  params: z.object({
    id: z.string().uuid('ID khung giờ không hợp lệ'),
  }),
});

export const deliveryTimeSlotValidation = {
  createSlotSchema,
  updateSlotSchema,
  deleteSlotSchema,
};
