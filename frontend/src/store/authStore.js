// File: src/store/authStore.js
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import toast from 'react-hot-toast';
import { loginUser, registerUser, logoutUser } from '../services/authService.js';
import { getMyProfile } from '../services/userService.js';
import { registerSessionInvalidatedHandler } from '../services/apiClient.js';
import { initSocket, disconnectSocket } from '../lib/socket.js';
import { useCartStore } from './cartStore.js';

export const useAuthStore = create(
  persist(
    (set, get) => ({
      user: null,
      nextVipLevel: null,
      isLoading: false,
      error: null,
      isAuthLoading: true,

      // Refresh authoritative profile, role, VIP, and ban/mustChangePassword status from backend
      checkAuthStatus: async () => {
        try {
          const data = await getMyProfile();

          if (data && data.user) {
            set({
              user: data.user,
              nextVipLevel: data.nextVipLevel,
              isAuthLoading: false,
            });
            initSocket();
          } else {
            set({ user: null, nextVipLevel: null, isAuthLoading: false });
            disconnectSocket();
          }
        } catch (err) {
          const status = err.response?.status;
          // Clear stale persisted user whenever server rejects session (401/403)
          if (status === 401 || status === 403 || !get().user) {
            set({ user: null, nextVipLevel: null, isAuthLoading: false });
            disconnectSocket();
          } else {
            // Keep existing state only on transient network error
            set({ isAuthLoading: false });
          }
        }
      },

      // Backward-compatible alias used by ChangePasswordPage
      fetchProfile: async () => {
        return get().checkAuthStatus();
      },

      clearSessionState: () => {
        disconnectSocket();
        set({ user: null, nextVipLevel: null, isLoading: false, isAuthLoading: false, error: null });
      },

      login: async (credentials, options = {}) => {
        const { silentToast = false } = options;
        set({ isLoading: true, error: null });
        try {
          const { data } = await loginUser(credentials);
          const loggedInUser = data.user;

          set({
            user: loggedInUser,
            isLoading: false,
            isAuthLoading: false,
          });

          if (loggedInUser.mustChangePassword) {
            if (!silentToast) {
              toast.success('Đăng nhập thành công! Bạn cần đổi mật khẩu lần đầu.');
            }
            return '/change-password';
          }

          // Hydrate complete VIP data & establish authenticated realtime socket
          try {
            await get().checkAuthStatus();
          } catch {
            // Non-blocking
          }

          if (!silentToast) {
            toast.success('Đăng nhập thành công!');
          }

          switch (loggedInUser?.role) {
            case 'ADMIN':
            case 'MANAGER':
              return '/admin';
            case 'STAFF':
              return '/staff';
            case 'SUPPLIER':
              return '/supplier';
            case 'CUSTOMER':
            default:
              return '/';
          }
        } catch (err) {
          const errorMsg = err.response?.data?.message || 'Lỗi khi đăng nhập';
          set({ error: errorMsg, isLoading: false });
          if (!silentToast) {
            toast.error(errorMsg);
          }
          return null;
        }
      },

      register: async (userData) => {
        set({ isLoading: true, error: null });
        try {
          await registerUser(userData);
          set({ isLoading: false });
          return true;
        } catch (err) {
          const errorMsg = err.response?.data?.message || 'Lỗi khi đăng ký';
          set({ error: errorMsg, isLoading: false });
          toast.error(errorMsg);
          return false;
        }
      },

      logout: async (options = {}) => {
        const { silentToast = false } = options;
        set({ isLoading: true, error: null });
        try {
          await logoutUser();
          if (!silentToast) {
            toast.success('Đăng xuất thành công!');
          }
        } catch {
          if (!silentToast) {
            toast.error('Lỗi khi đăng xuất');
          }
        } finally {
          disconnectSocket();
          useCartStore.getState().clearCart();
          set({ user: null, nextVipLevel: null, isLoading: false, isAuthLoading: false, error: null });
        }
      },
    }),
    {
      name: 'auth-storage',
      storage: createJSONStorage(() => sessionStorage),
      // Never persist transient loading or error flags
      partialize: (state) => ({
        user: state.user,
        nextVipLevel: state.nextVipLevel,
      }),
    }
  )
);

// Wire apiClient 401/403 handler cleanly without circular dependency
registerSessionInvalidatedHandler(() => {
  useAuthStore.getState().clearSessionState();
});

export default useAuthStore;
