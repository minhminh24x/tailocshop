// File: backend/server/routes/inventory.route.js
import express from 'express';
import { z } from 'zod';
import { protect, authorize } from '../middleware/auth.middleware.js';
import validate from '../middleware/validate.js';
import { inventoryController } from '../controllers/inventory.controller.js';

const router = express.Router();

const adjustStockSchema = z.object({
  body: z.object({
    itemId: z.string().uuid('ID vật phẩm không hợp lệ'),
    quantityChange: z.coerce.number().int('Số lượng phải là số nguyên').refine((n) => n !== 0, {
      message: 'Số lượng điều chỉnh phải khác 0',
    }),
    unit: z.enum(['PIECE', 'STACK', 'SHULKER']).default('PIECE'),
    notes: z.string().trim().max(500).optional().nullable(),
  }),
});

router.use(protect);
router.use(authorize('ADMIN', 'MANAGER'));

router.get('/logs', inventoryController.getInventoryLogs);
router.post('/adjust', validate(adjustStockSchema), inventoryController.adjustStock);

export default router;
