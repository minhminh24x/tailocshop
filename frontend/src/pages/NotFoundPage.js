// File: frontend/src/pages/NotFoundPage.js
import React from 'react';
import { Link } from 'react-router-dom';
import { Home, ShoppingBag } from 'lucide-react';

export default function NotFoundPage() {
  return (
    <div className="min-h-[65vh] flex items-center justify-center px-4">
      <div className="max-w-lg w-full text-center bg-slate-900/80 border border-white/10 rounded-2xl p-10 shadow-2xl">
        <p className="text-7xl font-black text-transparent bg-clip-text bg-gradient-to-r from-yellow-400 to-pink-500 mb-4">
          404
        </p>
        <h1 className="text-2xl font-bold text-white mb-3">Không tìm thấy trang</h1>
        <p className="text-gray-400 mb-8">
          Đường dẫn bạn truy cập không tồn tại hoặc đã bị thay đổi.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-yellow-500 hover:bg-yellow-400 text-slate-900 font-bold rounded-xl transition"
          >
            <Home className="w-4 h-4" /> Về trang chủ
          </Link>
          <Link
            to="/items"
            className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white font-semibold rounded-xl border border-white/10 transition"
          >
            <ShoppingBag className="w-4 h-4" /> Xem sản phẩm
          </Link>
        </div>
      </div>
    </div>
  );
}
