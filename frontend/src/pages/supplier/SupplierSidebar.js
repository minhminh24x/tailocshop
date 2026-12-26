// File: frontend/src/pages/supplier/SupplierSidebar.js
import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { LayoutDashboard, PlusCircle, ClipboardList, LogOut } from 'lucide-react';
import useAuthStore from '../../store/authStore';

const SupplierSidebar = () => {
  const logout = useAuthStore((state) => state.logout);
  const navigate = useNavigate();

  const menuItems = [
    { name: 'Bảng điều khiển', path: '/supplier', icon: LayoutDashboard },
    { name: 'Tạo phiếu nhập', path: '/supplier/create-submission', icon: PlusCircle },
    { name: 'Phiếu của tôi', path: '/supplier/my-submissions', icon: ClipboardList },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/staff/login');
  };

  return (
    <aside className="w-64 bg-slate-900 text-white flex flex-col border-r border-white/10">
      <div className="p-5 text-xl font-bold border-b border-white/10 text-yellow-400">
        Supplier Panel
      </div>
      <nav className="flex-1 p-4 space-y-2">
        {menuItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.name}
              to={item.path}
              end={item.path === '/supplier'}
              className={({ isActive }) =>
                `flex items-center gap-3 p-3 rounded-xl transition-colors ${
                  isActive
                    ? 'bg-pink-600 text-white font-semibold'
                    : 'text-gray-300 hover:bg-white/5 hover:text-white'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span>{item.name}</span>
            </NavLink>
          );
        })}
      </nav>
      <div className="p-4 border-t border-white/10">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-3 p-3 rounded-xl text-red-400 hover:bg-red-500/10 transition-colors"
        >
          <LogOut className="w-5 h-5" />
          <span>Đăng xuất</span>
        </button>
      </div>
    </aside>
  );
};

export default SupplierSidebar;
