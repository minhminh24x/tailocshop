// File: backend/server/routes/stats.route.js
import express from 'express';
import { statsController } from '../controllers/stats.controller.js';
import { protect, authorize } from '../middleware/auth.middleware.js';

const router = express.Router();

// Public stats for homepage / about page
router.get('/public', statsController.getPublicStats);

// Role-specific summaries
router.get('/staff-summary', protect, authorize('STAFF', 'MANAGER', 'ADMIN'), statsController.getStaffSummary);
router.get('/supplier-summary', protect, authorize('SUPPLIER', 'MANAGER', 'ADMIN'), statsController.getSupplierSummary);

// Shop-wide KPIs restricted to ADMIN & MANAGER (prevent exposing total shop revenue to regular STAFF)
router.get('/dashboard', protect, authorize('ADMIN', 'MANAGER'), statsController.getDashboardStats);
router.get('/recent-orders', protect, authorize('ADMIN', 'MANAGER', 'STAFF'), statsController.getRecentOrders);
router.get('/low-stock', protect, authorize('ADMIN', 'MANAGER', 'STAFF'), statsController.getLowStockItems);

export default router;
