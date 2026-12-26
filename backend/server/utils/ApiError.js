// server/utils/ApiError.js

/**
 * Custom operational API error with optional machine-readable code & details.
 * Backward compatible with (statusCode, message, isOperational, stackOrOptions).
 */
class ApiError extends Error {
  constructor(statusCode, message, isOperational = true, stackOrOptions = '') {
    super(message);

    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = isOperational;
    this.code = undefined;
    this.details = undefined;

    if (stackOrOptions && typeof stackOrOptions === 'object') {
      this.code = stackOrOptions.code;
      this.details = stackOrOptions.details;
      if (stackOrOptions.stack) {
        this.stack = stackOrOptions.stack;
      } else {
        Error.captureStackTrace(this, this.constructor);
      }
    } else if (typeof stackOrOptions === 'string' && stackOrOptions.length > 0) {
      this.stack = stackOrOptions;
    } else {
      Error.captureStackTrace(this, this.constructor);
    }
  }
}

export default ApiError;
