import React, { useState, useEffect, useMemo } from 'react';
import { useCartStore } from '../store/cartStore.js';
import { useAuthStore } from '../store/authStore.js';
import { useNavigate } from 'react-router-dom';
import { createOrder } from '../services/orderService.js';
import { validateVoucher } from '../services/voucherService.js';
import toast from 'react-hot-toast';
import apiClient from '../services/apiClient.js';
import { FaCoins, FaDollarSign, FaTicketAlt } from 'react-icons/fa';
import { formatNumber } from '../utils/formatNumber.js';
import { calculatePriceForUnit } from '../utils/unitUtils.js';

export default function CheckoutPage() {
  const { items, totalItems, clearCart } = useCartStore();
  const { user } = useAuthStore();
  const vipLevel = user?.vipLevel;
  const navigate = useNavigate();

  // === STATE ===
  const [paymentMethod, setPaymentMethod] = useState('COIN');
  const [inGameName, setInGameName] = useState(user?.inGameName || '');
  const [timeSlots, setTimeSlots] = useState([]);
  const [selectedTimeSlot, setSelectedTimeSlot] = useState('');
  const [isLoadingTimeSlots, setIsLoadingTimeSlots] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  // [THÊM] Voucher state
  const [voucherCode, setVoucherCode] = useState('');
  const [voucherData, setVoucherData] = useState(null); // { voucher, discountAmount }
  const [isValidatingVoucher, setIsValidatingVoucher] = useState(false);

  // === Tải khung giờ ===
  useEffect(() => {
    setIsLoadingTimeSlots(true);
    apiClient.get('/delivery-time-slots/active')
      .then(response => {
        setTimeSlots(response.data);
        if (response.data.length > 0) {
          setSelectedTimeSlot(response.data[0].id);
        } else {
          setSelectedTimeSlot("00000000-0000-0000-0000-000000000000");
        }
      })
      .catch(err => {
        toast.error('Không thể tải khung giờ. Sẽ giao sớm nhất.');
        setSelectedTimeSlot("00000000-0000-0000-0000-000000000000");
      })
      .finally(() => {
        setIsLoadingTimeSlots(false);
      });
  }, []);

  // === [SỬA] Logic tính toán với unit support ===
  const orderSummary = useMemo(() => {
    // Tính giá cho từng item theo unit đã chọn
    const itemsWithPrices = items.map(entry => {
      const entryUnit = entry.unit || entry.itemData.baseUnit || 'PIECE';
      const baseUnit = entry.itemData.baseUnit || 'PIECE';

      const basePriceCoin = parseFloat(entry.itemData.basePriceCoin) || parseFloat(entry.itemData.priceCoin) || 0;
      const basePriceUsd = parseFloat(entry.itemData.basePriceUsd) || parseFloat(entry.itemData.priceUsd) || 0;

      const priceCoin = calculatePriceForUnit(basePriceCoin, baseUnit, entryUnit);
      const priceUsd = calculatePriceForUnit(basePriceUsd, baseUnit, entryUnit);

      return {
        ...entry,
        entryUnit,
        priceCoin,
        priceUsd,
        isUsdPayable: priceUsd > 0
      };
    });

    const coinOnlyItems = itemsWithPrices.filter(item => !item.isUsdPayable);
    const usdPayableItems = itemsWithPrices.filter(item => item.isUsdPayable);

    const coinOnlySubtotalXu = coinOnlyItems.reduce(
      (acc, item) => acc + item.priceCoin * item.quantity,
      0
    );
    const payableSubtotalXu = usdPayableItems.reduce(
      (acc, item) => acc + item.priceCoin * item.quantity,
      0
    );
    const payableSubtotalUsd = usdPayableItems.reduce(
      (acc, item) => acc + item.priceUsd * item.quantity,
      0
    );

    const round2 = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100;
    const totalXuEquivalent = round2(coinOnlySubtotalXu + payableSubtotalXu);
    const discountPercent = vipLevel?.discountPercent || 0;

    // VIP & Voucher discounts apply strictly to the COIN portion of the order (matching backend order.service.js)
    const activeCoinSubtotal = paymentMethod === 'COIN' ? totalXuEquivalent : round2(coinOnlySubtotalXu);
    const discountAmountXu = round2(activeCoinSubtotal * (discountPercent / 100));
    const afterVipXu = Math.max(0, round2(activeCoinSubtotal - discountAmountXu));
    const rawVoucherDiscount = voucherData?.discountAmount || 0;
    const voucherDiscountXu = activeCoinSubtotal > 0 ? Math.min(rawVoucherDiscount, afterVipXu) : 0;

    const originalCoinTotal = Math.max(0, round2(afterVipXu - voucherDiscountXu));
    const roundedXu = Math.ceil(originalCoinTotal);
    const appliedCoinRounding = roundedXu !== originalCoinTotal;
    const finalTotalXu = roundedXu;
    const finalTotalUsd = paymentMethod === 'USD' ? round2(payableSubtotalUsd) : 0;

    return {
      itemsWithPrices,
      coinOnlyItems,
      usdPayableItems,
      coinOnlySubtotalXu,
      payableSubtotalUsd,
      totalXuEquivalent,
      discountPercent,
      discountAmountXu,
      voucherDiscountXu,
      finalTotalXu,
      finalTotalUsd,
      showCoinOnlyWarning: paymentMethod === 'USD' && coinOnlyItems.length > 0,
      coinOnlyItemCount: coinOnlyItems.reduce((acc, item) => acc + item.quantity, 0),
      appliedCoinRounding: appliedCoinRounding,
      originalCoinTotal: originalCoinTotal
    };
  }, [items, paymentMethod, vipLevel, voucherData]);

  // [THÊM] Handler áp dụng voucher
  const handleApplyVoucher = async () => {
    if (!voucherCode.trim()) return;

    // Tính phần Xu thực tế của đơn để validate
    const applicableCoinTotal =
      paymentMethod === 'COIN' ? orderSummary.totalXuEquivalent : orderSummary.coinOnlySubtotalXu;

    if (applicableCoinTotal <= 0) {
      toast.error('Mã giảm giá chỉ áp dụng cho phần thanh toán bằng Xu.');
      return;
    }

    try {
      setIsValidatingVoucher(true);
      const { data } = await validateVoucher(voucherCode, applicableCoinTotal);
      setVoucherData(data);
      toast.success(`Áp dụng mã ${data.voucher.code} thành công!`);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Mã không hợp lệ');
      setVoucherData(null);
    } finally {
      setIsValidatingVoucher(false);
    }
  };

  // [THÊM] Handler hủy voucher
  const handleRemoveVoucher = () => {
    setVoucherData(null);
    setVoucherCode('');
    toast.success('Đã hủy mã giảm giá');
  };

  // === [SỬA] Xử lý submit (Gửi currencyAtPurchase cho từng item) ===
  const handleSubmit = async (e) => {
    e.preventDefault();

    if (totalItems === 0) {
      toast.error('Giỏ hàng của bạn đang rỗng!');
      return;
    }
    if (!inGameName.trim()) {
      toast.error('Vui lòng nhập Tên trong game');
      return;
    }
    if (!selectedTimeSlot) {
      toast.error('Vui lòng chọn một khung giờ giao hàng');
      return;
    }
    const currency = paymentMethod.toUpperCase();
    setIsLoading(true);
    setError(null);

    try {
      // Gói dữ liệu chính xác cho backend (kèm voucherCode nếu đã áp dụng)
      const orderData = {
        inGameName: inGameName.trim(),
        deliveryTimeSlotId: selectedTimeSlot,
        preferredCurrency: currency,
        voucherCode: voucherData?.voucher?.code || null,
        items: items.map(item => {
          if (!item.itemData?.id) {
            throw new Error('Một vật phẩm trong giỏ hàng không có ID hợp lệ.');
          }
          return {
            itemId: item.itemData.id,
            quantity: item.quantity,
            unit: item.unit || item.itemData.baseUnit || 'PIECE',
            currencyAtPurchase: paymentMethod.toUpperCase()
          };
        }),
      };

      await createOrder(orderData);

      toast.success('Đặt hàng thành công!');
      clearCart();
      navigate('/my-orders');

    } catch (err) {
      // Ưu tiên thông báo cụ thể từ backend thay vì err.message mặc định của Axios
      const errorMsg = err.response?.data?.message || err.message || 'Đặt hàng thất bại';
      setError(errorMsg);
      toast.error(errorMsg);
    } finally {
      setIsLoading(false);
    }
  };
  // === KẾT THÚC SỬA handleSubmit ===

  return (
    <div className="bg-gray-900 text-white min-h-screen">
      <div className="container mx-auto px-4 py-12 max-w-4xl">
        <h1 className="text-4xl font-bold text-center mb-8 text-pink-500">Thanh toán</h1>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">

          {/* Cột 1: Thông tin & Form */}
          <div className="bg-gray-800 p-6 rounded-lg shadow-lg">
            <h2 className="text-2xl font-semibold mb-6">Thông tin Giao hàng</h2>
            <form onSubmit={handleSubmit}>
              <div className="mb-4">
                <label htmlFor="inGameName" className="block text-sm font-medium text-gray-300 mb-2">
                  Tên trong game (In-Game Name)
                </label>
                <input
                  type="text"
                  id="inGameName"
                  value={inGameName}
                  onChange={(e) => setInGameName(e.target.value)}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                  required
                  placeholder="Nhập tên chính xác của bạn"
                />
              </div>
              <div className="mb-6">
                <label htmlFor="timeSlot" className="block text-sm font-medium text-gray-300 mb-2">
                  Chọn khung giờ nhận hàng
                </label>
                <select
                  id="timeSlot"
                  value={selectedTimeSlot}
                  onChange={(e) => setSelectedTimeSlot(e.target.value)}
                  className="w-full px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                  disabled={isLoadingTimeSlots || (timeSlots.length === 0 && !isLoadingTimeSlots)}
                  required
                >
                  {isLoadingTimeSlots ? (
                    <option value="">Đang tải khung giờ...</option>
                  ) : (
                    timeSlots.length > 0 ? (
                      timeSlots.map(slot => (
                        <option key={slot.id} value={slot.id}>
                          {slot.displayText}
                        </option>
                      ))
                    ) : (
                      <option value="00000000-0000-0000-0000-000000000000">Giao hàng ngay khi có thể</option>
                    )
                  )}
                </select>
                {timeSlots.length === 0 && !isLoadingTimeSlots && (
                  <p className="text-sm text-gray-400 mt-2">
                    Không có khung giờ cụ thể, shop sẽ giao sớm nhất.
                  </p>
                )}
              </div>
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  Hình thức thanh toán
                </label>
                <div className="flex flex-col space-y-3">
                  <label
                    className={`flex items-center p-4 rounded-lg cursor-pointer transition-all ${paymentMethod === 'COIN'
                      ? 'bg-yellow-500/20 border-yellow-500 border-2'
                      : 'bg-gray-700 border border-gray-600 hover:bg-gray-600'
                      }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="COIN"
                      checked={paymentMethod === 'COIN'}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="form-radio h-5 w-5 text-yellow-500 bg-gray-800 border-gray-600 focus:ring-yellow-600"
                    />
                    <span className="ml-3 flex items-center text-lg font-semibold">
                      <FaCoins className="mr-2 text-yellow-500" />
                      Thanh toán bằng Xu
                    </span>
                  </label>
                  <label
                    className={`flex items-center p-4 rounded-lg cursor-pointer transition-all ${paymentMethod === 'USD'
                      ? 'bg-green-500/20 border-green-500 border-2'
                      : 'bg-gray-700 border border-gray-600 hover:bg-gray-600'
                      }`}
                  >
                    <input
                      type="radio"
                      name="paymentMethod"
                      value="USD"
                      checked={paymentMethod === 'USD'}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="form-radio h-5 w-5 text-green-500 bg-gray-800 border-gray-600 focus:ring-green-600"
                    />
                    <span className="ml-3 flex items-center text-lg font-semibold">
                      <FaDollarSign className="mr-2 text-green-500" />
                      Thanh toán bằng Tiền ($)
                    </span>
                  </label>
                </div>
              </div>

              {/* [THÊM] Voucher Input */}
              <div className="mb-6">
                <label className="block text-sm font-medium text-gray-300 mb-2">
                  <FaTicketAlt className="inline mr-2" />
                  Mã giảm giá (tùy chọn)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={voucherCode}
                    onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                    className="flex-1 px-4 py-2 bg-gray-700 border border-gray-600 rounded-lg text-white uppercase focus:outline-none focus:ring-2 focus:ring-pink-500"
                    placeholder="Nhập mã giảm giá"
                    disabled={!!voucherData}
                  />
                  {!voucherData ? (
                    <button
                      type="button"
                      onClick={handleApplyVoucher}
                      disabled={!voucherCode.trim() || isValidatingVoucher}
                      className="px-4 py-2 bg-pink-600 hover:bg-pink-700 disabled:bg-gray-600 text-white rounded-lg font-medium transition"
                    >
                      {isValidatingVoucher ? 'Đang kiểm tra...' : 'Áp dụng'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleRemoveVoucher}
                      className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-medium transition"
                    >
                      Hủy
                    </button>
                  )}
                </div>
                {voucherData && (
                  <div className="mt-2 p-3 bg-green-900/50 text-green-400 rounded-lg text-sm">
                    ✅ Đã áp dụng mã <strong>{voucherData.voucher.code}</strong>:
                    Giảm <strong>{formatNumber(voucherData.discountAmount)} Xu</strong>
                  </div>
                )}
              </div>

              {/* Cảnh báo làm tròn Xu */}
              {orderSummary.appliedCoinRounding && (
                <div className="mb-4 text-center text-yellow-400 bg-yellow-900/50 p-3 rounded-lg">
                  Tổng Xu ban đầu là {formatNumber(orderSummary.originalCoinTotal)} Xu, được làm tròn lên
                  <strong> {formatNumber(orderSummary.finalTotalXu)} Xu</strong>.
                  <br />Bạn có thể mất khoảng
                  <strong> {formatNumber(orderSummary.finalTotalXu - orderSummary.originalCoinTotal)} Xu</strong> nếu tiếp tục đặt hàng.
                </div>
              )}

              {orderSummary.showCoinOnlyWarning && (
                <div className="mb-4 text-center text-yellow-400 bg-yellow-900/50 p-3 rounded-lg">
                  Bạn đang có <strong>{formatNumber(orderSummary.coinOnlyItemCount)} vật phẩm</strong> bắt buộc phải trả bằng Xu.
                </div>
              )}
              {error && (
                <div className="mb-4 text-center text-red-400 bg-red-900/50 p-3 rounded-lg">
                  {error}
                </div>
              )}
              <button
                type="submit"
                disabled={isLoading || totalItems === 0 || isLoadingTimeSlots}
                className="w-full bg-pink-600 hover:bg-pink-700 text-white font-bold py-3 px-6 rounded-lg text-lg transition duration-300 disabled:bg-gray-600"
              >
                {isLoading ? 'Đang xử lý...' : `Xác nhận Đặt hàng`}
              </button>
            </form>
          </div>

          {/* Cột 2: Tóm tắt Đơn hàng */}
          <div className="bg-gray-800 p-6 rounded-lg shadow-lg h-fit">
            <h2 className="text-2xl font-semibold mb-6">Tóm tắt Đơn hàng</h2>

            {/* Danh sách vật phẩm [SỬA] Hiển thị unit */}
            <div className="space-y-3 mb-4 max-h-60 overflow-y-auto pr-2">
              {orderSummary.itemsWithPrices.map(entry => (
                <div key={`${entry.itemData.id}-${entry.entryUnit}`} className="flex justify-between items-center text-sm">
                  <div className="text-gray-300">
                    <p className="font-medium text-white">{entry.itemData.name}</p>
                    <p>
                      SL: {formatNumber(entry.quantity)} {entry.entryUnit} x {formatNumber(entry.priceCoin)} Xu
                      {entry.priceUsd > 0 && (
                        <span className="text-gray-400"> / ${formatNumber(entry.priceUsd)}</span>
                      )}
                    </p>
                  </div>
                  <p className="font-semibold text-white">
                    {formatNumber(entry.quantity * entry.priceCoin)} Xu
                  </p>
                </div>
              ))}
            </div>

            {/* Tính toán */}
            <div className="border-t border-gray-700 pt-4 space-y-2">

              {/* === HIỂN THỊ KHI CHỌN USD === */}
              {paymentMethod === 'USD' && (
                <>
                  <div className="flex justify-between text-gray-300">
                    <span>Tạm tính (Hàng trả bằng $):</span>
                    <span className="text-white">${formatNumber(orderSummary.payableSubtotalUsd)}</span>
                  </div>
                  {orderSummary.coinOnlySubtotalXu > 0 && (
                    <div className="flex justify-between text-gray-300">
                      <span>Tạm tính (Hàng trả bằng Xu):</span>
                      <span className="text-white">{formatNumber(orderSummary.coinOnlySubtotalXu)} Xu</span>
                    </div>
                  )}
                </>
              )}

              {/* === HIỂN THỊ KHI CHỌN COIN === */}
              {paymentMethod === 'COIN' && (
                <div className="flex justify-between text-gray-300">
                  <span>Tạm tính (Xu):</span>
                  <span className="text-white">{formatNumber(orderSummary.totalXuEquivalent)} Xu</span>
                </div>
              )}

              {/* Cảnh báo “Shop không hỗ trợ giảm giá” */}
              {paymentMethod === 'USD' && (
                <div className="mb-3 text-center text-yellow-400 bg-yellow-900/50 p-2 rounded-lg">
                  Hiện shop không hỗ trợ giảm giá cho Tiền ($)
                </div>
              )}

              {/* Hiển thị giảm giá VIP */}
              <div className="flex justify-between">
                <span className="text-gray-300">Giảm giá VIP ({orderSummary.discountPercent}%):</span>
                <span className="text-pink-400">-{formatNumber(orderSummary.discountAmountXu)} Xu</span>
              </div>

              {/* [MỚI] Hiển thị giảm giá Voucher */}
              {orderSummary.voucherDiscountXu > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-300">Giảm giá Voucher:</span>
                  <span className="text-green-400">-{formatNumber(orderSummary.voucherDiscountXu)} Xu</span>
                </div>
              )}

              {paymentMethod === 'USD' && orderSummary.discountAmountXu > 0 && (
                <p className="text-right text-xs text-pink-400 -mt-2">
                  (Giảm giá không hỗ trợ cho trả bằng Tiền ($))
                </p>
              )}


              {/* === HIỂN THỊ TỔNG CỘNG === */}

              {/* Tổng cộng COIN */}
              {paymentMethod === 'COIN' && (
                <div className="flex justify-between text-xl font-bold border-t border-gray-700 pt-2 mt-2">
                  <span className="text-white">Tổng cộng (Xu):</span>
                  <span className="text-yellow-400">{formatNumber(orderSummary.finalTotalXu)} Xu</span>
                </div>
              )}

              {/* Tổng cộng USD (Mixed) */}
              {paymentMethod === 'USD' && (
                <div className="border-t border-gray-700 pt-2 mt-2 space-y-2">
                  {/* Tổng USD */}
                  <div className="flex justify-between text-xl font-bold">
                    <span className="text-white">Tổng cộng ($):</span>
                    <span className="text-green-400">${formatNumber(orderSummary.finalTotalUsd)}</span>
                  </div>
                  {/* Tổng Xu (nếu có) */}
                  {orderSummary.finalTotalXu > 0 && (
                    <div className="flex justify-between text-lg font-semibold">
                      <span className="text-white">Tổng cộng (Xu):</span>
                      <span className="text-yellow-400">{formatNumber(orderSummary.finalTotalXu)} Xu</span>
                    </div>
                  )}
                </div>
              )}

            </div>
          </div>
        </div>
      </div>
    </div>
  );
}