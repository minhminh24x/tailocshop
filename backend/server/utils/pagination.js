// File: backend/server/utils/pagination.js

/**
 * Safely parse and clamp pagination parameters to prevent DoS / negative skip / NaN.
 * @param {object} query
 * @param {{ defaultLimit?: number, maxLimit?: number }} options
 * @returns {{ page: number, limit: number, skip: number, take: number }}
 */
export const parsePagination = (query = {}, { defaultLimit = 20, maxLimit = 100 } = {}) => {
  const rawPage = Number.parseInt(query.page, 10);
  const rawLimit = Number.parseInt(query.limit, 10);

  const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isFinite(rawLimit) && rawLimit > 0
    ? Math.min(rawLimit, maxLimit)
    : defaultLimit;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    take: limit,
  };
};

/**
 * Clamp a positive integer parameter (e.g. dashboard recent-orders limit).
 */
export const clampInt = (value, { defaultValue = 10, min = 1, max = 100 } = {}) => {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return defaultValue;
  return Math.min(Math.max(parsed, min), max);
};

export default { parsePagination, clampInt };
