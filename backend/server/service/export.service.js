// File: backend/server/service/export.service.js
// CSV export service with spreadsheet formula-injection protection (CWE-1236)
import prisma from '../lib/prisma.js';
import { escapeCsvCell } from '../utils/sanitize.js';

const generateCSV = (data, columns) => {
  const BOM = '\uFEFF';
  const header = columns.map((col) => escapeCsvCell(col.label)).join(',');

  const rows = data.map((item) => {
    return columns
      .map((col) => {
        let value = item[col.key];
        if (col.key.includes('.')) {
          value = col.key.split('.').reduce((obj, key) => obj?.[key], item);
        }
        return escapeCsvCell(value);
      })
      .join(',');
  });

  return BOM + [header, ...rows].join('\r\n');
};

export const exportOrdersCSV = async (filters = {}) => {
  const { status, paymentStatus, fromDate, toDate } = filters;

  const where = {};
  if (status && ['PENDING', 'PREPARING', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'].includes(status)) {
    where.status = status;
  }
  if (paymentStatus && ['UNPAID', 'PAID'].includes(paymentStatus)) {
    where.paymentStatus = paymentStatus;
  }
  if (fromDate || toDate) {
    where.createdAt = {};
    if (fromDate) {
      const d = new Date(fromDate);
      if (!Number.isNaN(d.getTime())) where.createdAt.gte = d;
    }
    if (toDate) {
      const d = new Date(toDate);
      if (!Number.isNaN(d.getTime())) where.createdAt.lte = d;
    }
    if (Object.keys(where.createdAt).length === 0) delete where.createdAt;
  }

  const orders = await prisma.order.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include: {
      customer: { select: { email: true, inGameName: true } },
      staff: { select: { email: true, inGameName: true } },
      deliveryTimeSlot: { select: { displayText: true } },
      orderDetails: {
        include: { item: { select: { name: true } } },
      },
    },
  });

  const columns = [
    { key: 'orderNumber', label: 'Mã đơn hàng' },
    { key: 'createdAt', label: 'Ngày tạo' },
    { key: 'inGameName', label: 'Tên trong game' },
    { key: 'customer.email', label: 'Email khách hàng' },
    { key: 'status', label: 'Trạng thái' },
    { key: 'paymentStatus', label: 'Thanh toán' },
    { key: 'totalAmountCoin', label: 'Tổng Xu' },
    { key: 'totalAmountUsd', label: 'Tổng USD' },
    { key: 'vipDiscountAmountCoin', label: 'Giảm giá VIP' },
    { key: 'deliveryTimeSlot.displayText', label: 'Khung giờ' },
    { key: 'staff.inGameName', label: 'Nhân viên xử lý' },
    { key: 'itemCount', label: 'Số dòng sản phẩm' },
    { key: 'itemList', label: 'Danh sách sản phẩm' },
    { key: 'notes', label: 'Ghi chú / Voucher' },
  ];

  const transformedData = orders.map((order) => ({
    ...order,
    createdAt: new Date(order.createdAt),
    totalAmountCoin: parseFloat(order.totalAmountCoin) || 0,
    totalAmountUsd: parseFloat(order.totalAmountUsd) || 0,
    vipDiscountAmountCoin: parseFloat(order.vipDiscountAmountCoin) || 0,
    itemCount: order.orderDetails.length,
    itemList: order.orderDetails
      .map((d) => `${d.item?.name || 'Unknown'} x${d.quantity} (${d.unitAtPurchase || 'PIECE'})`)
      .join('; '),
  }));

  return {
    csv: generateCSV(transformedData, columns),
    count: orders.length,
    filename: `orders_export_${new Date().toISOString().slice(0, 10)}.csv`,
  };
};

export const exportInventoryCSV = async (filters = {}) => {
  const { categoryId, lowStockOnly, threshold = 10 } = filters;

  const where = {};
  if (categoryId) where.categoryId = categoryId;
  if (lowStockOnly === 'true') {
    const parsedThreshold = Number.parseInt(threshold, 10);
    where.stockQuantity = { lte: Number.isFinite(parsedThreshold) ? parsedThreshold : 10 };
  }

  const items = await prisma.item.findMany({
    where,
    orderBy: { name: 'asc' },
    include: {
      category: { select: { name: true } },
    },
  });

  const columns = [
    { key: 'name', label: 'Tên sản phẩm' },
    { key: 'slug', label: 'Slug' },
    { key: 'baseUnit', label: 'Đơn vị cơ sở' },
    { key: 'allowedUnitsLabel', label: 'Đơn vị bán' },
    { key: 'category.name', label: 'Danh mục' },
    { key: 'basePriceCoin', label: 'Giá Xu (theo đơn vị cơ sở)' },
    { key: 'basePriceUsd', label: 'Giá USD (theo đơn vị cơ sở)' },
    { key: 'stockQuantity', label: 'Tồn kho (PIECE)' },
    { key: 'isActiveLabel', label: 'Trạng thái' },
    { key: 'createdAt', label: 'Ngày tạo' },
    { key: 'updatedAt', label: 'Cập nhật' },
  ];

  const transformedData = items.map((item) => ({
    ...item,
    allowedUnitsLabel: (item.allowedUnits || ['PIECE']).join(', '),
    basePriceCoin: parseFloat(item.basePriceCoin ?? item.priceCoin) || 0,
    basePriceUsd: parseFloat(item.basePriceUsd ?? item.priceUsd) || 0,
    isActiveLabel: item.isActive ? 'Đang bán' : 'Ngừng bán',
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
  }));

  return {
    csv: generateCSV(transformedData, columns),
    count: items.length,
    filename: `inventory_export_${new Date().toISOString().slice(0, 10)}.csv`,
  };
};

export const exportCustomersCSV = async () => {
  const users = await prisma.user.findMany({
    where: { role: 'CUSTOMER' },
    orderBy: { createdAt: 'desc' },
    include: {
      vipLevel: { select: { name: true } },
    },
  });

  const columns = [
    { key: 'email', label: 'Email' },
    { key: 'inGameName', label: 'Tên trong game' },
    { key: 'vipLevel.name', label: 'Cấp VIP' },
    { key: 'totalSpentCoin', label: 'Tổng chi tiêu (Xu)' },
    { key: 'banStatus', label: 'Trạng thái' },
    { key: 'createdAt', label: 'Ngày đăng ký' },
  ];

  const transformedData = users.map((user) => ({
    ...user,
    totalSpentCoin: parseFloat(user.totalSpentCoin) || 0,
    banStatus: user.isBanned ? 'Bị khóa' : 'Hoạt động',
    createdAt: new Date(user.createdAt),
  }));

  return {
    csv: generateCSV(transformedData, columns),
    count: users.length,
    filename: `customers_export_${new Date().toISOString().slice(0, 10)}.csv`,
  };
};

export const exportService = {
  exportOrdersCSV,
  exportInventoryCSV,
  exportCustomersCSV,
};
