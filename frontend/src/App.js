import React, { useEffect } from 'react';
import { Routes, Route, useLocation } from 'react-router-dom';
import { Toaster, toast } from 'react-hot-toast';
import { useAuthStore } from './store/authStore';
import { useCurrencyStore } from './store/currencyStore';
import { getSocket, subscribeToEvent, unsubscribeFromEvent } from './lib/socket';

// Layout & Shared Components
import Header from './components/layout/Header';
import Footer from './components/layout/Footer';
import WarningModal from './components/WarningModal';
import ErrorBoundary from './components/common/ErrorBoundary';

// Pages - Public
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ItemsPage from './pages/ItemsPage';
import ItemDetailPage from './pages/ItemDetailPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import AboutPage from './pages/AboutPage';
import RegisterStaffPage from './pages/RegisterStaffPage';
import RegisterSupplierPage from './pages/RegisterSupplierPage';
import ContactPage from './pages/ContactPage';
import PolicyPage from './pages/PolicyPage';
import RegisterPartnerPage from './pages/RegisterPartnerPage';
import ChangePasswordPage from './pages/ChangePasswordPage';
import NotFoundPage from './pages/NotFoundPage';

// Pages - Customer
import CartPage from './pages/CartPage';
import CheckoutPage from './pages/CheckoutPage';
import UserProfilePage from './pages/UserProfilePage';
import MyOrdersPage from './pages/MyOrdersPage';
import MyOrderDetailPage from './pages/MyOrderDetailPage';
import WishlistPage from './pages/WishlistPage';

// Pages - Admin
import AdminLayout from './pages/admin/AdminLayout';
import AdminLoginPage from './pages/admin/AdminLoginPage';
import AdminDashboard from './pages/admin/AdminDashboard';
import AdminManageUsers from './pages/admin/manager/AdminManageUsers';
import AdminManageCategories from './pages/admin/manager/AdminManageCategories';
import AdminManageItems from './pages/admin/manager/AdminManageItems';
import AdminManageOrders from './pages/admin/manager/AdminManageOrders';
import AdminOrderDetailPage from './pages/admin/manager/AdminOrderDetailPage';
import AdminCustomerDetailPage from './pages/admin/manager/AdminCustomerDetailPage';
import AdminManageInventory from './pages/admin/manager/AdminManageInventory';
import AdminManageTimeSlots from './pages/admin/manager/AdminManageTimeSlots';
import AdminManageRates from './pages/admin/manager/AdminManageRates';
import AdminManageVipLevels from './pages/admin/manager/AdminManageVipLevels';
import AdminManageSubmissions from './pages/admin/manager/AdminManageSubmissions';
import AdminSubmissionDetailPage from './pages/admin/manager/AdminSubmissionDetailPage';
import AdminManageVouchers from './pages/admin/manager/AdminManageVouchers';
import AdminExportData from './pages/admin/manager/AdminExportData';
import AdminManageApplications from './pages/admin/manager/AdminManageApplications';

// Pages - Staff & Supplier
import StaffLayout from './pages/staff/StaffLayout';
import StaffDashboard from './pages/staff/StaffDashboard';
import StaffOrderManagement from './pages/staff/StaffOrderManagement';
import StaffOrderDetailPage from './pages/staff/StaffOrderDetailPage';
import StaffLoginPage from './pages/staff/StaffLoginPage';
import SupplierLayout from './pages/supplier/SupplierLayout';
import SupplierDashboard from './pages/supplier/SupplierDashboard';
import SupplierCreateSubmission from './pages/supplier/SupplierCreateSubmission';
import SupplierMySubmissions from './pages/supplier/SupplierMySubmissions';

// Auth Guards
import UserProtectedRoute from './components/auth/UserProtectedRoute';
import StaffProtectedRoute from './components/auth/StaffProtectedRoute';
import AdminProtectedRoute from './components/auth/AdminProtectedRoute';
import SupplierProtectedRoute from './components/auth/SupplierProtectedRoute';

function App() {
  const { user, checkAuthStatus } = useAuthStore();
  const { fetchRate } = useCurrencyStore();
  const location = useLocation();

  useEffect(() => {
    checkAuthStatus();
    fetchRate();
  }, [checkAuthStatus, fetchRate]);

  // Wire real-time Socket.io notifications for authenticated sessions
  useEffect(() => {
    if (!user || !getSocket()) return;

    const handleNewOrder = (payload) => {
      toast.success(payload?.message || 'Có đơn hàng mới!');
    };

    const handleOrderStatus = (payload) => {
      toast.success(payload?.message || 'Trạng thái đơn hàng của bạn vừa được cập nhật!');
    };

    const handleLowStock = (payload) => {
      toast(payload?.message || 'Cảnh báo sản phẩm sắp hết hàng!', { icon: '⚠️' });
    };

    subscribeToEvent('new-order', handleNewOrder);
    subscribeToEvent('order-status', handleOrderStatus);
    subscribeToEvent('low-stock', handleLowStock);

    return () => {
      unsubscribeFromEvent('new-order', handleNewOrder);
      unsubscribeFromEvent('order-status', handleOrderStatus);
      unsubscribeFromEvent('low-stock', handleLowStock);
    };
  }, [user]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [location.pathname]);

  const isAdminRoute = location.pathname.startsWith('/admin');
  const isStaffRoute = location.pathname.startsWith('/staff');
  const isSupplierRoute = location.pathname.startsWith('/supplier');
  const isDashboard = isAdminRoute || isStaffRoute || isSupplierRoute;

  return (
    <ErrorBoundary>
      <div className="App min-h-screen text-gray-100 flex flex-col relative z-0">
        <Toaster position="top-center" reverseOrder={false} />
        <WarningModal />
        {!isDashboard && <Header />}

        <main className={`flex-grow ${!isDashboard ? 'pt-24 pb-10 px-4 md:px-8 max-w-7xl mx-auto w-full' : ''}`}>
          <Routes>
            {/* --- PUBLIC ROUTES --- */}
            <Route path="/" element={<HomePage />} />
            <Route path="/items" element={<ItemsPage />} />
            <Route path="/items/:slug/:unit" element={<ItemDetailPage />} />
            <Route path="/items/:slug" element={<ItemDetailPage />} />

            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/register/staff" element={<RegisterStaffPage />} />
            <Route path="/register/supplier" element={<RegisterSupplierPage />} />
            <Route path="/register/partner" element={<RegisterPartnerPage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/support" element={<ContactPage />} />
            <Route path="/privacy" element={<PolicyPage />} />
            <Route path="/policy" element={<PolicyPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* --- CUSTOMER ROUTES --- */}
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<UserProtectedRoute><CheckoutPage /></UserProtectedRoute>} />
            <Route path="/profile" element={<UserProtectedRoute><UserProfilePage /></UserProtectedRoute>} />
            <Route path="/my-orders" element={<UserProtectedRoute><MyOrdersPage /></UserProtectedRoute>} />
            <Route path="/my-orders/:id" element={<UserProtectedRoute><MyOrderDetailPage /></UserProtectedRoute>} />
            <Route path="/wishlist" element={<UserProtectedRoute><WishlistPage /></UserProtectedRoute>} />
            <Route path="/change-password" element={<UserProtectedRoute><ChangePasswordPage /></UserProtectedRoute>} />

            {/* --- ADMIN ROUTES --- */}
            <Route path="/admin/login" element={<AdminLoginPage />} />
            <Route path="/admin" element={<AdminProtectedRoute><AdminLayout /></AdminProtectedRoute>}>
              <Route index element={<AdminDashboard />} />
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="users" element={<AdminManageUsers />} />
              <Route path="users/:userId" element={<AdminCustomerDetailPage />} />
              <Route path="categories" element={<AdminManageCategories />} />
              <Route path="items" element={<AdminManageItems />} />
              <Route path="orders" element={<AdminManageOrders />} />
              <Route path="orders/:orderId" element={<AdminOrderDetailPage />} />
              <Route path="inventory" element={<AdminManageInventory />} />
              <Route path="time-slots" element={<AdminManageTimeSlots />} />
              <Route path="rates" element={<AdminManageRates />} />
              <Route path="vip-levels" element={<AdminManageVipLevels />} />
              <Route path="submissions" element={<AdminManageSubmissions />} />
              <Route path="submissions/:id" element={<AdminSubmissionDetailPage />} />
              <Route path="manage-customers" element={<AdminManageUsers type="CUSTOMER" />} />
              <Route path="manage-users" element={<AdminManageUsers type="STAFF" />} />
              <Route path="manage-submissions" element={<AdminManageSubmissions />} />
              <Route path="vouchers" element={<AdminManageVouchers />} />
              <Route path="export" element={<AdminExportData />} />
              <Route path="applications" element={<AdminManageApplications />} />
            </Route>

            {/* --- STAFF LOGIN & ROUTES --- */}
            <Route path="/staff/login" element={<StaffLoginPage />} />
            <Route path="/staff" element={<StaffProtectedRoute><StaffLayout /></StaffProtectedRoute>}>
              <Route index element={<StaffDashboard />} />
              <Route path="dashboard" element={<StaffDashboard />} />
              <Route path="orders" element={<StaffOrderManagement />} />
              <Route path="orders/:orderId" element={<StaffOrderDetailPage />} />
            </Route>

            {/* --- SUPPLIER ROUTES --- */}
            <Route path="/supplier" element={<SupplierProtectedRoute><SupplierLayout /></SupplierProtectedRoute>}>
              <Route index element={<SupplierDashboard />} />
              <Route path="dashboard" element={<SupplierDashboard />} />
              <Route path="create-submission" element={<SupplierCreateSubmission />} />
              <Route path="my-submissions" element={<SupplierMySubmissions />} />
            </Route>

            {/* --- 404 FALLBACK --- */}
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>

        {!isDashboard && <Footer />}
      </div>
    </ErrorBoundary>
  );
}

export default App;
