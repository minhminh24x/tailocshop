// File: frontend/src/services/apiClient.js
import axios from 'axios';
import toast from 'react-hot-toast';

const BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:8080/api';

const axiosClient = axios.create({
  baseURL: BASE_URL,
  withCredentials: true,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'XMLHttpRequest',
  },
});

// Single-flight refresh token queue to seamlessly renew expired 30m access tokens
let isRefreshing = false;
let failedQueue = [];

const processQueue = (error) => {
  failedQueue.forEach(({ resolve, reject }) => {
    if (error) reject(error);
    else resolve();
  });
  failedQueue = [];
};

// Optional callback registered by authStore to avoid circular imports
let onSessionInvalidated = null;
export const registerSessionInvalidatedHandler = (handler) => {
  onSessionInvalidated = handler;
};

const SKIP_REFRESH_URLS = [
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/logout',
  '/auth/send-otp',
  '/auth/verify-otp',
  '/auth/forgot-password',
  '/auth/reset-password',
];

axiosClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const code = error.response?.data?.code;

    // Handle active account ban immediately
    if (status === 403 && code === 'ACCOUNT_BANNED') {
      if (typeof onSessionInvalidated === 'function') {
        onSessionInvalidated();
      }
      toast.error(error.response?.data?.message || 'Tài khoản của bạn đã bị khóa');
      return Promise.reject(error);
    }

    // Handle forced password change
    if (status === 403 && code === 'MUST_CHANGE_PASSWORD') {
      if (typeof window !== 'undefined' && window.location.pathname !== '/change-password') {
        window.location.assign('/change-password');
      }
      return Promise.reject(error);
    }

    // Automatic refresh-token retry on 401 for non-auth endpoints
    const reqUrl = originalRequest?.url || '';
    const shouldSkipRefresh = SKIP_REFRESH_URLS.some((u) => reqUrl.includes(u));

    if (status === 401 && originalRequest && !originalRequest._retry && !shouldSkipRefresh) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then(() => axiosClient(originalRequest));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        await axios.post(`${BASE_URL}/auth/refresh`, {}, {
          withCredentials: true,
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
        processQueue(null);
        return axiosClient(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError);
        if (typeof onSessionInvalidated === 'function') {
          onSessionInvalidated();
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default axiosClient;
