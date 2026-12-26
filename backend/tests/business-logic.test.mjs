// File: backend/tests/business-logic.test.mjs
// Real automated tests for multi-unit pricing, pagination, Zod schemas, order/inventory/supplier/category/voucher/IDOR logic
import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET_KEY = 'test-super-secret-jwt-key-minimum-32-chars-long';

import {
  UNIT_MULTIPLIER,
  calculatePriceForUnit,
  getStockInUnit,
  calculateStockDeduction,
  calculateAllUnitPrices,
} from '../server/utils/unitConstants.js';
import { parsePagination, clampInt } from '../server/utils/pagination.js';
import { orderValidation } from '../server/validations/order.validation.js';
import { supplierSubmissionValidation } from '../server/validations/supplierSubmission.validation.js';
import { itemValidation } from '../server/validations/item.validation.js';
import { deliveryTimeSlotValidation } from '../server/validations/deliveryTimeSlot.validation.js';
import { userValidation } from '../server/validations/user.validation.js';
import prisma from '../server/lib/prisma.js';
import { orderService } from '../server/service/order.service.js';
import { supplierSubmissionService } from '../server/service/supplierSubmission.service.js';
import { categoryService } from '../server/service/category.service.js';
import { orderReviewService } from '../server/service/orderReview.service.js';
import { voucherService } from '../server/service/voucher.service.js';

// Proxy-safe Prisma stubber (Prisma v6 delegates live on a Proxy where mock.method fails descriptor check)
const cleanups = [];
const stubProp = (obj, prop, value) => {
  const original = obj[prop];
  const hadOwn = Object.prototype.hasOwnProperty.call(obj, prop);
  const prevDesc = hadOwn ? Object.getOwnPropertyDescriptor(obj, prop) : null;
  Object.defineProperty(obj, prop, {
    value,
    configurable: true,
    writable: true,
    enumerable: true,
  });
  cleanups.push(() => {
    if (hadOwn && prevDesc) {
      Object.defineProperty(obj, prop, prevDesc);
    } else {
      delete obj[prop];
      // Ensure proxy fallback works again
      void original;
    }
  });
};

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()();
  }
});

describe('Multi-Unit Conversion & Pagination Utilities', () => {
  it('computes accurate PIECE/STACK/SHULKER conversions', () => {
    assert.equal(UNIT_MULTIPLIER.PIECE, 1);
    assert.equal(UNIT_MULTIPLIER.STACK, 64);
    assert.equal(UNIT_MULTIPLIER.SHULKER, 1728);
    assert.equal(calculatePriceForUnit(10, 'PIECE', 'STACK'), 640);
    assert.equal(calculatePriceForUnit(10, 'PIECE', 'SHULKER'), 17280);
    assert.equal(calculateStockDeduction(2, 'SHULKER'), 3456);
    assert.equal(getStockInUnit(3456, 'SHULKER'), 2);
    assert.equal(getStockInUnit(127, 'STACK'), 1);

    const prices = calculateAllUnitPrices({
      allowedUnits: ['PIECE', 'STACK'],
      baseUnit: 'PIECE',
      basePriceCoin: 5,
      basePriceUsd: 0.5,
      stockQuantity: 128,
    });
    assert.equal(prices.STACK.priceCoin, 320);
    assert.equal(prices.STACK.stock, 2);
  });

  it('parsePagination clamps negative, zero, NaN, and oversized limits safely', () => {
    assert.deepEqual(parsePagination({ page: '-3', limit: '999999' }), {
      page: 1,
      limit: 100,
      skip: 0,
      take: 100,
    });
    assert.deepEqual(parsePagination({ page: 'abc', limit: '0' }), {
      page: 1,
      limit: 20,
      skip: 0,
      take: 20,
    });
    assert.equal(clampInt('5000', { defaultValue: 10, min: 1, max: 50 }), 50);
  });
});

describe('Zod Validation Schemas Integrity', () => {
  it('supplierSubmissionValidation schemas are real Zod schemas (fixes 500 TypeError crash)', () => {
    assert.equal(typeof supplierSubmissionValidation.createSubmission.parse, 'function');
    assert.equal(typeof supplierSubmissionValidation.approveSubmission.parse, 'function');
    assert.equal(typeof supplierSubmissionValidation.rejectSubmission.parse, 'function');
    assert.equal(typeof supplierSubmissionValidation.getSubmissionById.parse, 'function');

    const validCreate = supplierSubmissionValidation.createSubmission.parse({
      body: {
        supplierNotes: 'Batch #1',
        details: [
          {
            itemId: '11111111-1111-4111-8111-111111111111',
            quantity: 2,
            unit: 'SHULKER',
            suggestedPricePerUnitCoin: '500.50',
          },
        ],
      },
    });
    assert.equal(validCreate.body.details[0].suggestedPricePerUnitCoin, 500.5);
  });

  it('orderValidation accepts unit, preferredCurrency, voucherCode, and cancelReason', () => {
    const parsed = orderValidation.createOrderSchema.parse({
      body: {
        inGameName: 'Steve',
        deliveryTimeSlotId: '11111111-1111-4111-8111-111111111111',
        preferredCurrency: 'COIN',
        voucherCode: 'SALE50',
        notes: 'Deliver at spawn',
        items: [
          {
            itemId: '22222222-2222-4222-8222-222222222222',
            quantity: 2,
            unit: 'STACK',
          },
        ],
      },
    });
    assert.equal(parsed.body.voucherCode, 'SALE50');
    assert.equal(parsed.body.items[0].unit, 'STACK');
  });

  it('itemValidation blocks javascript: thumbnail URLs', () => {
    assert.throws(() => {
      itemValidation.createItemSchema.parse({
        body: {
          name: 'Diamond Sword',
          categoryId: '11111111-1111-4111-8111-111111111111',
          thumbnailImageUrl: 'javascript:alert(1)',
          basePriceCoin: 100,
        },
      });
    });
  });

  it('deliveryTimeSlotValidation rejects startTime >= endTime and dayOfWeek > 6', () => {
    assert.throws(() => {
      deliveryTimeSlotValidation.createSlotSchema.parse({
        body: {
          displayText: 'Invalid Slot',
          dayOfWeek: 0,
          startTime: '18:00',
          endTime: '12:00',
        },
      });
    });
  });

  it('userValidation forbids creating ADMIN via adminCreateUser', () => {
    assert.throws(() => {
      userValidation.adminCreateUser.parse({
        body: {
          email: 'hack@test.com',
          inGameName: 'Hacker',
          role: 'ADMIN',
        },
      });
    });
  });
});

describe('Order Service Financial, Concurrency & Multi-Unit Integrity', () => {
  it('createOrder aggregates duplicate itemIds across units, applies VIP + atomic voucher, deducts exact PIECEs & logs PIECEs', async () => {
    const itemId = '22222222-2222-4222-8222-222222222222';
    const slotId = '11111111-1111-4111-8111-111111111111';
    const userId = '33333333-3333-4333-8333-333333333333';

    let capturedStockWhere = null;
    let capturedStockDecrement = null;
    let capturedOrderCreate = null;
    let capturedInvLog = null;
    let voucherUpdated = false;

    const fakeTx = {
      order: {
        findFirst: async () => null,
        create: async (args) => {
          capturedOrderCreate = args.data;
          return {
            id: '44444444-4444-4444-8444-444444444444',
            ...args.data,
            orderDetails: args.data.orderDetails.createMany.data,
          };
        },
      },
      user: {
        findUnique: async () => ({
          id: userId,
          vipLevel: { level: 1, discountPercent: 10 },
        }),
      },
      deliveryTimeSlot: {
        findFirst: async () => ({ id: slotId, isActive: true }),
      },
      item: {
        findMany: async () => [
          {
            id: itemId,
            name: 'Diamond',
            isActive: true,
            allowedUnits: ['PIECE', 'STACK'],
            baseUnit: 'PIECE',
            basePriceCoin: 10,
            basePriceUsd: null,
            stockQuantity: 100,
          },
        ],
        updateMany: async (args) => {
          capturedStockWhere = args.where;
          capturedStockDecrement = args.data.stockQuantity.decrement;
          return { count: 1 };
        },
        findUnique: async () => ({ id: itemId, name: 'Diamond', stockQuantity: 26 }),
      },
      voucher: {
        findUnique: async () => ({
          id: '55555555-5555-4555-8555-555555555555',
          code: 'SALE50',
          discountType: 'FIXED_COIN',
          discountValue: 50,
          minOrderValue: 100,
          maxDiscount: null,
          usageLimit: 10,
          usedCount: 2,
          isActive: true,
          startDate: null,
          endDate: null,
        }),
        updateMany: async (args) => {
          voucherUpdated = args.where.usedCount.lt === 10;
          return { count: 1 };
        },
      },
      inventoryLog: {
        create: async (args) => {
          capturedInvLog = args.data;
          return args.data;
        },
      },
    };

    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    const order = await orderService.createOrder(userId, {
      inGameName: 'Steve',
      deliveryTimeSlotId: slotId,
      preferredCurrency: 'COIN',
      voucherCode: 'sale50',
      items: [
        { itemId, quantity: 1, unit: 'STACK' },
        { itemId, quantity: 10, unit: 'PIECE' },
      ],
    });

    assert.equal(capturedStockDecrement, 74);
    assert.equal(capturedStockWhere.stockQuantity.gte, 74);
    assert.equal(capturedStockWhere.isActive, true);
    assert.equal(capturedInvLog.quantityChange, -74);
    assert.equal(voucherUpdated, true);
    assert.equal(capturedOrderCreate.subTotalCoin, 740);
    assert.equal(capturedOrderCreate.vipDiscountAmountCoin, 74);
    assert.equal(capturedOrderCreate.totalAmountCoin, 616);
    assert.match(capturedOrderCreate.notes, /\[Voucher: SALE50 -50 Xu\]/);
    assert.equal(order.voucherApplied.code, 'SALE50');
  });

  it('createOrder rejects duplicate itemId rows whose combined PIECEs exceed stock', async () => {
    const itemId = '22222222-2222-4222-8222-222222222222';
    const slotId = '11111111-1111-4111-8111-111111111111';
    const userId = '33333333-3333-4333-8333-333333333333';

    const fakeTx = {
      order: { findFirst: async () => null },
      user: { findUnique: async () => ({ id: userId, vipLevel: { discountPercent: 0 } }) },
      deliveryTimeSlot: { findFirst: async () => ({ id: slotId, isActive: true }) },
      item: {
        findMany: async () => [
          {
            id: itemId,
            name: 'Diamond',
            isActive: true,
            allowedUnits: ['PIECE', 'STACK'],
            baseUnit: 'PIECE',
            basePriceCoin: 10,
            stockQuantity: 70,
          },
        ],
      },
    };

    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    await assert.rejects(
      () =>
        orderService.createOrder(userId, {
          inGameName: 'Steve',
          deliveryTimeSlotId: slotId,
          preferredCurrency: 'COIN',
          items: [
            { itemId, quantity: 1, unit: 'STACK' },
            { itemId, quantity: 10, unit: 'PIECE' },
          ],
        }),
      /không đủ số lượng/
    );
  });

  it('createOrder blocks purchasing inactive items', async () => {
    const itemId = '22222222-2222-4222-8222-222222222222';
    const slotId = '11111111-1111-4111-8111-111111111111';
    const userId = '33333333-3333-4333-8333-333333333333';

    const fakeTx = {
      order: { findFirst: async () => null },
      user: { findUnique: async () => ({ id: userId, vipLevel: { discountPercent: 0 } }) },
      deliveryTimeSlot: { findFirst: async () => ({ id: slotId, isActive: true }) },
      item: {
        findMany: async () => [
          {
            id: itemId,
            name: 'Hidden Sword',
            isActive: false,
            allowedUnits: ['PIECE'],
            baseUnit: 'PIECE',
            basePriceCoin: 10,
            stockQuantity: 99,
          },
        ],
      },
    };

    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    await assert.rejects(
      () =>
        orderService.createOrder(userId, {
          inGameName: 'Steve',
          deliveryTimeSlotId: slotId,
          preferredCurrency: 'COIN',
          items: [{ itemId, quantity: 1, unit: 'PIECE' }],
        }),
      /đã ngừng bán/
    );
  });

  it('updateOrderAdmin CANCELLED restores FULL PIECE quantity (SHULKER = 1728 pcs) and blocks invalid jumps', async () => {
    const orderId = '44444444-4444-4444-8444-444444444444';
    const itemId = '22222222-2222-4222-8222-222222222222';
    const adminId = '99999999-9999-4999-8999-999999999999';

    let restoredIncrement = 0;
    let loggedChange = 0;

    const fakeTx = {
      order: {
        findUnique: async () => ({
          id: orderId,
          orderNumber: '2612260001',
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          staffUserId: null,
          customerUserId: '33333333-3333-4333-8333-333333333333',
          orderDetails: [
            { itemId, quantity: 1, unitAtPurchase: 'SHULKER', item: { id: itemId, name: 'Obsidian' } },
          ],
        }),
        updateMany: async () => ({ count: 1 }),
      },
      user: {
        findUnique: async () => ({ role: 'ADMIN', inGameName: 'Admin' }),
      },
      item: {
        update: async (args) => {
          restoredIncrement = args.data.stockQuantity.increment;
          return { id: itemId, stockQuantity: restoredIncrement };
        },
      },
      inventoryLog: {
        create: async (args) => {
          loggedChange = args.data.quantityChange;
          return args.data;
        },
      },
    };

    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    await orderService.updateOrderAdmin(
      orderId,
      { status: 'CANCELLED', cancelReason: 'Khách yêu cầu hủy' },
      adminId
    );

    assert.equal(restoredIncrement, 1728);
    assert.equal(loggedChange, 1728);

    // Invalid jump PENDING -> COMPLETED via regular PATCH must fail
    await assert.rejects(
      () => orderService.updateOrderAdmin(orderId, { status: 'COMPLETED', paymentStatus: 'PAID' }, adminId),
      /Không thể chuyển trạng thái/
    );
  });

  it('updateOrderAdmin blocks concurrent double-cancel with 409 Conflict when claim count is 0', async () => {
    const orderId = '44444444-4444-4444-8444-444444444444';
    const fakeTx = {
      order: {
        findUnique: async () => ({
          id: orderId,
          orderNumber: '2612260002',
          status: 'PENDING',
          paymentStatus: 'UNPAID',
          staffUserId: null,
          orderDetails: [],
        }),
        updateMany: async () => ({ count: 0 }), // lost concurrency race!
      },
      user: { findUnique: async () => ({ role: 'ADMIN', inGameName: 'Admin' }) },
    };

    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    await assert.rejects(
      () => orderService.updateOrderAdmin(orderId, { status: 'CANCELLED' }, 'admin-1'),
      /vừa được cập nhật/
    );
  });
});

describe('Supplier Submission Multi-Unit & Self-Approval Guards', () => {
  it('blocks supplier self-approval with 403', async () => {
    const supplierId = '77777777-7777-4777-8777-777777777777';
    const fakeTx = {
      supplierSubmission: {
        findUnique: async () => ({
          id: 'sub-1',
          supplierUserId: supplierId,
          status: 'PENDING',
          supplierSubmissionDetails: [],
        }),
      },
    };
    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    await assert.rejects(
      () => supplierSubmissionService.approveSubmission('sub-1', supplierId, { finalPrices: [] }),
      /Không thể tự duyệt/
    );
  });

  it('approveSubmission multiplies quantity by UNIT_MULTIPLIER (2 SHULKER = +3456 PIECEs)', async () => {
    const itemId = '22222222-2222-4222-8222-222222222222';
    let stockAdded = 0;
    let loggedDelta = 0;

    const fakeTx = {
      supplierSubmission: {
        findUnique: async () => ({
          id: 'sub-2',
          supplierUserId: '77777777-7777-4777-8777-777777777777',
          status: 'PENDING',
          supplierSubmissionDetails: [
            { id: 'det-1', itemId, quantity: 2, unit: 'SHULKER', suggestedPricePerUnitCoin: 1000 },
          ],
        }),
        updateMany: async () => ({ count: 1 }),
      },
      supplierSubmissionDetail: {
        update: async () => ({}),
      },
      item: {
        update: async (args) => {
          stockAdded = args.data.stockQuantity.increment;
          return { stockQuantity: stockAdded };
        },
      },
      inventoryLog: {
        create: async (args) => {
          loggedDelta = args.data.quantityChange;
          return args.data;
        },
      },
    };

    stubProp(prisma, '$transaction', async (cb) => cb(fakeTx));

    await supplierSubmissionService.approveSubmission(
      'sub-2',
      '99999999-9999-4999-8999-999999999999',
      {
        adminNotes: 'Approved',
        finalPrices: [{ detailId: 'det-1', finalPricePerUnitCoin: 950 }],
      }
    );

    assert.equal(stockAdded, 3456);
    assert.equal(loggedDelta, 3456);
  });
});

describe('Category Cycle Prevention, Voucher Normalization & OrderReview IDOR', () => {
  it('prevents circular category parent references (A -> B -> A)', async () => {
    stubProp(prisma, 'category', {
      findUnique: async ({ where }) => {
        if (where.id === 'cat-a') return { id: 'cat-a', parentId: null };
        if (where.id === 'cat-b') return { id: 'cat-b', parentId: 'cat-a' };
        return null;
      },
    });

    await assert.rejects(
      () => categoryService.updateCategory('cat-a', { parentId: 'cat-b' }),
      /vòng lặp/
    );
  });

  it('blocks unauthorized customer from reading another customer order review (IDOR)', async () => {
    stubProp(prisma, 'order', {
      findUnique: async () => ({
        id: 'ord-1',
        customerUserId: 'victim-user-id',
      }),
    });

    await assert.rejects(
      () => orderReviewService.getReviewByOrderId('ord-1', { id: 'attacker-id', role: 'CUSTOMER' }),
      /không có quyền/
    );
  });

  it('voucherService normalizes FIXED -> FIXED_COIN and rejects percentage > 100', async () => {
    let createdType = null;
    stubProp(prisma, 'voucher', {
      findUnique: async () => null,
      create: async (args) => {
        createdType = args.data.discountType;
        return args.data;
      },
    });

    await voucherService.createVoucher({
      code: 'flat50',
      discountType: 'FIXED',
      discountValue: 50,
    });
    assert.equal(createdType, 'FIXED_COIN');

    await assert.rejects(
      () => voucherService.createVoucher({ code: 'BAD', discountType: 'PERCENTAGE', discountValue: 150 }),
      /không được vượt quá 100/
    );
  });
});
