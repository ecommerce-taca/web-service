import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Search, X, ShoppingBag, ChevronLeft, ChevronRight } from 'lucide-react';
import { AlertBanner, Button } from '@taca/ui-components';
import OrderCard from '../components/OrderCard';
import { orderApi } from '../services/order.api';
import { normalizeOrder } from '../utils/orderAdapter';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const TABS = [
  { label: 'Tất cả', value: '' },
  { label: 'Đang giữ kho', value: 'PENDING_INVENTORY' },
  { label: 'Chờ thanh toán', value: 'PENDING_PAYMENT' },
  { label: 'Đã xác nhận', value: 'CONFIRMED' },
  { label: 'Đang chuẩn bị', value: 'PROCESSING' },
  { label: 'Đang giao', value: 'SHIPPED' },
  { label: 'Đã giao', value: 'DELIVERED' },
  { label: 'Đã hủy', value: 'CANCELLED' }
];

const OrdersPage = () => {
  const [activeTab, setActiveTab] = useState('');
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const abortRef = useRef(null);
  const isMountedRef = useRef(true);

  const fetchOrders = useCallback(async (status, targetPage = 1) => {
    abortRef.current?.abort();
    if (!isMockMode() && typeof window !== 'undefined' && !localStorage.getItem('taca_access_token')) {
      setOrders([]);
      setPagination({ page: 1, totalPages: 1, total: 0 });
      setError('');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError('');
    try {
      const response = await orderApi.getOrders(
        { page: targetPage, size: 20, status: status || undefined },
        { signal: controller.signal }
      );
      if (!isMountedRef.current || controller.signal.aborted) return;
      const items = response?.data?.data || response?.data || [];
      const meta = response?.meta || {};
      const resolvedTotal = Number(meta.total ?? items.length) || 0;
      const resolvedSize = Number(meta.size || 20) || 20;
      const resolvedTotalPages = Math.max(
        1,
        Number(meta.total_pages) || Math.ceil(resolvedTotal / resolvedSize) || 1
      );
      setOrders(Array.isArray(items) ? items.map(normalizeOrder) : []);
      setPagination({
        page: Number(meta.page) || targetPage,
        totalPages: resolvedTotalPages,
        total: resolvedTotal,
      });
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted || !isMountedRef.current) return;
      setError(getSafeErrorMessage(err, 'Không thể tải danh sách đơn hàng. Vui lòng thử lại.'));
    } finally {
      if (isMountedRef.current && abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    fetchOrders(activeTab, page);

    const handleLogout = () => {
      abortRef.current?.abort();
      setOrders([]);
      setPagination({ page: 1, totalPages: 1, total: 0 });
      setError('');
      setLoading(false);
    };
    const handleLogin = () => {
      fetchOrders(activeTab, 1);
    };

    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('auth:login', handleLogin);
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('auth:login', handleLogin);
    };
  }, [activeTab, page, fetchOrders]);

  // Lọc nhanh trên danh sách đang hiển thị (Mã đơn, thanh toán, sản phẩm nếu có)
  const filteredOrders = useMemo(() => {
    if (!search.trim()) return orders;
    const query = search.trim().toLowerCase();
    return orders.filter(order => {
      const matchId = String(order.orderNumber || order.id).toLowerCase().includes(query)
        || String(order.id).toLowerCase().includes(query);
      const matchShop = order.hasShopName && (order.storeName || '').toLowerCase().includes(query);
      const matchPayment = (order.payment?.method || '').toLowerCase().includes(query);
      const matchProduct = (order.items || []).some(item => (item.name || '').toLowerCase().includes(query));
      return matchId || matchShop || matchPayment || matchProduct;
    });
  }, [orders, search]);

  return (
    <div className="flex flex-col h-full bg-white">
      <div className="p-4 sm:p-6 md:p-8 flex-1">
        {/* Header & Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-4 border-b border-slate-100">
          <div>
            <h1 className="text-[20px] font-extrabold text-taca-text-main m-0 uppercase flex items-center gap-2">
              ĐƠN MUA CỦA TÔI
            </h1>
            <p className="text-[13px] text-slate-500 mt-1 mb-0">
              Quản lý tiến độ giao hàng và lịch sử đơn đặt hàng của bạn
            </p>
          </div>

          <div className="relative w-full sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm nhanh theo Mã đơn hoặc phương thức..."
              aria-label="Tìm nhanh đơn hàng trên trang hiện tại"
              className="pl-9 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-[13px] outline-none focus:border-taca-primary focus:bg-white w-full sm:w-[320px] transition-all"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            {search && (
              <button
                type="button"
                aria-label="Xóa từ khóa tìm kiếm"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {search.trim() && pagination.totalPages > 1 && (
              <p className="text-[11px] text-slate-400 mt-1 mb-0">
                Đang lọc nhanh trên {orders.length} đơn thuộc trang {pagination.page}/{pagination.totalPages}.
              </p>
            )}
          </div>
        </div>

        {/* Status Tabs Navigation */}
        <div className="flex gap-2 sm:gap-4 overflow-x-auto border-b border-slate-200/80 mb-6 scrollbar-none">
          {TABS.map((tab) => {
            const isActive = activeTab === tab.value;
            return (
              <button
                key={tab.value}
                onClick={() => {
                  setActiveTab(tab.value);
                  setPage(1);
                }}
                className={`pb-3 px-2 text-[14px] font-bold cursor-pointer border-b-2 transition-all whitespace-nowrap bg-transparent flex items-center gap-2 ${
                  isActive
                    ? 'border-taca-primary text-taca-primary'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Orders List */}
        <div className="space-y-4">
          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="p-6 border border-slate-100 rounded-2xl bg-slate-50/60 animate-pulse space-y-4">
                  <div className="flex justify-between items-center">
                    <div className="h-4 bg-slate-200 rounded w-1/4" />
                    <div className="h-5 bg-slate-200 rounded-full w-24" />
                  </div>
                  <div className="flex gap-4">
                    <div className="w-16 h-16 bg-slate-200 rounded-xl" />
                    <div className="flex-1 space-y-2">
                      <div className="h-4 bg-slate-200 rounded w-3/4" />
                      <div className="h-3 bg-slate-200 rounded w-1/3" />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <AlertBanner
              variant="error"
              title="Không thể tải danh sách đơn hàng"
              message={error}
              action={(
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => fetchOrders(activeTab, page)}
                >
                  Thử lại
                </Button>
              )}
            />
          ) : filteredOrders.length > 0 ? (
            <>
              {filteredOrders.map(order => (
                <OrderCard key={order.id} order={order} />
              ))}
              {pagination.totalPages > 1 && (
                <div className="pt-4 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 text-[13px] text-slate-600">
                  <span>
                    Trang <strong>{pagination.page}</strong> / {pagination.totalPages} · Tổng{' '}
                    <strong>{pagination.total}</strong> đơn hàng
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pagination.page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      <ChevronLeft className="w-4 h-4 mr-1" />
                      Trang trước
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={pagination.page >= pagination.totalPages}
                      onClick={() => setPage((p) => p + 1)}
                    >
                      Trang sau
                      <ChevronRight className="w-4 h-4 ml-1" />
                    </Button>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="text-center py-16 bg-slate-50/70 rounded-2xl border border-dashed border-slate-200 flex flex-col items-center">
              <div className="w-16 h-16 bg-indigo-50 text-taca-primary rounded-2xl flex items-center justify-center mb-3.5 shadow-xs">
                <ShoppingBag className="w-8 h-8 text-taca-primary" />
              </div>
              <h3 className="text-[16px] font-bold text-slate-800 mb-1">
                {search ? 'Không tìm thấy đơn hàng nào phù hợp' : 'Chưa có đơn hàng nào'}
              </h3>
              <p className="text-[13px] text-slate-500 max-w-sm mb-6 leading-relaxed">
                {search 
                  ? 'Hãy thử kiểm tra lại mã đơn hàng hoặc từ khóa tìm kiếm của bạn.' 
                  : 'Hãy dạo quanh cửa hàng và chọn những món đồ bạn yêu thích để đặt hàng ngay hôm nay!'}
              </p>
              <Link
                to="/"
                className="px-6 py-2.5 bg-taca-primary hover:bg-indigo-700 text-white rounded-xl text-[13px] font-bold transition-colors no-underline shadow-sm"
              >
                Khám phá mua sắm ngay
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default OrdersPage;
