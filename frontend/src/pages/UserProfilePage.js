import React, { useEffect } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { FaGem, FaCoins, FaShieldAlt } from 'react-icons/fa';
import { useAuthStore } from '../store/authStore';

const UserProfilePage = () => {
  const user = useAuthStore((state) => state.user);
  const nextVip = useAuthStore((state) => state.nextVipLevel);
  const checkAuthStatus = useAuthStore((state) => state.checkAuthStatus);

  useEffect(() => {
    checkAuthStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    return new Date(dateString).toLocaleDateString('vi-VN');
  };

  const currentVip = user.vipLevel;
  const totalCoins = parseFloat(user.totalCoinSpent || user.totalSpentCoin) || 0;
  const nextVipThreshold = parseFloat(nextVip?.requiredCoins ?? nextVip?.coinThreshold) || 0;
  const currentVipThreshold = parseFloat(currentVip?.coinThreshold) || 0;

  const isMaxLevel = Boolean(currentVip && !nextVip);
  const denominator = nextVipThreshold - currentVipThreshold;
  const rawProgress = isMaxLevel
    ? 100
    : denominator > 0
      ? ((totalCoins - currentVipThreshold) / denominator) * 100
      : 0;
  const progressPercent = Math.max(0, Math.min(100, rawProgress));
  const remainingCoins = Math.max(0, nextVipThreshold - totalCoins);

  const getRoleName = (role) => {
    switch (role) {
      case 'ADMIN': return 'Quản trị viên';
      case 'MANAGER': return 'Quản lý';
      case 'STAFF': return 'Nhân viên';
      case 'SUPPLIER': return 'Nhà cung cấp';
      case 'CUSTOMER': return 'Khách hàng';
      default: return role;
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <h1 className="text-3xl font-bold text-white">Hồ Sơ Của Bạn</h1>

      <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
        <div className="p-6">
          <h2 className="text-xl font-bold text-white mb-4">Thông tin tài khoản</h2>
          <div className="space-y-3 text-gray-300">
            <p>
              <strong className="text-gray-400">Tên trong game:</strong>{' '}
              <span className="text-yellow-400 font-medium">{user.inGameName}</span>
            </p>
            <p><strong className="text-gray-400">Email:</strong> {user.email}</p>
            <p><strong className="text-gray-400">Ngày tham gia:</strong> {formatDate(user.createdAt)}</p>
            <p>
              <strong className="text-gray-400">Vai trò:</strong>
              <span
                className={`ml-2 px-2 py-1 text-xs font-bold rounded ${
                  user.role === 'ADMIN' || user.role === 'MANAGER'
                    ? 'bg-red-600/30 text-red-300'
                    : user.role === 'STAFF'
                      ? 'bg-blue-600/30 text-blue-300'
                      : user.role === 'SUPPLIER'
                        ? 'bg-green-600/30 text-green-300'
                        : 'bg-gray-600/30 text-gray-300'
                }`}
              >
                {getRoleName(user.role)}
              </span>
            </p>
          </div>

          {['ADMIN', 'MANAGER', 'STAFF', 'SUPPLIER'].includes(user.role) && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <Link
                to={
                  user.role === 'ADMIN' || user.role === 'MANAGER'
                    ? '/admin'
                    : user.role === 'STAFF'
                      ? '/staff'
                      : '/supplier'
                }
                className="inline-flex items-center gap-2 px-4 py-2 bg-yellow-500 hover:bg-yellow-600 text-slate-900 font-bold rounded-lg transition-colors"
              >
                Đi đến Dashboard {user.role}
              </Link>
            </div>
          )}
        </div>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
        <div className="p-6">
          <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-3">
            <FaGem className="text-blue-400" /> Cấp độ VIP
          </h2>

          <div className="flex flex-col md:flex-row items-center md:items-start gap-6">
            <div className="text-center flex-shrink-0">
              <div className="w-24 h-24 mx-auto mb-2 rounded-full border-4 border-blue-500/50 bg-gradient-to-br from-blue-600/30 to-purple-600/30 flex flex-col items-center justify-center">
                <FaGem className="w-8 h-8 text-blue-400 mb-1" />
                <span className="text-xs font-bold text-white">LVL {currentVip?.level ?? 0}</span>
              </div>
              <p className="text-lg font-bold text-blue-400">
                {currentVip ? `VIP ${currentVip.name}` : 'Thành viên mới'}
              </p>
            </div>

            <div className="w-full">
              <h3 className="text-lg font-semibold text-gray-300">Tiến trình lên cấp</h3>

              <div className="flex justify-between items-center my-3">
                <span className="flex items-center text-gray-400">
                  <FaCoins className="mr-2 text-yellow-500" />
                  Tổng Xu tích lũy:
                </span>
                <span className="font-bold text-lg text-yellow-400">
                  {totalCoins.toLocaleString('vi-VN')} Xu
                </span>
              </div>

              <div className="h-4 bg-slate-800 rounded-full overflow-hidden border border-white/10">
                <div
                  className="h-full bg-gradient-to-r from-yellow-500 to-orange-500 transition-all"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>

              {isMaxLevel ? (
                <p className="text-sm text-green-400 mt-2">Bạn đã đạt cấp VIP cao nhất!</p>
              ) : nextVip ? (
                <p className="text-sm text-gray-400 mt-2">
                  Cần thêm{' '}
                  <strong className="text-yellow-400">{remainingCoins.toLocaleString('vi-VN')} Xu</strong>{' '}
                  để đạt <strong className="text-blue-400">{nextVip.name}</strong>
                </p>
              ) : (
                <p className="text-sm text-gray-400 mt-2">
                  Hãy mua sắm để tích lũy và nhận ưu đãi giảm giá VIP!
                </p>
              )}

              <div className="mt-4 p-3 bg-slate-800/50 rounded-lg border border-white/10">
                <p className="text-sm font-semibold text-gray-300 mb-1">Lợi ích cấp hiện tại:</p>
                {currentVip && currentVip.discountPercent > 0 ? (
                  <p className="text-sm text-green-400">
                    Giảm {currentVip.discountPercent}% trên phần thanh toán bằng Xu!
                  </p>
                ) : (
                  <p className="text-sm text-gray-400">Mua sắm để tích lũy Xu và mở khóa giảm giá VIP.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="glass-panel rounded-2xl overflow-hidden border border-white/10">
        <div className="p-6">
          <h2 className="text-xl font-bold text-white mb-4 flex items-center gap-2">
            <FaShieldAlt className="text-purple-400" />
            Bảo Mật Tài Khoản
          </h2>
          <p className="text-gray-400 mb-4">
            Để bảo vệ tài khoản, bạn nên thay đổi mật khẩu định kỳ và không sử dụng mật khẩu trùng với game.
          </p>
          <Link
            to="/change-password"
            className="inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white font-bold rounded-xl transition-all"
          >
            Đổi Mật Khẩu
          </Link>
        </div>
      </div>
    </div>
  );
};

export default UserProfilePage;
