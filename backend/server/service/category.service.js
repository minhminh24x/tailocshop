// server/service/category.service.js
import httpStatus from 'http-status';
import slugify from 'slugify';
import prisma from '../lib/prisma.js';
import ApiError from '../utils/ApiError.js';

const getAllCategories = async () => {
  return prisma.category.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      parent: {
        select: { id: true, name: true, slug: true },
      },
    },
  });
};

const createCategory = async (categoryBody) => {
  const { name, parentId } = categoryBody;
  const cleanName = String(name).trim();
  const slug = slugify(cleanName, { lower: true, strict: true, locale: 'vi' });

  const existingCategoryBySlug = await prisma.category.findUnique({
    where: { slug },
  });

  if (existingCategoryBySlug) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Slug danh mục đã tồn tại');
  }

  if (parentId) {
    const parentCategory = await prisma.category.findUnique({
      where: { id: parentId },
    });
    if (!parentCategory) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Danh mục cha không tồn tại');
    }
  }

  return prisma.category.create({
    data: {
      name: cleanName,
      slug,
      ...(parentId && { parent: { connect: { id: parentId } } }),
    },
  });
};

const getCategoryBySlug = async (slug) => {
  return prisma.category.findUnique({
    where: { slug },
  });
};

/**
 * Verify that assigning `candidateParentId` as parent of `categoryId` will NOT create a cycle
 */
const assertNoCircularParent = async (categoryId, candidateParentId) => {
  if (candidateParentId === categoryId) {
    throw new ApiError(httpStatus.BAD_REQUEST, 'Danh mục không thể là danh mục cha của chính nó');
  }

  const visited = new Set([categoryId]);
  let currentId = candidateParentId;

  while (currentId) {
    if (visited.has(currentId)) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Phát hiện quan hệ vòng lặp giữa các danh mục cha-con');
    }
    visited.add(currentId);

    const node = await prisma.category.findUnique({
      where: { id: currentId },
      select: { id: true, parentId: true },
    });

    if (!node) {
      throw new ApiError(httpStatus.NOT_FOUND, 'Danh mục cha không tồn tại');
    }

    currentId = node.parentId;
  }
};

const updateCategory = async (id, updateBody) => {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy danh mục');
  }

  const updateData = {};

  if (updateBody.name !== undefined) {
    const cleanName = String(updateBody.name).trim();
    const newSlug = slugify(cleanName, { lower: true, strict: true, locale: 'vi' });

    const existingSlug = await prisma.category.findFirst({
      where: {
        slug: newSlug,
        NOT: { id },
      },
    });

    if (existingSlug) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Tên danh mục mới đã bị trùng.');
    }

    updateData.name = cleanName;
    updateData.slug = newSlug;
  }

  if (updateBody.parentId !== undefined) {
    if (updateBody.parentId === null || updateBody.parentId === '') {
      updateData.parent = { disconnect: true };
    } else {
      await assertNoCircularParent(id, updateBody.parentId);
      updateData.parent = { connect: { id: updateBody.parentId } };
    }
  }

  return prisma.category.update({
    where: { id },
    data: updateData,
    include: {
      parent: {
        select: { id: true, name: true, slug: true },
      },
    },
  });
};

const deleteCategory = async (id) => {
  const existing = await prisma.category.findUnique({ where: { id } });
  if (!existing) {
    throw new ApiError(httpStatus.NOT_FOUND, 'Không tìm thấy danh mục');
  }

  return prisma.category.delete({
    where: { id },
  });
};

export const categoryService = {
  createCategory,
  getAllCategories,
  getCategoryBySlug,
  updateCategory,
  deleteCategory,
};
