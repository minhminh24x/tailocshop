// server/index.js
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import slowDown from 'express-slow-down';
import dotenv from 'dotenv';
import cookieParser from 'cookie-parser';
import httpStatus from 'http-status';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';

import prisma from './lib/prisma.js';
import { initSocket, closeSocket } from './lib/socket.js';
import { isOriginAllowed } from './lib/corsConfig.js';
import { csrfOriginProtection } from './middleware/csrf.middleware.js';

import authRoutes from './routes/auth.route.js';
import userRoutes from './routes/user.route.js';
import categoryRoutes from './routes/category.route.js';
import itemRoutes from './routes/item.route.js';
import deliveryTimeSlotRoutes from './routes/deliveryTimeSlot.route.js';
import orderRoutes from './routes/order.route.js';
import vipLevelRoutes from './routes/vipLevel.route.js';
import currencyRoutes from './routes/currency.route.js';
import supplierSubmissionRoutes from './routes/supplierSubmission.route.js';
import statsRoutes from './routes/stats.route.js';
import inventoryRoutes from './routes/inventory.route.js';
import wishlistRoutes from './routes/wishlist.route.js';
import reviewRoutes from './routes/review.route.js';
import voucherRoutes from './routes/voucher.route.js';
import exportRoutes from './routes/export.route.js';
import applicationRoutes from './routes/application.route.js';
import orderReviewRoutes from './routes/orderReview.route.js';

dotenv.config();

const SENSITIVE_BODY_KEYS = new Set([
  'password',
  'oldPassword',
  'newPassword',
  'confirmNewPassword',
  'currentPassword',
  'otp',
  'token',
  'refreshToken',
  'accessToken',
]);

// Scanner/exploit probe prefixes (matched strictly from start of path, never matching valid slugs)
const BLOCKED_PATH_PREFIXES = [
  '/.env',
  '/.git',
  '/wp-admin',
  '/wp-login',
  '/phpmyadmin',
  '/_ignition',
  '/actuator',
  '/solr',
  '/admin.php',
  '/xmlrpc.php',
  '/eval-stdin.php',
];

export const createApp = () => {
  const app = express();

  // Trust first reverse proxy (Nginx / Render / Cloudflare) so req.ip & secure cookies work accurately
  app.set('trust proxy', 1);

  // Correlation Request ID for structured traceability
  app.use((req, res, next) => {
    const requestId = req.headers['x-request-id'] || crypto.randomUUID();
    req.requestId = String(requestId);
    res.setHeader('X-Request-Id', req.requestId);
    next();
  });

  // Strict CORS allowlist (no wildcard Vercel preview regex)
  const corsOptions = {
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      console.warn(`[CORS] Blocked origin: ${origin}`);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    optionsSuccessStatus: 200,
  };

  app.use(cors(corsOptions));

  // Security headers
  app.use(
    helmet({
      contentSecurityPolicy: false, // API-only server returning JSON/CSV
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(compression());

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
  }

  // Rate limiting backed strictly by Express trust-proxy req.ip (not spoofable raw headers)
  const isRateLimitSkipped = (req) => {
    if (process.env.NODE_ENV === 'test') return true;
    const adminIp = process.env.ADMIN_IP?.trim();
    return Boolean(adminIp && req.ip === adminIp);
  };

  const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    message: {
      status: 'error',
      message: 'Quá nhiều yêu cầu từ IP này, vui lòng thử lại sau 15 phút.',
    },
    standardHeaders: true,
    legacyHeaders: false,
    skip: isRateLimitSkipped,
  });

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    message: {
      status: 'error',
      message: 'Quá nhiều lần thử xác thực. Vui lòng thử lại sau 15 phút.',
    },
    standardHeaders: true,
    legacyHeaders: false,
    skip: isRateLimitSkipped,
  });

  const authSlowDown = slowDown({
    windowMs: 15 * 60 * 1000,
    delayAfter: 8,
    delayMs: () => 500,
    maxDelayMs: 3000,
    skip: isRateLimitSkipped,
    validate: { delayMs: false },
  });

  // Block automated vulnerability scanners at path root (without breaking /api/items/* slugs)
  app.use((req, res, next) => {
    const lowerPath = req.path.toLowerCase();
    if (BLOCKED_PATH_PREFIXES.some((prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`))) {
      return res.status(httpStatus.FORBIDDEN).json({
        status: 'error',
        message: 'Forbidden',
      });
    }
    return next();
  });

  // Tightened body parsers (1MB prevents large-payload DoS)
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // Defense-in-depth CSRF Origin/Referer verification for cookie-authenticated mutations
  app.use('/api', csrfOriginProtection);
  app.use('/api', generalLimiter);

  // Safe development request logger (masks all sensitive auth fields)
  if (process.env.NODE_ENV === 'development') {
    app.use((req, res, next) => {
      if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
        const safeBody = {};
        for (const [k, v] of Object.entries(req.body)) {
          safeBody[k] = SENSITIVE_BODY_KEYS.has(k) ? '***REDACTED***' : v;
        }
        console.log(`[REQ ${req.requestId.slice(0, 8)}] ${req.method} ${req.url}`, safeBody);
      }
      next();
    });
  }

  // Health check endpoint (includes DB connectivity check)
  app.get('/api/health', async (req, res) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return res.status(httpStatus.OK).json({
        status: 'ok',
        uptime: Math.floor(process.uptime()),
        database: 'connected',
        timestamp: new Date().toISOString(),
      });
    } catch {
      return res.status(httpStatus.SERVICE_UNAVAILABLE).json({
        status: 'degraded',
        uptime: Math.floor(process.uptime()),
        database: 'disconnected',
        timestamp: new Date().toISOString(),
      });
    }
  });

  // API Routes
  app.use('/api/auth', authLimiter, authSlowDown, authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/categories', categoryRoutes);
  app.use('/api/items', itemRoutes);
  app.use('/api/delivery-time-slots', deliveryTimeSlotRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/vip-levels', vipLevelRoutes);
  app.use('/api/rates', currencyRoutes);
  app.use('/api/supplier-submissions', supplierSubmissionRoutes);
  app.use('/api/stats', statsRoutes);
  app.use('/api/inventory', inventoryRoutes);
  app.use('/api/wishlist', wishlistRoutes);
  app.use('/api/reviews', reviewRoutes);
  app.use('/api/vouchers', voucherRoutes);
  app.use('/api/order-reviews', orderReviewRoutes);
  app.use('/api/export', exportRoutes);
  app.use('/api/applications', applicationRoutes);

  app.get('/api', (req, res) => {
    res.status(httpStatus.OK).json({
      message: 'Chào mừng đến với Tài Lộc Shop API (Secured & Optimized)!',
    });
  });

  // 404 Handler (Express 5 compatible)
  app.use((req, res) => {
    res.status(httpStatus.NOT_FOUND).json({
      status: 'error',
      message: `Route ${req.originalUrl} không tồn tại`,
      requestId: req.requestId,
    });
  });

  // Centralized Error Handler
  app.use((err, req, res, next) => {
    if (res.headersSent) {
      return next(err);
    }

    let statusCode = err.statusCode || httpStatus.INTERNAL_SERVER_ERROR;
    let message = err.message || 'Lỗi máy chủ nội bộ';

    if (err.message === 'Not allowed by CORS') {
      statusCode = httpStatus.FORBIDDEN;
    } else if (err.code === 'P2025') {
      statusCode = httpStatus.NOT_FOUND;
      message = 'Không tìm thấy tài nguyên được yêu cầu';
    } else if (err.code === 'P2003') {
      statusCode = httpStatus.BAD_REQUEST;
      message = 'Không thể thực hiện: Tài nguyên này đang được sử dụng hoặc tham chiếu không hợp lệ';
    } else if (err.code === 'P2002') {
      statusCode = httpStatus.CONFLICT;
      message = 'Dữ liệu đã tồn tại (Trùng lặp)';
    } else if (err.type === 'entity.too.large') {
      statusCode = httpStatus.REQUEST_ENTITY_TOO_LARGE;
      message = 'Dữ liệu gửi lên vượt quá giới hạn cho phép (1MB)';
    }

    if (statusCode >= 500 && process.env.NODE_ENV !== 'test') {
      console.error(`[ERROR ${req.requestId}]`, err);
    }

    const payload = {
      status: statusCode >= 500 ? 'error' : 'fail',
      message,
      requestId: req.requestId,
    };

    if (err.code && typeof err.code === 'string' && !err.code.startsWith('P')) {
      payload.code = err.code;
    }
    if (err.details) {
      payload.details = err.details;
    }
    if (process.env.NODE_ENV === 'development') {
      payload.stack = err.stack;
    }

    return res.status(statusCode).json(payload);
  });

  return app;
};

const app = createApp();

const startServer = () => {
  if (!process.env.JWT_SECRET_KEY) {
    console.error('[FATAL] JWT_SECRET_KEY is not set in environment variables.');
    if (process.env.NODE_ENV === 'production') {
      process.exit(1);
    }
  } else if (process.env.JWT_SECRET_KEY.length < 32) {
    console.warn('[SECURITY] JWT_SECRET_KEY should be at least 32 characters long.');
  }

  const PORT = process.env.PORT || 8080;
  const server = http.createServer(app);

  try {
    initSocket(server);
  } catch (e) {
    console.error('[Socket.io] Failed to initialize:', e.message);
  }

  server.listen(PORT, (err) => {
    if (err) {
      console.error('[FATAL] Failed to start server:', err);
      process.exit(1);
    }
    console.log(`✅ Backend server đang chạy tại http://localhost:${PORT}`);
  });

  // Graceful shutdown for PM2 / Docker / systemd
  const shutdown = async (signal) => {
    console.log(`[Server] Received ${signal}. Shutting down gracefully...`);
    server.close(async () => {
      try {
        await closeSocket();
        await prisma.$disconnect();
      } catch (e) {
        console.error('[Server] Cleanup error:', e.message);
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));

  return server;
};

// Only bind network port when executed directly (allows Supertest to import `app` cleanly)
const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution && process.env.NODE_ENV !== 'test') {
  startServer();
}

export { app, startServer };
export default app;
