// File: frontend/src/utils/formatNumber.js

/**
 * Format numbers consistently in Vietnamese convention:
 * - '.' for thousands separator (e.g., 6.000)
 * - ',' for decimal separator (e.g., 1.234,5)
 * - Strips trailing decimal zeros (e.g., 6000.00 -> "6.000")
 * @param {number | string} value
 * @returns {string}
 */
export const formatNumber = (value) => {
  const num = parseFloat(value);
  if (!Number.isFinite(num)) {
    return '0';
  }

  const isNegative = num < 0;
  const absNum = Math.abs(num);
  // Normalize floating noise (e.g. 1.5000000000002)
  const normalized = Math.round((absNum + Number.EPSILON) * 100) / 100;
  const parts = normalized.toString().split('.');

  parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const formatted = parts.length > 1 ? `${parts[0]},${parts[1]}` : parts[0];

  return isNegative ? `-${formatted}` : formatted;
};
