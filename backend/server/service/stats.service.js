// File: backend/server/service/stats.service.js
import prisma from '../lib/prisma.js';
import { cacheWrapper } from '../lib/cache.js';

const getDashboardStats = async () => {
  return cacheWrapper('stats:dashboard', async () => {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfLastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    // Use lt: startOfMonth for prior month so the entire last day of last month is included
    const [
      totalOrders,
      ordersThisMonth,
      ordersLastMonth,
      pendingOrders,
      newCustomersThisMonth,
      newCustomersLastMonth,
      totalCustomers,
      completedOrdersThisMonth,
      completedOrdersLastMonth,
      totalInventory,
      lowStockItems,
    ] = await Promise.all([
      prisma.order.count(),
      prisma.order.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.order.count({ where: { createdAt: { gte: startOfLastMonth, lt: startOfMonth } } }),
      prisma.order.count({ where: { status: 'PENDING' } }),
      prisma.user.count({ where: { role: 'CUSTOMER', createdAt: { gte: startOfMonth } } }),
      prisma.user.count({ where: { role: 'CUSTOMER', createdAt: { gte: startOfLastMonth, lt: startOfMonth } } }),
      prisma.user.count({ where: { role: 'CUSTOMER' } }),
      prisma.order.aggregate({
        where: { status: 'COMPLETED', createdAt: { gte: startOfMonth } },
        _sum: { totalAmountCoin: true, totalAmountUsd: true },
      }),
      prisma.order.aggregate({
        where: { status: 'COMPLETED', createdAt: { gte: startOfLastMonth, lt: startOfMonth } },
        _sum: { totalAmountCoin: true, totalAmountUsd: true },
      }),
      prisma.item.aggregate({
        where: { isActive: true },
        _sum: { stockQuantity: true },
      }),
      prisma.item.count({
        where: { isActive: true, stockQuantity: { lte: 10 } },
      }),
    ]);

    const calcChange = (current, previous) => {
      if (previous === 0) return current > 0 ? 100 : 0;
      return Math.round(((current - previous) / previous) * 100);
    };

    const revenueThisMonth = parseFloat(completedOrdersThisMonth._sum.totalAmountCoin || 0);
    const revenueLastMonth = parseFloat(completedOrdersLastMonth._sum.totalAmountCoin || 0);
    const revenueUsdThisMonth = parseFloat(completedOrdersThisMonth._sum.totalAmountUsd || 0);

    return {
      orders: {
        total: totalOrders,
        thisMonth: ordersThisMonth,
        pending: pendingOrders,
        changePercent: calcChange(ordersThisMonth, ordersLastMonth),
      },
      customers: {
        total: totalCustomers,
        newThisMonth: newCustomersThisMonth,
        changePercent: calcChange(newCustomersThisMonth, newCustomersLastMonth),
      },
      revenue: {
        coinThisMonth: revenueThisMonth,
        usdThisMonth: revenueUsdThisMonth,
        changePercent: calcChange(revenueThisMonth, revenueLastMonth),
      },
      inventory: {
        totalStock: totalInventory._sum.stockQuantity || 0,
        lowStockCount: lowStockItems,
      },
      generatedAt: new Date().toISOString(),
    };
  }, 30);
};

const getRecentOrders = async (limit = 5) => {
  return prisma.order.findMany({
    take: limit,
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      paymentStatus: true,
      totalAmountCoin: true,
      totalAmountUsd: true,
      createdAt: true,
      customer: {
        select: { inGameName: true },
      },
    },
  });
};

const getLowStockItems = async (threshold = 10, limit = 10) => {
  return prisma.item.findMany({
    where: {
      isActive: true,
      stockQuantity: { lte: threshold },
    },
    take: limit,
    orderBy: { stockQuantity: 'asc' },
    select: {
      id: true,
      name: true,
      stockQuantity: true,
      baseUnit: true,
      thumbnailImageUrl: true,
    },
  });
};

const getPublicStats = async () => {
  return cacheWrapper('stats:public', async () => {
    const [totalCustomers, totalOrders, completedOrders] = await Promise.all([
      prisma.user.count({ where: { role: 'CUSTOMER' } }),
      prisma.order.count(),
      prisma.order.count({ where: { status: 'COMPLETED' } }),
    ]);

    const satisfactionRate =
      totalOrders > 0 ? Math.round((completedOrders / totalOrders) * 100) : 99;

    return {
      customers: totalCustomers,
      orders: totalOrders,
      // Backward-compatible aliases for clients expecting totalCustomers/totalOrders
      totalCustomers,
      totalOrders,
      satisfaction: satisfactionRate,
      support: '24/7',
    };
  }, 60);
};

const getStaffSummary = async (userId) => {
  const now = new Date();
  const vietnamNow = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
  const todayStart = new Date(vietnamNow.getFullYear(), vietnamNow.getMonth(), vietnamNow.getDate());

  const [pendingOrders, processingOrders, completedOrders, revenue, todayOrders] = await Promise.all([
    prisma.order.count({
      where: { status: 'PENDING', staffUserId: null },
    }),
    prisma.order.count({
      where: { status: { in: ['PREPARING', 'READY_FOR_DELIVERY'] }, staffUserId: userId },
    }),
    prisma.order.count({
      where: { status: 'COMPLETED', staffUserId: userId },
    }),
    prisma.order.aggregate({
      where: { status: 'COMPLETED', staffUserId: userId },
      _sum: { totalAmountCoin: true, totalAmountUsd: true },
    }),
    prisma.order.count({
      where: {
        staffUserId: userId,
        OR: [{ preparingAt: { gte: todayStart } }, { completedAt: { gte: todayStart } }],
      },
    }),
  ]);

  return {
    pendingOrders,
    processingOrders,
    completedOrders,
    totalRevenue: parseFloat(revenue._sum.totalAmountCoin) || 0,
    totalRevenueUsd: parseFloat(revenue._sum.totalAmountUsd) || 0,
    todayOrders,
  };
};

/**
 * Supplier Dashboard Summary: accurate counts per status + real Coin earnings (totalValueCoin)
 */
const getSupplierSummary = async (userId) => {
  const [pendingSubmissions, approvedSubmissions, rejectedSubmissions, earningsAgg] = await Promise.all([
    prisma.supplierSubmission.count({
      where: { supplierUserId: userId, status: 'PENDING' },
    }),
    prisma.supplierSubmission.count({
      where: { supplierUserId: userId, status: 'APPROVED' },
    }),
    prisma.supplierSubmission.count({
      where: { supplierUserId: userId, status: 'REJECTED' },
    }),
    prisma.supplierSubmission.aggregate({
      where: { supplierUserId: userId, status: 'APPROVED' },
      _sum: { totalValueCoin: true },
    }),
  ]);

  return {
    pendingSubmissions,
    approvedSubmissions,
    rejectedSubmissions,
    totalEarnings: parseFloat(earningsAgg._sum.totalValueCoin) || 0,
  };
};

export const statsService = {
  getDashboardStats,
  getRecentOrders,
  getLowStockItems,
  getPublicStats,
  getStaffSummary,
  getSupplierSummary,
};
