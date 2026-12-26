// File: backend/server/controllers/inventory.controller.js
import httpStatus from 'http-status';
import asyncHandler from '../utils/asyncHandler.js';
import { inventoryService } from '../service/inventory.service.js';

const getInventoryLogs = asyncHandler(async (req, res) => {
  const result = await inventoryService.getInventoryLogs(req.query);
  res.status(httpStatus.OK).json(result);
});

const adjustStock = asyncHandler(async (req, res) => {
  const result = await inventoryService.adjustStock(req.user.id, req.body);
  res.status(httpStatus.OK).json(result);
});

export const inventoryController = {
  getInventoryLogs,
  adjustStock,
};
