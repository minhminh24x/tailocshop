// File: frontend/src/pages/admin/manager/AdminManageInventory.js
import React, { useState, useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import apiClient from '../../../services/apiClient';
import { formatNumber } from '../../../utils/formatNumber';
import { FaBox, FaHistory, FaSearch } from 'react-icons/fa';

const REASON_LABELS = {
  SUPPLIER_SUBMISSION_APPROVED: 'Nhập kho từ nhà cung cấp',
  ORDER_FULFILLED: 'Xuất kho đơn hàng',
  ADMIN_ADJUSTMENT: 'Điều chỉnh / Hoàn kho',
};

export default function AdminManageInventory() {
  const [items, setItems] = useState([]);
  const [logs, setLogs] = useState([]);
  const [activeTab, setActiveTab] = useState('STOCK');
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (activeTab === 'STOCK') {
        const res = await apiClient.get('/items/admin/all');
        setItems(Array.isArray(res.data) ? res.data : []);
      } else {
        const res = await apiClient.get('/inventory/logs', { params: { limit: 50 } });
        const logsList = res.data?.data || res.data || [];
        setLogs(Array.isArray(logsList) ? logsList : []);
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Không thể tải dữ liệu kho');
      if (activeTab === 'LOGS') setLogs([]);
    } finally {
      setIsLoading(false);
    }
  }, [activeTab]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const filteredItems = items.filter((item) =>
    item.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div className="p-6">
      <h1 className="text-3xl font-bold text-white mb-6">Quản lý Kho hàng</h1>

      <div className="flex space-x-4 mb-6 border-b border-gray-700">
        <button
          onClick={() => setActiveTab('STOCK')}
          className={`pb-2 px-4 font-semibold transition ${
            activeTab === 'STOCK'
              ? 'text-pink-500 border-b-2 border-pink-500'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <FaBox className="inline mr-2" /> Tồn kho hiện tại
        </button>
        <button
          onClick={() => setActiveTab('LOGS')}
          className={`pb-2 px-4 font-semibold transition ${
            activeTab === 'LOGS'
              ? 'text-pink-500 border-b-2 border-pink-500'
              : 'text-gray-400 hover:text-white'
          }`}
        >
          <FaHistory className="inline mr-2" /> Lịch sử Nhập/Xuất
        </button>
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-gray-400">Đang tải dữ liệu kho...</div>
      ) : activeTab === 'STOCK' ? (
        <div>
          <div className="mb-4 relative">
            <input
              type="text"
              placeholder="Tìm kiếm vật phẩm..."
              className="w-full md:w-1/3 p-3 pl-10 bg-gray-800 border border-gray-700 rounded-lg text-white focus:ring-2 focus:ring-pink-500"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
            <FaSearch className="absolute left-3 top-3.5 text-gray-400" />
          </div>

          <div className="bg-gray-900 shadow-lg rounded-lg overflow-x-auto border border-gray-700">
            <table className="min-w-full text-white">
              <thead className="bg-gray-800">
                <tr>
                  <th className="py-3 px-4 text-left">Tên Vật phẩm</th>
                  <th className="py-3 px-4 text-center">Đơn vị bán</th>
                  <th className="py-3 px-4 text-center">Tồn kho (PIECE)</th>
                  <th className="py-3 px-4 text-center">Trạng thái</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {filteredItems.map((item) => (
                  <tr key={item.id} className="hover:bg-gray-800">
                    <td className="py-3 px-4 font-medium">{item.name}</td>
                    <td className="py-3 px-4 text-center text-sm text-gray-400">
                      {(item.allowedUnits || [item.baseUnit || 'PIECE']).join(', ')}
                    </td>
                    <td className="py-3 px-4 text-center font-bold text-lg">
                      {formatNumber(item.stockQuantity)}
                    </td>
                    <td className="py-3 px-4 text-center">
                      {item.stockQuantity > 0 ? (
                        <span className="text-green-400 text-xs font-bold px-2 py-1 bg-green-900/30 rounded-full">
                          Còn hàng
                        </span>
                      ) : (
                        <span className="text-red-400 text-xs font-bold px-2 py-1 bg-red-900/30 rounded-full">
                          Hết hàng
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
                {filteredItems.length === 0 && (
                  <tr>
                    <td colSpan="4" className="py-8 text-center text-gray-500">
                      Không tìm thấy vật phẩm nào.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-gray-900 shadow-lg rounded-lg overflow-x-auto border border-gray-700">
          <table className="min-w-full text-white">
            <thead className="bg-gray-800">
              <tr>
                <th className="py-3 px-4 text-left">Thời gian</th>
                <th className="py-3 px-4 text-left">Vật phẩm</th>
                <th className="py-3 px-4 text-center">Biến động (PIECE)</th>
                <th className="py-3 px-4 text-center">Tồn sau GD</th>
                <th className="py-3 px-4 text-left">Lý do</th>
                <th className="py-3 px-4 text-left">Người thực hiện</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-gray-800">
                  <td className="py-3 px-4 text-sm text-gray-400">
                    {new Date(log.createdAt).toLocaleString('vi-VN')}
                  </td>
                  <td className="py-3 px-4 font-medium">{log.item?.name || 'N/A'}</td>
                  <td
                    className={`py-3 px-4 text-center font-bold ${
                      log.quantityChange > 0 ? 'text-green-400' : 'text-red-400'
                    }`}
                  >
                    {log.quantityChange > 0 ? '+' : ''}
                    {formatNumber(log.quantityChange)}
                  </td>
                  <td className="py-3 px-4 text-center text-gray-300">
                    {formatNumber(log.newStockQuantity)}
                  </td>
                  <td className="py-3 px-4 text-sm">
                    <p>{REASON_LABELS[log.reason] || log.reason}</p>
                    {log.notes && <p className="text-xs text-gray-400">{log.notes}</p>}
                  </td>
                  <td className="py-3 px-4 text-sm text-gray-300">
                    {log.user?.inGameName || 'Hệ thống'}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan="6" className="py-8 text-center text-gray-500">
                    Chưa có lịch sử biến động kho.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
