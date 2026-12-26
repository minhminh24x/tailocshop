// server/service/item.service.js
import httpStatus from 'http-status';
import slugify from 'slugify';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';
import { calculateAllUnitPrices } from '../utils/unitConstants.js';
import { parsePagination } from '../utils/pagination.js';

const VALID_UNITS = ['PIECE', 'STACK', 'SHULKER'];

const enrichItem = (item) => ({
  ...item,
  pricesPerUnit: calculateAllUnitPrices(item),
});

const createItem = async (itemBody) => {
  const {
    categoryId,
    name,
    description = null,
    thumbnailImageUrl = null,
    allowedUnits = ['PIECE'],
    baseUnit = 'PIECE',
    basePriceCoin,
    basePriceUsd,
    priceCoin,
    priceUsd,
    stockQuantity = 0,
    isActive = true,
  } = itemBody;

  const category = await prisma.category.findUnique({
    where: { id: categoryId },
  });
  if (!category) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Danh mục không tồn tại');
  }

  const cleanName = String(name).trim();
  const slug = slugify(cleanName, { lower: true, strict: true, locale: 'vi' });

  const existingItem = await prisma.item.findUnique({
    where: { slug },
  });
  if (existingItem) {
    throw new ApiError(httpStatus.BAD_REQUEST, `Vật phẩm "${cleanName}" đã tồn tại`);
  }

  const dedupedUnits = Array.from(new Set(allowedUnits));
  for (const unit of dedupedUnits) {
    if (!VALID_UNITS.includes(unit)) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Đơn vị "${unit}" không hợp lệ`);
    }
  }
  if (!dedupedUnits.includes(baseUnit)) {
    throw new ApiError(httpStatus.BAD_REQUEST, `baseUnit "${baseUnit}" phải nằm trong allowedUnits`);
  }

  const resolvedCoin = basePriceCoin ?? priceCoin ?? null;
  const resolvedUsd = basePriceUsd ?? priceUsd ?? null;
  if ((!resolvedCoin || resolvedCoin <= 0) && (!resolvedUsd || resolvedUsd <= 0)) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Vật phẩm phải có ít nhất giá Xu hoặc giá USD lớn hơn 0');
  }

  const createdItem = await prisma.item.create({
    data: {
      name: cleanName,
      slug,
      description,
      thumbnailImageUrl: thumbnailImageUrl || null,
      allowedUnits: dedupedUnits,
      baseUnit,
      basePriceCoin: resolvedCoin,
      basePriceUsd: resolvedUsd,
      priceCoin: resolvedCoin,
      priceUsd: resolvedUsd,
      stockQuantity,
      isActive,
      category: {
        connect: { id: categoryId },
      },
    },
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
  });

  return enrichItem(createdItem);
};

const getAllItemsAdmin = async () => {
  const items = await prisma.item.findMany({
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  return items.map(enrichItem);
};

const getAllItems = async (query = {}) => {
  const { categoryId, search, sortBy } = query;
  const { page, limit, skip, take } = parsePagination(query, { defaultLimit: 20, maxLimit: 200 });

  const where = { isActive: true };

  if (categoryId) {
    where.categoryId = categoryId;
  }

  if (search && String(search).trim()) {
    where.name = { contains: String(search).trim(), mode: 'insensitive' };
  }

  let orderBy = { createdAt: 'desc' };
  if (sortBy === 'price-asc') orderBy = { basePriceCoin: 'asc' };
  else if (sortBy === 'price-desc') orderBy = { basePriceCoin: 'desc' };
  else if (sortBy === 'name-asc') orderBy = { name: 'asc' };
  else if (sortBy === 'stock-desc') orderBy = { stockQuantity: 'desc' };

  const [items, total] = await Promise.all([
    prisma.item.findMany({
      where,
      include: {
        category: {
          select: { id: true, name: true, slug: true },
        },
      },
      orderBy,
      skip,
      take,
    }),
    prisma.item.count({ where }),
  ]);

  return {
    data: items.map(enrichItem),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / take),
    },
  };
};

const getItemBySlug = async (slug) => {
  const item = await prisma.item.findFirst({
    where: { slug, isActive: true },
    include: { category: true },
  });

  if (!item) return null;

  return enrichItem(item);
};

const updateItem = async (id, updateBody) => {
  const {
    name,
    description,
    thumbnailImageUrl,
    categoryId,
    allowedUnits,
    baseUnit,
    basePriceCoin,
    basePriceUsd,
    priceCoin,
    priceUsd,
    stockQuantity,
    isActive,
  } = updateBody;

  const itemToUpdate = await prisma.item.findUnique({ where: { id } });
  if (!itemToUpdate) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy vật phẩm');
  }

  const data = {};

  if (name !== undefined) {
    const cleanName = String(name).trim();
    const newSlug = slugify(cleanName, { lower: true, strict: true, locale: 'vi' });

    const existingItem = await prisma.item.findFirst({
      where: { slug: newSlug, NOT: { id } },
    });
    if (existingItem) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Vật phẩm với tên này đã tồn tại');
    }

    data.name = cleanName;
    data.slug = newSlug;
  }

  if (description !== undefined) data.description = description;
  if (thumbnailImageUrl !== undefined) data.thumbnailImageUrl = thumbnailImageUrl || null;
  if (stockQuantity !== undefined) data.stockQuantity = stockQuantity;
  if (isActive !== undefined) data.isActive = isActive;

  if (categoryId !== undefined) {
    const category = await prisma.category.findUnique({ where: { id: categoryId } });
    if (!category) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Danh mục không tồn tại');
    }
    data.category = { connect: { id: categoryId } };
  }

  const finalAllowedUnits = allowedUnits
    ? Array.from(new Set(allowedUnits))
    : itemToUpdate.allowedUnits;
  const finalBaseUnit = baseUnit || itemToUpdate.baseUnit;

  if (allowedUnits !== undefined) {
    for (const unit of finalAllowedUnits) {
      if (!VALID_UNITS.includes(unit)) {
        throw new ApiError(httpStatus.BAD_REQUEST, `Đơn vị "${unit}" không hợp lệ`);
      }
    }
    data.allowedUnits = finalAllowedUnits;
  }

  // Always enforce baseUnit ∈ allowedUnits invariant even if only one of the two changed
  if (!finalAllowedUnits.includes(finalBaseUnit)) {
    throw new ApiError(
      httpStatus.BAD_REQUEST,
      `baseUnit "${finalBaseUnit}" phải nằm trong allowedUnits (${finalAllowedUnits.join(', ')})`
    );
  }
  if (baseUnit !== undefined) {
    data.baseUnit = baseUnit;
  }

  if (basePriceCoin !== undefined) {
    data.basePriceCoin = basePriceCoin;
    data.priceCoin = basePriceCoin;
  } else if (priceCoin !== undefined) {
    data.basePriceCoin = priceCoin;
    data.priceCoin = priceCoin;
  }

  if (basePriceUsd !== undefined) {
    data.basePriceUsd = basePriceUsd;
    data.priceUsd = basePriceUsd;
  } else if (priceUsd !== undefined) {
    data.basePriceUsd = priceUsd;
    data.priceUsd = priceUsd;
  }

  const updatedItem = await prisma.item.update({
    where: { id },
    data,
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
  });

  return enrichItem(updatedItem);
};

const getFeaturedItems = async () => {
  const items = await prisma.item.findMany({
    where: { isActive: true },
    orderBy: { stockQuantity: 'desc' },
    take: 4,
    include: {
      category: {
        select: { id: true, name: true, slug: true },
      },
    },
  });
  return items.map(enrichItem);
};

const deleteItem = async (id) => {
  return prisma.item.delete({
    where: { id },
  });
};

export const itemService = {
  createItem,
  getAllItems,
  getAllItemsAdmin,
  getFeaturedItems,
  getItemBySlug,
  updateItem,
  deleteItem,
};
