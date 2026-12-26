// File: frontend/src/pages/staff/StaffOrderManagement.js
import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import apiClient from '../../services/apiClient';
import { formatNumber } from '../../utils/formatNumber';
import CancelOrderModal from '../../components/staff/CancelOrderModal';
import { FaBan, FaEye } from 'react-icons/fa'; // [THÊM] FaEye

export default function StaffOrderManagement() {
    const [searchParams, setSearchParams] = useSearchParams();
    const statusFromUrl = searchParams.get('status') || 'ALL';
    const [orders, setOrders] = useState([]);
    const [isLoading, setIsLoading] = useState(true);
    const [filterStatus, setFilterStatus] = useState(statusFromUrl);
    const [cancelModalOpen, setCancelModalOpen] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState(null);

    useEffect(() => {
        setFilterStatus(statusFromUrl);
    }, [statusFromUrl]);

    // Hàm tải đơn hàng
    const fetchOrders = async () => {
        setIsLoading(true);
        try {
            const response = await apiClient.get('/orders/admin', {
                params: { limit: 100 }
            });
            setOrders(response.data.data || []);
        } catch (error) {
            toast.error('Không thể tải danh sách đơn hàng');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchOrders();
    }, []);

    const handleUpdateStatus = async (orderId, newStatus) => {
        try {
            // [FIX] Changed from PUT /orders/:id/status to PATCH /orders/admin/:id
            await apiClient.patch(`/orders/admin/${orderId}`, { status: newStatus });
            toast.success(`Cập nhật trạng thái thành: ${newStatus}`);
            fetchOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Cập nhật thất bại');
        }
    };

    const handleCompleteOrder = async (order) => {
        try {
            if (order.paymentStatus === 'PAID') {
                await apiClient.post(`/orders/admin/${order.id}/advance`);
            } else {
                await apiClient.post(`/orders/admin/${order.id}/confirm-complete`);
            }
            toast.success('Đã xác nhận thanh toán và hoàn tất đơn hàng!');
            fetchOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Hoàn tất đơn hàng thất bại');
        }
    };

    const handleSelectFilter = (status) => {
        setFilterStatus(status);
        if (status === 'ALL') {
            setSearchParams({});
        } else {
            setSearchParams({ status });
        }
    };
    const handleCancelClick = (order) => {
        setSelectedOrder(order);
        setCancelModalOpen(true);
    };

    const handleCancelOrder = async (reason) => {
        try {
            // [FIX] Changed from PUT /orders/:id/status to PATCH /orders/admin/:id
            await apiClient.patch(`/orders/admin/${selectedOrder.id}`, {
                status: 'CANCELLED',
                cancelReason: reason,
            });
            toast.success('Đã hủy đơn hàng');
            fetchOrders();
        } catch (error) {
            toast.error(error.response?.data?.message || 'Hủy đơn thất bại');
            throw error;
        }
    };

    // Lọc đơn hàng theo tab
    const filteredOrders = orders.filter(order => {
        if (filterStatus === 'ALL') return true;
        return order.status === filterStatus;
    });

    const getStatusColor = (status) => {
        switch (status) {
            case 'PENDING': return 'bg-yellow-600 text-white';
            case 'PREPARING': return 'bg-blue-600 text-white';
            case 'READY_FOR_DELIVERY': return 'bg-purple-600 text-white';
            case 'COMPLETED': return 'bg-green-600 text-white';
            case 'CANCELLED': return 'bg-red-600 text-white';
            default: return 'bg-gray-600 text-white';
        }
    };

    const getStatusLabel = (status) => {
        switch (status) {
            case 'PENDING': return 'Chờ xử lý';
            case 'PREPARING': return 'Đang chuẩn bị';
            case 'READY_FOR_DELIVERY': return 'Sẵn sàng giao';
            case 'COMPLETED': return 'Hoàn thành';
            case 'CANCELLED': return 'Đã hủy';
            default: return status;
        }
    };

    return (
        <div>
            <h1 className="text-3xl font-bold text-white mb-6">Quản lý Đơn hàng (Staff)</h1>

            {/* Filter Tabs */}
            <div className="flex space-x-2 mb-6 overflow-x-auto pb-2">
                {['ALL', 'PENDING', 'PREPARING', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'].map(status => (
                    <button
                        key={status}
                        onClick={() => handleSelectFilter(status)}
                        className={`px-4 py-2 rounded-full text-sm font-semibold whitespace-nowrap ${filterStatus === status
                            ? 'bg-pink-600 text-white'
                            : 'bg-gray-700 text-gray-300 hover:bg-gray-600'
                            }`}
                    >
                        {status === 'ALL' ? 'Tất cả' : getStatusLabel(status)}
                    </button>
                ))}
            </div>

            {isLoading ? (
                <p className="text-gray-400">Đang tải...</p>
            ) : (
                <div className="bg-gray-900 shadow-lg rounded-lg overflow-x-auto border border-gray-700">
                    <table className="min-w-full text-white">
                        <thead className="bg-gray-800">
                            <tr>
                                <th className="py-3 px-4 text-left">Mã Đơn</th>
                                <th className="py-3 px-4 text-left">Khách hàng</th>
                                <th className="py-3 px-4 text-center">Tổng tiền</th>
                                <th className="py-3 px-4 text-center">Trạng thái</th>
                                <th className="py-3 px-4 text-center">Người xử lý</th>
                                <th className="py-3 px-4 text-center">Hành động</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-700">
                            {filteredOrders.map(order => (
                                <tr key={order.id} className="hover:bg-gray-800">
                                    <td className="py-3 px-4 font-mono text-sm">{order.orderNumber || order.id.slice(0, 8)}...</td>
                                    <td className="py-3 px-4">{order.inGameName}</td>
                                    <td className="py-3 px-4 text-center">
                                        {order.totalAmountUsd > 0
                                            ? `$${formatNumber(order.totalAmountUsd)}`
                                            : `${formatNumber(order.totalAmountCoin)} Xu`
                                        }
                                    </td>
                                    <td className="py-3 px-4 text-center">
                                        <span className={`px-2 py-1 rounded-full text-xs ${getStatusColor(order.status)}`}>
                                            {getStatusLabel(order.status)}
                                        </span>
                                        {order.cancelReason && (
                                            <p className="text-xs text-red-400 mt-1">
                                                Lý do: {order.cancelReason}
                                            </p>
                                        )}
                                    </td>
                                    <td className="py-3 px-4 text-center text-sm text-gray-400">
                                        {order.staff?.inGameName || <span className="text-yellow-400">Chưa nhận</span>}
                                    </td>
                                    <td className="py-3 px-4 text-center">
                                        <div className="flex items-center justify-center gap-2">
                                            {order.status === 'PENDING' && (
                                                <>
                                                    <button
                                                        onClick={() => handleUpdateStatus(order.id, 'PREPARING')}
                                                        className="bg-blue-600 hover:bg-blue-500 text-white px-3 py-1 rounded text-sm"
                                                    >
                                                        Nhận đơn
                                                    </button>
                                                    <button
                                                        onClick={() => handleCancelClick(order)}
                                                        className="bg-red-600 hover:bg-red-500 text-white px-3 py-1 rounded text-sm flex items-center gap-1"
                                                    >
                                                        <FaBan /> Hủy
                                                    </button>
                                                </>
                                            )}
                                            {order.status === 'PREPARING' && (
                                                <>
                                                    <button
                                                        onClick={() => handleUpdateStatus(order.id, 'READY_FOR_DELIVERY')}
                                                        className="bg-purple-600 hover:bg-purple-500 text-white px-3 py-1 rounded text-sm"
                                                    >
                                                        Xong
                                                    </button>
                                                    <button
                                                        onClick={() => handleCancelClick(order)}
                                                        className="bg-red-600 hover:bg-red-500 text-white px-3 py-1 rounded text-sm flex items-center gap-1"
                                                    >
                                                        <FaBan /> Hủy
                                                    </button>
                                                </>
                                            )}
                                            {order.status === 'READY_FOR_DELIVERY' && (
                                                <button
                                                    onClick={() => handleCompleteOrder(order)}
                                                    className="bg-green-600 hover:bg-green-500 text-white px-3 py-1 rounded text-sm"
                                                >
                                                    Hoàn tất
                                                </button>
                                            )}
                                            {/* [THÊM] Link xem chi tiết */}
                                            <Link
                                                to={`/staff/orders/${order.id}`}
                                                className="bg-gray-600 hover:bg-gray-500 text-white px-3 py-1 rounded text-sm flex items-center gap-1"
                                            >
                                                <FaEye /> Chi tiết
                                            </Link>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                            {filteredOrders.length === 0 && (
                                <tr>
                                    <td colSpan="6" className="text-center py-8 text-gray-500">
                                        Không có đơn hàng nào.
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Cancel Order Modal */}
            <CancelOrderModal
                isOpen={cancelModalOpen}
                onClose={() => setCancelModalOpen(false)}
                order={selectedOrder}
                onCancel={handleCancelOrder}
            />
        </div>
    );
}
