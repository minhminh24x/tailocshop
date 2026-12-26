// File: frontend/src/pages/admin/manager/AdminSubmissionDetailPage.js
import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  getSubmissionById,
  approveSubmission,
  rejectSubmission,
} from '../../../services/supplierSubmissionService';
import { formatNumber } from '../../../utils/formatNumber';

export default function AdminSubmissionDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [submission, setSubmission] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [finalPrices, setFinalPrices] = useState({});
  const [adminNotes, setAdminNotes] = useState('');

  useEffect(() => {
    const fetchDetail = async () => {
      setLoading(true);
      try {
        const data = await getSubmissionById(id);
        setSubmission(data);
        const initialPrices = {};
        (data.supplierSubmissionDetails || []).forEach((detail) => {
          initialPrices[detail.id] =
            parseFloat(detail.finalPricePerUnitCoin) > 0
              ? detail.finalPricePerUnitCoin
              : detail.suggestedPricePerUnitCoin;
        });
        setFinalPrices(initialPrices);
        setAdminNotes(data.adminNotes || '');
      } catch (error) {
        toast.error(error?.message || 'Lỗi khi tải chi tiết phiếu');
      } finally {
        setLoading(false);
      }
    };
    fetchDetail();
  }, [id]);

  const handlePriceChange = (detailId, value) => {
    setFinalPrices((prev) => ({ ...prev, [detailId]: value }));
  };

  const isPending = submission?.status === 'PENDING';

  const handleApprove = async () => {
    const approvalData = {
      adminNotes,
      finalPrices: Object.keys(finalPrices).map((detailId) => ({
        detailId,
        finalPricePerUnitCoin: Number(finalPrices[detailId]) || 0,
      })),
    };

    if (!window.confirm('Bạn chắc chắn muốn duyệt phiếu này? Kho sẽ được cộng theo đúng đơn vị đã chọn.')) return;

    setIsSubmitting(true);
    try {
      await approveSubmission(id, approvalData);
      toast.success('Duyệt phiếu thành công! Kho đã được cập nhật.');
      navigate('/admin/manage-submissions');
    } catch (error) {
      toast.error(error?.message || 'Duyệt phiếu thất bại');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!window.confirm('Bạn chắc chắn muốn từ chối phiếu này?')) return;
    setIsSubmitting(true);
    try {
      await rejectSubmission(id, { adminNotes });
      toast.success('Đã từ chối phiếu nhập hàng.');
      navigate('/admin/manage-submissions');
    } catch (error) {
      toast.error(error?.message || 'Từ chối phiếu thất bại');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) return <p className="p-6 text-gray-300">Đang tải...</p>;
  if (!submission) return <p className="p-6 text-red-400">Không tìm thấy phiếu nhập hàng.</p>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-white">
          Chi tiết phiếu nhập (#{id.slice(-6)})
        </h1>
        <button
          type="button"
          onClick={() => navigate('/admin/manage-submissions')}
          className="text-pink-400 hover:text-pink-300"
        >
          &larr; Quay lại danh sách
        </button>
      </div>

      <div className="bg-slate-900 border border-white/10 rounded-xl p-6 text-gray-200 space-y-2">
        <p><span className="text-gray-400 font-semibold">Nhà cung cấp:</span> {submission.supplier?.inGameName || 'N/A'}</p>
        <p><span className="text-gray-400 font-semibold">Trạng thái:</span> <span className="font-bold text-yellow-400">{submission.status}</span></p>
        <p><span className="text-gray-400 font-semibold">Ghi chú từ Supplier:</span> {submission.supplierNotes || 'Không có'}</p>
      </div>

      <div className="bg-slate-900 border border-white/10 rounded-xl p-6 text-white">
        <h2 className="text-xl font-bold mb-4">Chi tiết vật phẩm</h2>
        <div className="space-y-4">
          {(submission.supplierSubmissionDetails || []).map((detail) => (
            <div key={detail.id} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-center pb-4 border-b border-white/10">
              <div>
                <p className="font-semibold text-white">{detail.item?.name || 'N/A'}</p>
                <p className="text-sm text-gray-400">SL: {formatNumber(detail.quantity)} {detail.unit}</p>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Giá đề xuất</label>
                <p className="text-yellow-400 font-medium">{formatNumber(detail.suggestedPricePerUnitCoin)} Xu</p>
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Giá chốt (Admin)</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={!isPending}
                  value={finalPrices[detail.id] ?? 0}
                  onChange={(e) => handlePriceChange(detail.id, e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-white/10 rounded-lg text-white disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-400 mb-1">Thành tiền</label>
                <p className="text-green-400 font-bold">
                  {formatNumber((Number(finalPrices[detail.id]) || 0) * detail.quantity)} Xu
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      {isPending && (
        <div className="bg-slate-900 border border-white/10 rounded-xl p-6 text-white">
          <h2 className="text-xl font-bold mb-4">Duyệt phiếu</h2>
          <div className="mb-4">
            <label className="block text-sm text-gray-300 mb-2">Ghi chú (Admin)</label>
            <textarea
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              className="w-full p-3 bg-slate-800 border border-white/10 rounded-xl text-white"
              rows="3"
              placeholder="Ghi chú duyệt hoặc lý do từ chối..."
            />
          </div>
          <div className="flex gap-4">
            <button
              type="button"
              onClick={handleApprove}
              disabled={isSubmitting}
              className="px-6 py-3 bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-bold rounded-xl transition"
            >
              {isSubmitting ? 'Đang xử lý...' : 'Duyệt & Nhập kho'}
            </button>
            <button
              type="button"
              onClick={handleReject}
              disabled={isSubmitting}
              className="px-6 py-3 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold rounded-xl transition"
            >
              Từ chối
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
