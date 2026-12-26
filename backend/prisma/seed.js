// File: prisma/seed.js
// Development-only database seed script aligned with multi-unit schema
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { DEFAULT_TIMESLOT_ID } from '../server/utils/constants.js';

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PROD_SEED !== 'true') {
    throw new Error('Refusing to run destructive seed in production! Set ALLOW_PROD_SEED=true only if intentional.');
  }

  console.log('🌱 Starting development seed...\n');

  const seedPassword = process.env.SEED_DEFAULT_PASSWORD || 'TaiLoc@Dev2026!';
  const pass = await bcrypt.hash(seedPassword, 12);

  // 1. Clear existing records in FK-safe order
  await prisma.orderReview.deleteMany();
  await prisma.inventoryLog.deleteMany();
  await prisma.supplierSubmissionDetail.deleteMany();
  await prisma.supplierSubmission.deleteMany();
  await prisma.orderDetail.deleteMany();
  await prisma.order.deleteMany();
  await prisma.review.deleteMany();
  await prisma.wishlist.deleteMany();
  await prisma.pendingOTP.deleteMany();
  await prisma.application.deleteMany();
  await prisma.voucher.deleteMany();
  await prisma.item.deleteMany();
  await prisma.category.deleteMany();
  await prisma.deliveryTimeSlot.deleteMany();
  await prisma.currencyExchangeRate.deleteMany();
  await prisma.user.deleteMany();
  await prisma.vipLevel.deleteMany();

  // 2. VIP Levels
  await prisma.vipLevel.createMany({
    data: [
      { level: 0, name: 'Tân Thủ', coinThreshold: 0, discountPercent: 0 },
      { level: 1, name: 'Chiến Binh', coinThreshold: 500, discountPercent: 5 },
      { level: 2, name: 'Tinh Anh', coinThreshold: 2000, discountPercent: 10 },
      { level: 3, name: 'Đại Gia', coinThreshold: 5000, discountPercent: 15 },
      { level: 4, name: 'Huyền Thoại', coinThreshold: 10000, discountPercent: 20 },
    ],
  });

  // 3. Users (ADMIN, STAFF, SUPPLIER, CUSTOMER)
  const admin = await prisma.user.create({
    data: {
      email: 'admin@tailocshop.com',
      passwordHash: pass,
      role: 'ADMIN',
      inGameName: 'MinhMinh24x',
      mustChangePassword: false,
    },
  });

  await prisma.user.create({
    data: {
      email: 'staff@tailocshop.com',
      passwordHash: pass,
      role: 'STAFF',
      inGameName: 'StaffTaiLoc',
      mustChangePassword: false,
    },
  });

  await prisma.user.create({
    data: {
      email: 'supplier@tailocshop.com',
      passwordHash: pass,
      role: 'SUPPLIER',
      inGameName: 'SupplierTaiLoc',
      mustChangePassword: false,
    },
  });

  const customer = await prisma.user.create({
    data: {
      email: 'player1@gmail.com',
      passwordHash: pass,
      role: 'CUSTOMER',
      inGameName: 'ProPlayer99',
      mustChangePassword: false,
    },
  });

  // 4. Exchange Rate
  await prisma.currencyExchangeRate.create({
    data: {
      rate: 1000,
      rateType: 'XU_TO_USD',
      updatedById: admin.id,
    },
  });

  // 5. Categories
  const [cat1, cat2, cat3, cat4, cat5] = await Promise.all([
    prisma.category.create({ data: { name: 'Vật Phẩm Hiếm', slug: 'vat-pham-hiem' } }),
    prisma.category.create({ data: { name: 'Trang Bị', slug: 'trang-bi' } }),
    prisma.category.create({ data: { name: 'Khối Vật Liệu', slug: 'khoi-vat-lieu' } }),
    prisma.category.create({ data: { name: 'Đồ Ăn', slug: 'do-an' } }),
    prisma.category.create({ data: { name: 'Spawner', slug: 'spawner' } }),
  ]);

  // 6. Multi-unit Items (aligned with current Prisma schema)
  const itemDefinitions = [
    {
      name: 'Kim Cương',
      slug: 'kim-cuong',
      allowedUnits: ['PIECE', 'STACK', 'SHULKER'],
      baseUnit: 'PIECE',
      basePriceCoin: 50,
      basePriceUsd: 5,
      stockQuantity: 3456,
      categoryId: cat1.id,
    },
    {
      name: 'Ngọc Ender',
      slug: 'ngoc-ender',
      allowedUnits: ['PIECE', 'STACK'],
      baseUnit: 'PIECE',
      basePriceCoin: 100,
      basePriceUsd: 10,
      stockQuantity: 640,
      categoryId: cat1.id,
    },
    {
      name: 'Elytra',
      slug: 'elytra',
      allowedUnits: ['PIECE'],
      baseUnit: 'PIECE',
      basePriceCoin: 500,
      basePriceUsd: 50,
      stockQuantity: 20,
      categoryId: cat1.id,
    },
    {
      name: 'Kiếm Kim Cương',
      slug: 'kiem-kim-cuong',
      allowedUnits: ['PIECE'],
      baseUnit: 'PIECE',
      basePriceCoin: 150,
      basePriceUsd: 15,
      stockQuantity: 100,
      categoryId: cat2.id,
    },
    {
      name: 'Obsidian',
      slug: 'obsidian',
      allowedUnits: ['STACK', 'SHULKER'],
      baseUnit: 'STACK',
      basePriceCoin: 20,
      basePriceUsd: null,
      stockQuantity: 6400,
      categoryId: cat3.id,
    },
    {
      name: 'Golden Apple',
      slug: 'golden-apple',
      allowedUnits: ['PIECE', 'STACK'],
      baseUnit: 'PIECE',
      basePriceCoin: 80,
      basePriceUsd: 8,
      stockQuantity: 320,
      categoryId: cat4.id,
    },
    {
      name: 'Zombie Spawner',
      slug: 'zombie-spawner',
      allowedUnits: ['PIECE'],
      baseUnit: 'PIECE',
      basePriceCoin: 1000,
      basePriceUsd: 100,
      stockQuantity: 10,
      categoryId: cat5.id,
    },
  ];

  const items = [];
  for (const def of itemDefinitions) {
    items.push(
      await prisma.item.create({
        data: {
          ...def,
          priceCoin: def.basePriceCoin,
          priceUsd: def.basePriceUsd,
        },
      })
    );
  }

  // 7. Delivery Time Slots (including system default slot)
  await prisma.deliveryTimeSlot.createMany({
    data: [
      {
        id: DEFAULT_TIMESLOT_ID,
        displayText: 'Giao hàng sớm nhất có thể',
        dayOfWeek: 0,
        startTime: '00:00',
        endTime: '23:59',
        isActive: true,
      },
      { displayText: 'Sáng (08:00 - 12:00)', dayOfWeek: 0, startTime: '08:00', endTime: '12:00', isActive: true },
      { displayText: 'Chiều (13:00 - 17:00)', dayOfWeek: 0, startTime: '13:00', endTime: '17:00', isActive: true },
      { displayText: 'Tối (18:00 - 21:00)', dayOfWeek: 0, startTime: '18:00', endTime: '21:00', isActive: true },
    ],
  });

  // 8. Vouchers
  await prisma.voucher.createMany({
    data: [
      {
        code: 'WELCOME10',
        description: 'Giảm 10 phần trăm',
        discountType: 'PERCENTAGE',
        discountValue: 10,
        minOrderValue: 100,
        maxDiscount: 50,
        usageLimit: 100,
        isActive: true,
      },
      {
        code: 'SALE50',
        description: 'Giảm 50 Xu',
        discountType: 'FIXED_COIN',
        discountValue: 50,
        minOrderValue: 500,
        usageLimit: 50,
        isActive: true,
      },
    ],
  });

  // 9. Reviews & Wishlist
  await prisma.review.createMany({
    data: [
      { userId: customer.id, itemId: items[0].id, rating: 5, comment: 'Sản phẩm rất tốt!', isApproved: true },
      { userId: customer.id, itemId: items[3].id, rating: 5, comment: 'Giao hàng nhanh chóng!', isApproved: true },
    ],
  });

  await prisma.wishlist.createMany({
    data: [
      { userId: customer.id, itemId: items[2].id },
      { userId: customer.id, itemId: items[6].id },
    ],
  });

  console.log('✅ Development seed complete.');
}

main()
  .catch((e) => {
    console.error('❌ Seed error:', e.message);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
