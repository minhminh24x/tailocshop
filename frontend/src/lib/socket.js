// File: frontend/src/lib/socket.js
// Authenticated Socket.io client for real-time notifications
import { io } from 'socket.io-client';

let socket = null;

/**
 * Safely derive WebSocket origin from REACT_APP_API_URL
 * (handles hostnames containing "api." such as https://api.minhminh24x.me/api)
 */
const resolveSocketUrl = () => {
  const apiUrl = process.env.REACT_APP_API_URL || 'http://localhost:8080/api';
  try {
    return new URL(apiUrl).origin;
  } catch {
    return apiUrl.replace(/\/api\/?$/, '');
  }
};

/**
 * Initialize authenticated socket connection (uses HttpOnly access_token cookie; server assigns rooms)
 */
export const initSocket = () => {
  if (socket) {
    if (!socket.connected) {
      socket.connect();
    }
    return socket;
  }

  const socketUrl = resolveSocketUrl();

  socket = io(socketUrl, {
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1500,
    transports: ['websocket', 'polling'],
  });

  socket.on('connect_error', (error) => {
    if (process.env.NODE_ENV === 'development') {
      console.warn('[Socket.io] Connection error:', error.message);
    }
  });

  return socket;
};

export const getSocket = () => socket;

export const disconnectSocket = () => {
  if (socket) {
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
};

export const subscribeToEvent = (event, callback) => {
  if (!socket) return;
  socket.off(event, callback);
  socket.on(event, callback);
};

export const unsubscribeFromEvent = (event, callback) => {
  if (!socket) return;
  if (callback) {
    socket.off(event, callback);
  } else {
    socket.off(event);
  }
};

const socketClient = {
  initSocket,
  getSocket,
  disconnectSocket,
  subscribeToEvent,
  unsubscribeFromEvent,
};

export default socketClient;
