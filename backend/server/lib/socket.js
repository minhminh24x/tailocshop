// File: backend/server/lib/socket.js
// Authenticated WebSocket server for real-time notifications
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import prisma from './prisma.js';
import { isOriginAllowed } from './corsConfig.js';
import { isTokenJtiRevoked, isUserSessionRevoked } from './cache.js';

let io = null;

/**
 * Parse raw Cookie header string into a key-value map.
 * @param {string} cookieHeader
 * @returns {Record<string, string>}
 */
export const parseCookieHeader = (cookieHeader = '') => {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;

  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
};

/**
 * Initialize Socket.io server with JWT cookie handshake authentication & server-enforced rooms.
 * @param {object} httpServer
 */
export const initSocket = (httpServer) => {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (isOriginAllowed(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
      },
      methods: ['GET', 'POST'],
      credentials: true,
    },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  // Authenticate every socket connection during handshake using HttpOnly access_token cookie
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers?.cookie);
      const token = cookies.access_token || socket.handshake.auth?.token;

      if (!token) {
        return next(new Error('Authentication required'));
      }

      const secret = process.env.JWT_SECRET_KEY;
      if (!secret) {
        return next(new Error('Server authentication misconfigured'));
      }

      const payload = jwt.verify(token, secret, { algorithms: ['HS256'] });

      if (payload.type && payload.type !== 'access') {
        return next(new Error('Invalid token type'));
      }

      if (isTokenJtiRevoked(payload.jti) || isUserSessionRevoked(payload.id, payload.iat)) {
        return next(new Error('Session revoked'));
      }

      const user = await prisma.user.findUnique({
        where: { id: payload.id },
        select: {
          id: true,
          role: true,
          inGameName: true,
          isBanned: true,
          banUntil: true,
        },
      });

      if (!user) {
        return next(new Error('User not found'));
      }

      const isActivelyBanned = user.isBanned && (!user.banUntil || new Date(user.banUntil) > new Date());
      if (isActivelyBanned) {
        return next(new Error('Account banned'));
      }

      socket.user = {
        id: user.id,
        role: user.role,
        inGameName: user.inGameName,
      };

      return next();
    } catch {
      return next(new Error('Invalid or expired token'));
    }
  });

  io.on('connection', (socket) => {
    const { id: userId, role } = socket.user;

    // Server-enforced room assignment (never trust client-supplied userId/role)
    socket.join(`user:${userId}`);
    if (['ADMIN', 'MANAGER', 'STAFF'].includes(role)) {
      socket.join('admin-staff');
    }
    if (role === 'SUPPLIER') {
      socket.join(`supplier:${userId}`);
    }

    if (process.env.NODE_ENV !== 'production') {
      console.log(`[Socket.io] Authenticated client connected: ${socket.id} (${role})`);
    }

    // Legacy 'join' handler kept as no-op acknowledging server-assigned rooms (prevents null crash & room hijacking)
    socket.on('join', () => {
      socket.emit('joined', {
        rooms: [`user:${userId}`, ...(['ADMIN', 'MANAGER', 'STAFF'].includes(role) ? ['admin-staff'] : [])],
      });
    });

    socket.on('leave', () => {
      socket.leave(`user:${userId}`);
      socket.leave('admin-staff');
      socket.leave(`supplier:${userId}`);
    });

    socket.on('disconnect', () => {
      if (process.env.NODE_ENV !== 'production') {
        console.log(`[Socket.io] Client disconnected: ${socket.id}`);
      }
    });
  });

  return io;
};

export const getIO = () => io;

export const closeSocket = async () => {
  if (io) {
    await new Promise((resolve) => io.close(() => resolve()));
    io = null;
  }
};

// ============ Event Emitters ============

export const notifyUser = (userId, event, data) => {
  const socket = getIO();
  if (socket && userId) {
    socket.to(`user:${userId}`).emit(event, data);
  }
};

export const notifyAdminStaff = (event, data) => {
  const socket = getIO();
  if (socket) {
    socket.to('admin-staff').emit(event, data);
  }
};

export const broadcast = (event, data) => {
  const socket = getIO();
  if (socket) {
    socket.emit(event, data);
  }
};

// ============ Pre-defined Events ============

export const emitNewOrder = (order) => {
  notifyAdminStaff('new-order', {
    type: 'NEW_ORDER',
    message: `Đơn hàng mới #${order.orderNumber}`,
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.inGameName,
      status: order.status,
      createdAt: order.createdAt,
    },
    timestamp: new Date(),
  });
};

export const emitOrderStatusChange = (order) => {
  if (order.customerUserId) {
    notifyUser(order.customerUserId, 'order-status', {
      type: 'ORDER_STATUS_UPDATE',
      message: `Đơn hàng #${order.orderNumber} đã được cập nhật`,
      order: {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
      },
      timestamp: new Date(),
    });
  }
};

export const emitLowStockAlert = (item) => {
  notifyAdminStaff('low-stock', {
    type: 'LOW_STOCK_ALERT',
    message: `Sản phẩm "${item.name}" sắp hết hàng (còn ${item.stockQuantity})`,
    item: {
      id: item.id,
      name: item.name,
      stockQuantity: item.stockQuantity,
    },
    timestamp: new Date(),
  });
};

export default {
  initSocket,
  getIO,
  closeSocket,
  notifyUser,
  notifyAdminStaff,
  broadcast,
  emitNewOrder,
  emitOrderStatusChange,
  emitLowStockAlert,
  parseCookieHeader,
};
