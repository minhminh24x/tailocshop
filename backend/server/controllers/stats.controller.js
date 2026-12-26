// File: backend/server/controllers/stats.controller.js
import httpStatus from 'http-status';
import asyncHandler from '../utils/asyncHandler.js';
import { statsService } from '../service/stats.service.js';
import { clampInt } from '../utils/pagination.js';

const getDashboardStats = asyncHandler(async (req, res) => {
  const stats = await statsService.getDashboardStats();
  res.status(httpStatus.OK).send(stats);
});

const getRecentOrders = asyncHandler(async (req, res) => {
  const limit = clampInt(req.query.limit, { defaultValue: 5, min: 1, max: 50 });
  const orders = await statsService.getRecentOrders(limit);
  res.status(httpStatus.OK).send(orders);
});

const getLowStockItems = asyncHandler(async (req, res) => {
  const threshold = clampInt(req.query.threshold, { defaultValue: 10, min: 0, max: 100000 });
  const limit = clampInt(req.query.limit, { defaultValue: 10, min: 1, max: 100 });
  const items = await statsService.getLowStockItems(threshold, limit);
  res.status(httpStatus.OK).send(items);
});

const getPublicStats = asyncHandler(async (req, res) => {
  const stats = await statsService.getPublicStats();
  res.status(httpStatus.OK).send(stats);
});

const getStaffSummary = asyncHandler(async (req, res) => {
  const stats = await statsService.getStaffSummary(req.user.id);
  res.status(httpStatus.OK).send(stats);
});

const getSupplierSummary = asyncHandler(async (req, res) => {
  const stats = await statsService.getSupplierSummary(req.user.id);
  res.status(httpStatus.OK).send(stats);
});

export const statsController = {
  getDashboardStats,
  getRecentOrders,
  getLowStockItems,
  getPublicStats,
  getStaffSummary,
  getSupplierSummary,
};
