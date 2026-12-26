// File: frontend/src/pages/supplier/SupplierMySubmissions.js
import React, { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import apiClient from '../../services/apiClient';
import { formatNumber } from '../../utils/formatNumber';

export default function SupplierMySubmissions() {
  const [searchParams, setSearchParams] = useSearchParams();
  const statusFilter = searchParams.get('status') || '';
  const [submissions, setSubmissions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchSubmissions = async () => {
      setIsLoading(true);
      try {
        const params = statusFilter ? { status: statusFilter } : {};
        const res = await apiClient.get('/supplier-submissions', { params });
        setSubmissions(Array.isArray(res.data) ? res.data : []);
      } catch (err) {
        toast.error(err.response?.data?.message || 'Không thể tải danh sách phiếu nhập');
        setSubmissions([]);
      } finally {
        setIsLoading(false);
      }
    };
    fetchSubmissions();
  }, [statusFilter]);

  const getStatusColor = (status) => {
    switch (status) {
      case 'PENDING': return 'bg-yellow-600 text-white';
      case 'APPROVED': return 'bg-green-600 text-white';
      case 'REJECTED': return 'bg-red-600 text-white';
      default: return 'bg-gray-600 text-white';
    }
  };

  return (
    <div>
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <h1 className="text-3xl font-bold text-white">Phiếu nhập hàng của tôi</h1>
        <div className="flex gap-2">
          {[
            { value: '', label: 'Tất cả' },
            { value: 'PENDING', label: 'Chờ duyệt' },
            { value: 'APPROVED', label: 'Đã duyệt' },
            { value: 'REJECTED', label: 'Từ chối' },
          ].map((tab) => (
            <button
              key={tab.value || 'ALL'}
              type="button"
              onClick={() => (tab.value ? setSearchParams({ status: tab.value }) : setSearchParams({}))}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                statusFilter === tab.value
                  ? 'bg-pink-600 text-white'
                  : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <p className="text-gray-400">Đang tải...</p>
      ) : (
        <div className="bg-gray-900 shadow-lg rounded-lg overflow-x-auto border border-gray-700">
          <table className="min-w-full text-white">
            <thead className="bg-gray-800">
              <tr>
                <th className="py-3 px-4 text-left">Ngày tạo</th>
                <th className="py-3 px-4 text-left">Vật phẩm</th>
                <th className="py-3 px-4 text-center">Trạng thái</th>
                <th className="py-3 px-4 text-center">Tổng giá trị (Xu)</th>
                <th className="py-3 px-4 text-left">Ghi chú Admin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {submissions.map((sub) => (
                <tr key={sub.id} className="hover:bg-gray-800">
                  <td className="py-3 px-4 text-sm">
                    {new Date(sub.createdAt).toLocaleDateString('vi-VN')}
                  </td>
                  <td className="py-3 px-4 text-sm text-gray-300">
                    {(sub.supplierSubmissionDetails || [])
                      .map((d) => `${d.item?.name || 'Item'} x${d.quantity} (${d.unit})`)
                      .join(', ') || '---'}
                  </td>
                  <td className="py-3 px-4 text-center">
                    <span className={`px-2 py-1 rounded-full text-xs font-semibold ${getStatusColor(sub.status)}`}>
                      {sub.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-center font-semibold text-yellow-400">
                    {formatNumber(sub.totalValueCoin)} Xu
                  </td>
                  <td className="py-3 px-4 text-gray-400 italic">{sub.adminNotes || '---'}</td>
                </tr>
              ))}
              {submissions.length === 0 && (
                <tr>
                  <td colSpan="5" className="text-center py-8 text-gray-500">
                    Không có phiếu nhập hàng nào.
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
