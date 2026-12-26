// File: frontend/src/components/auth/StaffProtectedRoute.js
import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

const StaffProtectedRoute = ({ children }) => {
  const { user, isAuthLoading } = useAuthStore();
  const location = useLocation();
  const isStaffOrAbove = ['STAFF', 'MANAGER', 'ADMIN'].includes(user?.role);

  if (isAuthLoading) {
    return <div className="flex justify-center items-center h-screen text-gray-300">Đang kiểm tra phiên đăng nhập...</div>;
  }

  if (!user) {
    return <Navigate to="/staff/login" state={{ from: location }} replace />;
  }

  if (!isStaffOrAbove) {
    return <Navigate to="/" replace />;
  }

  if (user.mustChangePassword && location.pathname !== '/change-password') {
    return <Navigate to="/change-password" replace />;
  }

  return children ? children : <Outlet />;
};

export default StaffProtectedRoute;
