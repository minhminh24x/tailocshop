// File: backend/server/utils/sanitize.js
// Utility functions for input sanitization, XSS/HTML escaping, CSV formula protection, and safe DTO projection

/**
 * Escape HTML special characters to prevent XSS / HTML injection (including emails)
 * @param {string} input
 * @returns {string}
 */
export const escapeHtml = (input) => {
  if (typeof input !== 'string') return input;

  const htmlEscapes = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#x27;',
    '/': '&#x2F;',
  };

  return input.replace(/[&<>"'/]/g, (char) => htmlEscapes[char]);
};

/**
 * Trim and escape HTML characters
 * @param {string} input
 * @returns {string}
 */
export const sanitizeString = (input) => {
  if (typeof input !== 'string') return input;
  return escapeHtml(input.trim());
};

/**
 * Sanitize specified string fields of an object
 * @param {object} obj
 * @param {string[]} fields
 * @returns {object}
 */
export const sanitizeObject = (obj, fields) => {
  if (!obj || typeof obj !== 'object') return obj;

  const sanitized = { ...obj };

  for (const field of fields) {
    if (sanitized[field] && typeof sanitized[field] === 'string') {
      sanitized[field] = sanitizeString(sanitized[field]);
    }
  }

  return sanitized;
};

/**
 * Validate and normalize email address
 * @param {string} email
 * @returns {string|null}
 */
export const sanitizeEmail = (email) => {
  if (typeof email !== 'string') return null;

  const trimmed = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!emailRegex.test(trimmed) || trimmed.length > 255) return null;

  return trimmed;
};

/**
 * Sanitize Minecraft / in-game display name
 * @param {string} name
 * @returns {string}
 */
export const sanitizeInGameName = (name) => {
  if (typeof name !== 'string') return '';

  return name.trim().replace(/[<>"'&]/g, '').slice(0, 100);
};

/**
 * Neutralize spreadsheet formula injection (CWE-1236) and format as a quoted CSV cell.
 * Any value starting with =, +, -, @, tab, or CR is prefixed with a single quote.
 * @param {any} value
 * @returns {string}
 */
export const escapeCsvCell = (value) => {
  if (value === null || value === undefined) {
    return '""';
  }
  if (value instanceof Date) {
    return `"${value.toISOString()}"`;
  }

  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
};

/**
 * Validate that an optional URL uses http(s) or a safe relative path (blocks javascript:/data:).
 * @param {string|null|undefined} url
 * @returns {boolean}
 */
export const isSafeUrl = (url) => {
  if (url === null || url === undefined || url === '') return true;
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

/**
 * Strip sensitive credential/token fields before returning a User object to clients.
 * @param {object} user
 * @returns {object|null}
 */
export const sanitizeUserResponse = (user) => {
  if (!user || typeof user !== 'object') return user;
  const {
    passwordHash,
    passwordResetToken,
    passwordResetExpiry,
    ...safeUser
  } = user;
  return safeUser;
};

export default {
  escapeHtml,
  sanitizeString,
  sanitizeObject,
  sanitizeEmail,
  sanitizeInGameName,
  escapeCsvCell,
  isSafeUrl,
  sanitizeUserResponse,
};
