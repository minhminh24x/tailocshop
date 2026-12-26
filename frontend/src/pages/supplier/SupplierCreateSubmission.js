// File: frontend/src/pages/supplier/SupplierCreateSubmission.js
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import apiClient from '../../services/apiClient';
import { UNIT_LABELS } from '../../utils/unitUtils';

export default function SupplierCreateSubmission() {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [isLoadingItems, setIsLoadingItems] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState('');
  const [unit, setUnit] = useState('PIECE');
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const fetchItems = async () => {
      setIsLoadingItems(true);
      try {
        const res = await apiClient.get('/items', { params: { limit: 200 } });
        const list = res.data?.data || res.data || [];
        setItems(Array.isArray(list) ? list : []);
      } catch (err) {
        toast.error(err.response?.data?.message || 'Không thể tải danh sách vật phẩm');
      } finally {
        setIsLoadingItems(false);
      }
    };
    fetchItems();
  }, []);

  const selectedItemObj = items.find((i) => i.id === selectedItemId);
  const availableUnits = selectedItemObj?.allowedUnits?.length
    ? selectedItemObj.allowedUnits
    : ['PIECE'];

  const handleSelectItem = (newId) => {
    setSelectedItemId(newId);
    const found = items.find((i) => i.id === newId);
    if (found) {
      const defaultUnit = found.baseUnit || found.allowedUnits?.[0] || 'PIECE';
      setUnit(defaultUnit);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedItemId) {
      toast.error('Vui lòng chọn vật phẩm');
      return;
    }

    const parsedQty = parseInt(quantity, 10);
    const parsedPrice = parseFloat(price);
    if (!Number.isInteger(parsedQty) || parsedQty <= 0) {
      toast.error('Số lượng phải là số nguyên dương');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      toast.error('Giá đề xuất phải lớn hơn 0');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload = {
        details: [
          {
            itemId: selectedItemId,
            quantity: parsedQty,
            unit,
            suggestedPricePerUnitCoin: parsedPrice,
          },
        ],
        supplierNotes: notes.trim() || undefined,
      };

      await apiClient.post('/supplier-submissions', payload);
      toast.success('Tạo phiếu nhập thành công!');
      navigate('/supplier/my-submissions');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Tạo phiếu thất bại');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto bg-gray-800 p-8 rounded-xl shadow-lg border border-gray-700">
      <h1 className="text-3xl font-bold text-white mb-6">Tạo Phiếu nhập hàng mới</h1>

      <form onSubmit={handleSubmit} className="space-y-6">
        <div>
          <label htmlFor="submission-item" className="block text-gray-300 mb-2">
            Chọn Vật phẩm *
          </label>
          <select
            id="submission-item"
            className="w-full p-3 bg-gray-700 border border-gray-600 rounded-lg text-white focus:ring-2 focus:ring-pink-500"
            value={selectedItemId}
            onChange={(e) => handleSelectItem(e.target.value)}
            disabled={isLoadingItems}
            required
          >
            <option value="">
              {isLoadingItems ? 'Đang tải danh sách vật phẩm...' : '-- Chọn vật phẩm --'}
            </option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="submission-unit" className="block text-gray-300 mb-2">
              Đơn vị *
            </label>
            <select
              id="submission-unit"
              className="w-full p-3 bg-gray-700 border border-gray-600 rounded-lg text-white focus:ring-2 focus:ring-pink-500"
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              disabled={!selectedItemId}
            >
              {availableUnits.map((u) => (
                <option key={u} value={u}>
                  {UNIT_LABELS[u] || u}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="submission-qty" className="block text-gray-300 mb-2">
              Số lượng *
            </label>
            <input
              id="submission-qty"
              type="number"
              min="1"
              className="w-full p-3 bg-gray-700 border border-gray-600 rounded-lg text-white focus:ring-2 focus:ring-pink-500"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="submission-price" className="block text-gray-300 mb-2">
              Giá đề xuất (Xu / {unit}) *
            </label>
            <input
              id="submission-price"
              type="number"
              min="0.01"
              step="any"
              className="w-full p-3 bg-gray-700 border border-gray-600 rounded-lg text-white focus:ring-2 focus:ring-pink-500"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="VD: 50"
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor="submission-notes" className="block text-gray-300 mb-2">
            Ghi chú
          </label>
          <textarea
            id="submission-notes"
            className="w-full p-3 bg-gray-700 border border-gray-600 rounded-lg text-white focus:ring-2 focus:ring-pink-500 h-28"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Ghi chú cho Admin..."
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting || isLoadingItems}
          className="w-full py-3 bg-pink-600 hover:bg-pink-700 text-white font-bold rounded-lg transition disabled:bg-gray-600"
        >
          {isSubmitting ? 'Đang gửi...' : 'Gửi Phiếu nhập'}
        </button>
      </form>
    </div>
  );
}
