import { useState, useEffect, useCallback, useRef } from 'react';
import { Search, RefreshCw, AlertCircle, ShoppingBag, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { Modal } from '@taca/ui-components';
import { adminOperationsApi } from '../../../services/admin-operations.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';
import { formatCurrencyVnd, parseOptionalFiniteNumber } from '../../../../../../shared/utils/format';
import { getShipmentStatusInfo } from '../../../../../../shared/utils/shipment';

const ORDER_STATUS_OPTIONS = [
  'ALL',
  'PENDING_INVENTORY',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'PROCESSING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
];

const ORDER_STATUS_LABELS = {
  PENDING_INVENTORY: 'Đang giữ kho',
  PENDING_PAYMENT: 'Chờ thanh toán',
  CONFIRMED: 'Chờ xác nhận',
  PROCESSING: 'Đang chuẩn bị hàng',
  SHIPPED: 'Đang giao hàng',
  DELIVERED: 'Đã giao thành công',
  CANCELLED: 'Đã hủy',
};

const PAYMENT_STATUS_LABELS = {
  PENDING: 'Chờ thanh toán',
  PENDING_COD: 'Thanh toán khi nhận hàng',
  SUCCESS: 'Đã thanh toán',
  CAPTURED: 'Đã thanh toán',
  SUCCEEDED: 'Đã thanh toán',
  PAID: 'Đã thanh toán',
  FAILED: 'Thanh toán thất bại',
  EXPIRED: 'Hết hạn thanh toán',
  REFUNDED: 'Đã hoàn tiền',
  PARTIALLY_REFUNDED: 'Hoàn tiền một phần',
  CANCELLED: 'Đã hủy',
};

const SHIPMENT_STATUS_LABELS = {
  NOT_CREATED: 'Chưa tạo vận đơn',
  CREATED: 'Đã tạo vận đơn',
  PICKED_UP: 'Đã lấy hàng',
  IN_TRANSIT: 'Đang trung chuyển',
  OUT_FOR_DELIVERY: 'Đang giao đến khách',
  DELIVERED: 'Giao thành công',
  FAILED: 'Giao thất bại',
  FAILED_DELIVERY: 'Giao không thành công',
  RETURNED: 'Đã hoàn trả',
  CANCELLED: 'Đã hủy vận đơn',
  PENDING_RECONCILIATION: 'Chờ đối soát vận đơn',
};

const formatOrderStatus = (s) => ORDER_STATUS_LABELS[String(s || '').toUpperCase()] || s || '—';
const formatPaymentStatus = (s) => PAYMENT_STATUS_LABELS[String(s || '').toUpperCase()] || s || '—';
const formatShipmentStatus = (s) =>
  SHIPMENT_STATUS_LABELS[String(s || '').toUpperCase()] || getShipmentStatusInfo(s).label || 'Chưa tạo vận đơn';

const formatVnd = (v) => {
  const num = parseOptionalFiniteNumber(v);
  return num === null ? '—' : formatCurrencyVnd(num);
};

export default function AdminOrdersPage() {
  const [items, setItems] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0, total_pages: 1 });
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('ALL');
  const [queryInput, setQueryInput] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const abortRef = useRef(null);
  const detailAbortRef = useRef(null);

  useEffect(() => {
    const trimmed = queryInput.trim();
    const timer = setTimeout(() => {
      setQuery((prev) => {
        if (prev !== trimmed) setPage(1);
        return trimmed;
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [queryInput]);

  const [reloadTick, setReloadTick] = useState(0);

  const loadOrders = useCallback(() => {
    setLoading(true);
    setError('');
    setReloadTick((t) => t + 1);
  }, []);

  useEffect(() => {
    if (abortRef.current) abortRef.current.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    adminOperationsApi
      .getAdminOrders(
        { page, size: 20, status, q: query },
        { signal: controller.signal }
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setItems(Array.isArray(res?.data) ? res.data : []);
        if (res?.meta) setMeta(res.meta);
        setError('');
      })
      .catch((err) => {
        if (!isCancellation(err) && !controller.signal.aborted) {
          setItems([]);
          setError(getSafeErrorMessage(err, 'Không thể tải danh sách đơn hàng.'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [page, status, query, reloadTick]);

  const handleReset = () => {
    setQueryInput('');
    setQuery('');
    setStatus('ALL');
    setPage(1);
  };
  const hasFilters = Boolean(queryInput.trim()) || status !== 'ALL';

  useEffect(() => {
    return () => {
      detailAbortRef.current?.abort();
    };
  }, []);

  const closeDetail = () => {
    detailAbortRef.current?.abort();
    setDetail(null);
    setDetailError('');
    setDetailLoading(false);
  };

  const openDetail = async (orderId) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;
    setDetailLoading(true);
    setDetailError('');
    setDetail({ order_id: orderId });
    try {
      const res = await adminOperationsApi.getAdminOrderDetail(orderId, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      setDetail(res?.data ?? res);
    } catch (err) {
      if (isCancellation(err) || controller.signal.aborted) return;
      setDetailError(getSafeErrorMessage(err, 'Không thể tải chi tiết đơn hàng.'));
    } finally {
      if (!controller.signal.aborted) {
        setDetailLoading(false);
      }
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-black text-slate-900 tracking-tight">Quản lý Đơn hàng</h1>
          <p className="text-[13px] text-slate-500 mt-0.5">
            Chế độ tra cứu chỉ đọc dành cho vận hành (không thay đổi trực tiếp trạng thái đơn hàng).
          </p>
        </div>
        <button
          type="button"
          onClick={loadOrders}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-200 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Làm mới
        </button>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); setPage(1); setQuery(queryInput.trim()); }}
        className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={queryInput}
            onChange={(e) => setQueryInput(e.target.value)}
            placeholder="Tìm mã đơn, tên shop, mã vận đơn..."
            className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-[13px]"
          />
        </div>
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="px-3 py-2 rounded-xl border border-slate-200 text-[13px] bg-white"
        >
          {ORDER_STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{s === 'ALL' ? 'Mọi trạng thái' : formatOrderStatus(s)}</option>
          ))}
        </select>
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#0A68FF] text-white text-[13px] font-bold hover:bg-blue-700 cursor-pointer">
          Tìm kiếm
        </button>
        {hasFilters && (
          <button type="button" onClick={handleReset} className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[13px] font-semibold cursor-pointer">
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Đặt lại
          </button>
        )}
      </form>

      {error && (
        <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-[13px] text-rose-700">
          <span className="flex items-center gap-2"><AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />{error}</span>
          <button type="button" onClick={loadOrders} className="font-bold underline cursor-pointer">Thử lại</button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <th className="py-3 px-4">Mã đơn</th>
                <th className="py-3 px-4">Cửa hàng</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Thanh toán</th>
                <th className="py-3 px-4">Vận chuyển</th>
                <th className="py-3 px-4 text-right">Tổng tiền</th>
                <th className="py-3 px-4 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {loading ? (
                <tr><td colSpan={7} className="py-10 text-center text-slate-400">Đang tải đơn hàng...</td></tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400">
                    <ShoppingBag className="w-7 h-7 mx-auto mb-2 text-slate-300" aria-hidden="true" />
                    <p className="m-0">Không có đơn hàng phù hợp.</p>
                    {hasFilters && (
                      <button
                        type="button"
                        onClick={handleReset}
                        className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[12px] font-semibold cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        Đặt lại bộ lọc
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((o) => (
                  <tr key={o.order_id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">{o.order_number || o.order_id}</td>
                    <td className="py-3 px-4 text-slate-700">{o.shop_name || '—'}</td>
                    <td className="py-3 px-4"><span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700">{formatOrderStatus(o.status)}</span></td>
                    <td className="py-3 px-4 text-[12px] text-slate-600">{o.payment?.method || '—'} · {formatPaymentStatus(o.payment?.status)}</td>
                    <td className="py-3 px-4 text-[12px] text-slate-600">{formatShipmentStatus(o.shipment?.status || 'NOT_CREATED')} {o.shipment?.tracking_code ? `(${o.shipment.tracking_code})` : ''}</td>
                    <td className="py-3 px-4 text-right tabular-nums">
                      <div className="font-bold text-slate-900">{formatVnd(o.grand_total)}</div>
                      {(() => {
                        const gross = parseOptionalFiniteNumber(o.gross_shipping_fee ?? o.shipping_fee);
                        const net = parseOptionalFiniteNumber(o.net_shipping_fee);
                        const effective = net !== null ? net : gross;
                        if (effective === null) return null;
                        return (
                          <div className="text-[11px] text-slate-500">
                            Ship:{' '}
                            <span className={effective === 0 ? 'text-emerald-600 font-semibold' : ''}>
                              {effective === 0 ? 'Miễn phí' : formatVnd(effective)}
                            </span>
                          </div>
                        );
                      })()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button type="button" onClick={() => openDetail(o.order_id)} className="text-[12px] font-bold text-[#0A68FF] hover:underline cursor-pointer">
                        Xem
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-500">
          <span>Tổng: <strong>{(meta.total || 0).toLocaleString('vi-VN')}</strong> đơn hàng</span>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="Trang trước" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronLeft className="w-4 h-4" aria-hidden="true" /></button>
            <span>Trang {meta.page || page} / {meta.total_pages || 1}</span>
            <button type="button" aria-label="Trang sau" disabled={page >= (meta.total_pages || 1) || loading} onClick={() => setPage((p) => p + 1)} className="p-1.5 rounded-lg border border-slate-200 disabled:opacity-40 cursor-pointer"><ChevronRight className="w-4 h-4" aria-hidden="true" /></button>
          </div>
        </div>
      </div>

      <Modal
        isOpen={Boolean(detail)}
        onClose={closeDetail}
        title={`Chi tiết đơn hàng ${detail?.order_number || detail?.order_id || ''}`}
        size="lg"
      >
        {detailLoading ? (
          <div className="py-8 text-center text-slate-400">Đang tải chi tiết...</div>
        ) : detailError ? (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-[13px] text-rose-700 flex items-center justify-between gap-3">
            <span>{detailError}</span>
            <button
              type="button"
              onClick={() => openDetail(detail.order_id)}
              className="font-bold underline cursor-pointer shrink-0"
            >
              Thử lại
            </button>
          </div>
        ) : detail ? (
          <div className="space-y-4 text-[13px]">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl">
              <div><span className="text-slate-500">Trạng thái:</span> <strong>{formatOrderStatus(detail.status)}</strong></div>
              <div><span className="text-slate-500">Tổng tiền:</span> <strong>{formatVnd(detail.amounts?.grand_total ?? detail.grand_total)}</strong></div>
              <div><span className="text-slate-500">Thanh toán:</span> <strong>{detail.payment?.method || '—'} · {formatPaymentStatus(detail.payment?.status)}</strong></div>
              <div>
                <span className="text-slate-500">Vận chuyển:</span>{' '}
                <strong>
                  {detail.shipment?.carrier ? `${detail.shipment.carrier} · ` : ''}
                  {formatShipmentStatus(detail.shipment?.status || 'NOT_CREATED')} {detail.shipment?.tracking_code || ''}
                </strong>
              </div>
              {(detail.checkout_group_id || detail.checkoutGroupId) && (
                <div className="sm:col-span-2 text-[12px] text-slate-600">
                  <span>Nhóm checkout: </span>
                  <span className="font-mono">{detail.checkout_group_id || detail.checkoutGroupId}</span>
                </div>
              )}
              {detail.shipment?.create_error && (
                <div className="sm:col-span-2 text-[12px] text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                  Lỗi tạo vận đơn: <strong>{lookupBusinessError(String(detail.shipment.create_error).split(':')[0].trim())?.message || 'Cần kiểm tra lại thông tin đóng gói hoặc nhà vận chuyển.'}</strong>
                </div>
              )}
            </div>

            {detail.address_snapshot && (
              <div className="p-3 rounded-xl border border-slate-100 space-y-1">
                <div className="font-bold text-slate-700">Địa chỉ giao hàng</div>
                <div className="text-slate-700">
                  {detail.address_snapshot.recipient_masked || detail.address_snapshot.recipient || '—'}
                  {detail.address_snapshot.phone_masked ? ` · ${detail.address_snapshot.phone_masked}` : ''}
                </div>
                <div className="text-slate-500 text-[12px]">
                  {[
                    detail.address_snapshot.line1,
                    detail.address_snapshot.ward_name || detail.address_snapshot.ward_code,
                    detail.address_snapshot.province_name || detail.address_snapshot.province_code,
                  ]
                    .filter(Boolean)
                    .join(', ') || '—'}
                </div>
              </div>
            )}

            {detail.amounts && (() => {
              const shippingFee = parseOptionalFiniteNumber(
                detail.amounts.gross_shipping_fee ?? detail.amounts.shipping_fee
              );
              const freeshipDiscount = parseOptionalFiniteNumber(detail.amounts.freeship_discount);
              const explicitNetShipping = parseOptionalFiniteNumber(detail.amounts.net_shipping_fee);
              const netShippingFee =
                explicitNetShipping !== null
                  ? explicitNetShipping
                  : shippingFee !== null
                    ? Math.max(0, shippingFee - (freeshipDiscount ?? 0))
                    : null;
              const shopDiscount = parseOptionalFiniteNumber(detail.amounts.shop_discount);
              const platformDiscount = parseOptionalFiniteNumber(detail.amounts.platform_discount);
              const goodsDiscount = parseOptionalFiniteNumber(detail.amounts.goods_discount);
              const discount = parseOptionalFiniteNumber(detail.amounts.discount);
              const tax = parseOptionalFiniteNumber(detail.amounts.tax);
              const absorbed = parseOptionalFiniteNumber(detail.amounts.absorbed_amount);
              const hasFreeship = freeshipDiscount !== null && freeshipDiscount > 0;
              return (
                <div className="p-3 rounded-xl border border-slate-100 space-y-1.5">
                  <div className="font-bold text-slate-700">Chi tiết thanh toán</div>
                  <div className="flex justify-between text-slate-600"><span>Tạm tính</span><span className="tabular-nums">{formatVnd(detail.amounts.subtotal)}</span></div>
                  <div className="flex justify-between text-slate-600">
                    <span>{hasFreeship ? 'Phí vận chuyển (gốc)' : 'Phí vận chuyển'}</span>
                    <span className={`tabular-nums ${
                      !hasFreeship && netShippingFee === 0 ? 'text-emerald-600 font-semibold' : ''
                    }`}>
                      {!hasFreeship && netShippingFee === 0 ? 'Miễn phí' : formatVnd(shippingFee)}
                    </span>
                  </div>
                  {hasFreeship && (
                    <>
                      <div className="flex justify-between text-emerald-700"><span>Hỗ trợ vận chuyển (Freeship)</span><span className="tabular-nums">-{formatVnd(freeshipDiscount)}</span></div>
                      {netShippingFee !== null && (
                        <div className="flex justify-between text-slate-600">
                          <span>Phí vận chuyển thực trả</span>
                          <span className={`tabular-nums font-semibold ${netShippingFee === 0 ? 'text-emerald-600' : 'text-slate-900'}`}>
                            {netShippingFee === 0 ? 'Miễn phí' : formatVnd(netShippingFee)}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                  {(shopDiscount !== null && shopDiscount > 0) || (platformDiscount !== null && platformDiscount > 0) ? (
                    <>
                      {shopDiscount !== null && shopDiscount > 0 && (
                        <div className="flex justify-between text-emerald-700"><span>Voucher cửa hàng</span><span className="tabular-nums">-{formatVnd(shopDiscount)}</span></div>
                      )}
                      {platformDiscount !== null && platformDiscount > 0 && (
                        <div className="flex justify-between text-emerald-700"><span>Voucher toàn sàn</span><span className="tabular-nums">-{formatVnd(platformDiscount)}</span></div>
                      )}
                    </>
                  ) : goodsDiscount !== null && goodsDiscount > 0 ? (
                    <div className="flex justify-between text-emerald-700"><span>Giảm giá hàng hóa</span><span className="tabular-nums">-{formatVnd(goodsDiscount)}</span></div>
                  ) : discount !== null && discount > 0 && (
                    <div className="flex justify-between text-emerald-700"><span>Giảm giá</span><span className="tabular-nums">-{formatVnd(discount)}</span></div>
                  )}
                  {tax !== null && (
                    <div className="flex justify-between text-slate-500 text-[12px]"><span>Thuế GTGT (đã bao gồm)</span><span className="tabular-nums">{formatVnd(tax)}</span></div>
                  )}
                  {absorbed !== null && absorbed > 0 && (
                    <div className="flex justify-between text-amber-700 text-[12px]"><span>Phần chênh lệch voucher (sàn chịu)</span><span className="tabular-nums">{formatVnd(absorbed)}</span></div>
                  )}
                  <div className="flex justify-between font-bold text-slate-900 border-t border-slate-100 pt-1.5"><span>Tổng cộng</span><span className="tabular-nums">{formatVnd(detail.amounts.grand_total)}</span></div>
                </div>
              );
            })()}

            {Array.isArray(detail.applied_vouchers) && detail.applied_vouchers.length > 0 && (
              <div className="p-3 rounded-xl border border-slate-100 space-y-1.5">
                <div className="font-bold text-slate-700">Mã giảm giá đã áp dụng</div>
                {detail.applied_vouchers.map((v, idx) => (
                  <div key={`${v.code || idx}-${idx}`} className="flex justify-between text-[12px] text-slate-700">
                    <span>{v.code || '—'}</span>
                    <span className="font-semibold text-emerald-700 tabular-nums">-{formatVnd(v.discount_amount)}</span>
                  </div>
                ))}
              </div>
            )}

            {Array.isArray(detail.items) && detail.items.length > 0 && (
              <div className="space-y-2">
                <div className="font-bold text-slate-700">Sản phẩm ({detail.items.length})</div>
                {detail.items.map((it) => (
                  <div key={it.order_item_id} className="flex justify-between p-2 rounded-lg border border-slate-100">
                    <span>{it.title_snapshot} × {it.quantity}</span>
                    <span className="font-semibold tabular-nums">{formatVnd(it.line_total)}</span>
                  </div>
                ))}
              </div>
            )}

            {Array.isArray(detail.timeline) && detail.timeline.length > 0 && (
              <div className="p-3 rounded-xl border border-slate-100 space-y-1.5">
                <div className="font-bold text-slate-700">Lịch sử trạng thái</div>
                {detail.timeline.map((ev, idx) => (
                  <div key={`${ev.status || idx}-${ev.occurred_at || idx}`} className="flex justify-between text-[12px] text-slate-600">
                    <span className="font-semibold text-slate-800">{formatOrderStatus(ev.status)}</span>
                    <span className="tabular-nums">{ev.occurred_at ? new Date(ev.occurred_at).toLocaleString('vi-VN') : '—'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
