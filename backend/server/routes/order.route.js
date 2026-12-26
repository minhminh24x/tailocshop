// File: backend/server/routes/order.route.js
import express from 'express';
import { orderController } from '../controllers/order.controller.js';
import validate from '../middleware/validate.js';
import { orderValidation } from '../validations/index.js';
import { protect, authorize } from '../middleware/auth.middleware.js';

const router = express.Router();

// === CUSTOMER ROUTES ===
router.post(
  '/',
  protect,
  validate(orderValidation.createOrderSchema),
  orderController.createOrder
);

router.get('/my-orders', protect, orderController.getMyOrders);

router.get(
  '/my-orders/:id',
  protect,
  validate(orderValidation.getOrderSchema),
  orderController.getMyOrderById
);

// === ADMIN, MANAGER & STAFF ROUTES ===
router.get(
  '/admin',
  protect,
  authorize('ADMIN', 'MANAGER', 'STAFF'),
  orderController.getAllOrdersAdmin
);

router
  .route('/admin/:id')
  .get(
    protect,
    authorize('ADMIN', 'MANAGER', 'STAFF'),
    validate(orderValidation.getOrderSchema),
    orderController.getOrderByIdAdmin
  )
  .patch(
    protect,
    authorize('ADMIN', 'MANAGER', 'STAFF'),
    validate(orderValidation.updateOrderAdminSchema),
    orderController.updateOrderAdmin
  );

router.post(
  '/admin/:id/advance',
  protect,
  authorize('ADMIN', 'MANAGER', 'STAFF'),
  validate(orderValidation.getOrderSchema),
  orderController.advanceOrderStatus
);

router.post(
  '/admin/:id/confirm-complete',
  protect,
  authorize('ADMIN', 'MANAGER', 'STAFF'),
  validate(orderValidation.getOrderSchema),
  orderController.confirmPaymentAndComplete
);

router.get(
  '/status/next/:currentStatus',
  protect,
  authorize('ADMIN', 'MANAGER', 'STAFF'),
  orderController.getNextOrderStatus
);

export default router;
