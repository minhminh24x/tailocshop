// server/middleware/validate.js
import httpStatus from 'http-status';
import { ZodError } from 'zod';

/**
 * Express 5-safe Zod validation middleware.
 * Parses req.body, req.query, req.params and writes stripped/coerced body back to req.body
 * (preventing mass assignment) while leaving Express 5's read-only req.query intact
 * and exposing parsed query on req.validatedQuery.
 */
const validate = (schema) => (req, res, next) => {
  if (!schema || typeof schema.parse !== 'function') {
    return next(new Error('Validation schema is misconfigured'));
  }

  try {
    const parsed = schema.parse({
      body: req.body,
      query: req.query,
      params: req.params,
    });

    if (parsed && typeof parsed === 'object') {
      if (Object.prototype.hasOwnProperty.call(parsed, 'body') && parsed.body !== undefined) {
        req.body = parsed.body;
      }
      if (Object.prototype.hasOwnProperty.call(parsed, 'query') && parsed.query !== undefined) {
        req.validatedQuery = parsed.query;
      }
      if (Object.prototype.hasOwnProperty.call(parsed, 'params') && parsed.params !== undefined) {
        req.validatedParams = parsed.params;
      }
    }

    return next();
  } catch (error) {
    if (error instanceof ZodError) {
      const errorMessages = error.issues.map((issue) => {
        const field = issue.path.at(-1);
        return field ? `${field}: ${issue.message}` : issue.message;
      });

      return res.status(httpStatus.BAD_REQUEST).json({
        status: 'fail',
        message: errorMessages[0] || 'Dữ liệu đầu vào không hợp lệ',
        errors: errorMessages,
      });
    }

    return next(error);
  }
};

export default validate;
