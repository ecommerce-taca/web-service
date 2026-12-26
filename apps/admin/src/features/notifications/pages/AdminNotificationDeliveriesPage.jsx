import { useState, useEffect, useCallback, useRef } from 'react';
import { Bell, RefreshCw, Search } from 'lucide-react';
import { AlertBanner, Button, EmptyState } from '@taca/ui-components';
import AdminPageGuide from '../../../components/common/AdminPageGuide';
import { notificationApi } from '../../../../../../shared/utils/notification.api';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const STATUS_META = {
  SENT: { label: 'Đã gửi thành công', cls: 'bg-emerald-100 text-emerald-700' },
  QUEUED: { label: 'Đang chờ gửi', cls: 'bg-slate-100 text-slate-700' },
  PROCESSING: { label: 'Đang gửi', cls: 'bg-blue-100 text-blue-700' },
  FAILED: { label: 'Gửi thất bại', cls: 'bg-rose-100 text-rose-700' },
  SKIPPED: { label: 'Đã bỏ qua', cls: 'bg-amber-100 text-amber-800' },
  EXPIRED: { label: 'Đã hết hạn', cls: 'bg-slate-200 text-slate-600' },
};

const CHANNEL_LABELS = {
  EMAIL: 'Email',
  IN_APP: 'Trong ứng dụng',
};

const TEMPLATE_LABELS = {
  'order-created-v1': 'Đơn hàng mới tạo',
  'order-confirmed-v1': 'Xác nhận đơn hàng',
  'order-success-v1': 'Đơn hàng thành công',
  'order-paid-v1': 'Đơn hàng đã thanh toán',
  'order-cancelled-v1': 'Hủy đơn hàng',
  'payment-succeeded-v1': 'Thanh toán thành công',
  'payment-received-v1': 'Đã nhận thanh toán',
  'payment-result-v1': 'Kết quả thanh toán',
  'payment-failed-v1': 'Thanh toán thất bại',
  'refund-succeeded-v1': 'Hoàn tiền thành công',
  'invoice-issued-v1': 'Đã phát hành hóa đơn',
  'shipment-shipped-v1': 'Đã bàn giao vận chuyển',
  'shipment-delivered-v1': 'Giao hàng thành công',
  'shipment-failed-v1': 'Giao hàng thất bại',
  'kyc-approved-v1': 'Phê duyệt hồ sơ KYC',
  'kyc-rejected-v1': 'Từ chối / Yêu cầu bổ sung KYC',
  'payout-succeeded-v1': 'Giải ngân cho shop thành công',
  'payout-result-v1': 'Kết quả giải ngân cho shop',
  'payout-failed-v1': 'Giải ngân cho shop thất bại',
  'review-created-v1': 'Đánh giá sản phẩm mới',
  'message-received-v1': 'Tin nhắn mới',
  'signin-alert-v1': 'Cảnh báo đăng nhập mới',
};

const PROVIDER_STATUS_LABELS = {
  delivered: 'Đã giao tới nhà cung cấp',
  sent: 'Đã gửi',
  sending: 'Đang gửi',
  queued: 'Trong hàng đợi',
  temporary_failure: 'Lỗi tạm thời (đang thử lại)',
  failed: 'Thất bại',
  bounced: 'Email bị trả lại',
};

export default function AdminNotificationDeliveriesPage() {
  const [deliveries, setDeliveries] = useState([]);
  const [meta, setMeta] = useState({ page: 1, size: 20, total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [status, setStatus] = useState('ALL');
  const [channel, setChannel] = useState('ALL');
  const [templateInput, setTemplateInput] = useState('');
  const [debouncedTemplate, setDebouncedTemplate] = useState('');
  const [recipientHashInput, setRecipientHashInput] = useState('');
  const [debouncedRecipientHash, setDebouncedRecipientHash] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const requestSeqRef = useRef(0);
  const abortControllerRef = useRef(null);
  const isFetchingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedTemplate(templateInput.trim());
      setDebouncedRecipientHash(recipientHashInput.trim());
    }, 350);
    return () => clearTimeout(timer);
  }, [templateInput, recipientHashInput]);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  const loadDeliveries = useCallback(async ({ allowConcurrent = false } = {}) => {
    if (!allowConcurrent && isFetchingRef.current) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++requestSeqRef.current;
    isFetchingRef.current = true;

    setLoading(true);
    setError('');
    try {
      const res = await notificationApi.getAdminDeliveries({
        page,
        size: 20,
        status,
        channel,
        template: debouncedTemplate || undefined,
        recipient_hash: debouncedRecipientHash || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        signal: controller.signal,
      });
      if (!isMountedRef.current || reqId !== requestSeqRef.current) return;
      setDeliveries(Array.isArray(res?.data) ? res.data : []);
      setMeta(res?.meta || { page, size: 20, total: 0 });
    } catch (err) {
      if (isCancellation(err) || !isMountedRef.current || reqId !== requestSeqRef.current) return;
      setDeliveries([]);
      setError(getSafeErrorMessage(err, 'Không thể tải lịch sử gửi thông báo từ notification-service.'));
    } finally {
      if (reqId === requestSeqRef.current) {
        isFetchingRef.current = false;
        if (isMountedRef.current) {
          setLoading(false);
        }
      }
    }
  }, [page, status, channel, debouncedTemplate, debouncedRecipientHash, fromDate, toDate]);

  const handleRetry = useCallback((e) => {
    e?.stopPropagation?.();
    loadDeliveries();
  }, [loadDeliveries]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadDeliveries({ allowConcurrent: true });
    }, 0);
    return () => {
      clearTimeout(timer);
      abortControllerRef.current?.abort();
    };
  }, [loadDeliveries]);

  return (
    <div className="space-y-5">
      <AdminPageGuide
        title="Giám sát lịch sử gửi thông báo"
        description="Kiểm tra tình trạng gửi email và thông báo trong ứng dụng tới người mua và người bán (thông tin cá nhân người nhận được tự động che giấu để bảo mật)."
      />

      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" onClick={handleRetry} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Làm mới
        </Button>
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center gap-3 text-[13px]">
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-xl bg-white text-slate-800"
        >
          <option value="ALL">Tất cả trạng thái</option>
          <option value="SENT">Đã gửi thành công</option>
          <option value="QUEUED">Đang chờ gửi</option>
          <option value="PROCESSING">Đang gửi</option>
          <option value="FAILED">Gửi thất bại</option>
          <option value="SKIPPED">Đã bỏ qua</option>
          <option value="EXPIRED">Đã hết hạn</option>
        </select>

        <select
          value={channel}
          onChange={(e) => {
            setChannel(e.target.value);
            setPage(1);
          }}
          className="px-3 py-2 border border-slate-300 rounded-xl bg-white text-slate-800"
        >
          <option value="ALL">Tất cả kênh gửi</option>
          <option value="EMAIL">Email</option>
          <option value="IN_APP">Trong ứng dụng</option>
        </select>

        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="text"
            value={templateInput}
            onChange={(e) => {
              setTemplateInput(e.target.value);
              setPage(1);
            }}
            placeholder="Mã mẫu chính xác (VD: order-confirmed-v1)..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-xl text-slate-800"
          />
        </div>

        <input
          type="text"
          value={recipientHashInput}
          onChange={(e) => {
            setRecipientHashInput(e.target.value);
            setPage(1);
          }}
          placeholder="Mã hash người nhận..."
          aria-label="Lọc theo mã hash người nhận"
          className="px-3 py-2 border border-slate-300 rounded-xl text-slate-800 min-w-[160px]"
        />

        <input
          type="date"
          value={fromDate}
          onChange={(e) => {
            setFromDate(e.target.value);
            setPage(1);
          }}
          aria-label="Từ ngày"
          className="px-3 py-2 border border-slate-300 rounded-xl text-slate-800"
        />

        <input
          type="date"
          value={toDate}
          onChange={(e) => {
            setToDate(e.target.value);
            setPage(1);
          }}
          aria-label="Đến ngày"
          className="px-3 py-2 border border-slate-300 rounded-xl text-slate-800"
        />
      </div>

      {error && (
        <AlertBanner
          variant="error"
          title="Lỗi tải danh sách thông báo"
          message={error}
          action={
            <Button type="button" variant="outline" size="sm" onClick={handleRetry} disabled={loading}>
              <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Thử lại
            </Button>
          }
        />
      )}

      {(!error || loading || deliveries.length > 0) && (
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        {loading ? (
          <div className="p-10 text-center text-slate-500 text-sm">Đang tải dữ liệu...</div>
        ) : deliveries.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={Bell}
              title="Chưa có bản ghi gửi thông báo"
              description="Không tìm thấy bản ghi gửi thông báo nào phù hợp với bộ lọc hiện tại."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px]">
                <tr>
                  <th className="py-3 px-4">Loại thông báo</th>
                  <th className="py-3 px-4">Kênh gửi</th>
                  <th className="py-3 px-4">Người nhận</th>
                  <th className="py-3 px-4">Trạng thái</th>
                  <th className="py-3 px-4">Nhà cung cấp</th>
                  <th className="py-3 px-4">Số lần thử</th>
                  <th className="py-3 px-4">Thời gian gửi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deliveries.map((d) => {
                  const st = STATUS_META[d.status] || { label: d.status, cls: 'bg-slate-100 text-slate-700' };
                  const providerStatusKey = String(d.provider_status || '').toLowerCase();
                  return (
                    <tr key={d.notification_id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 font-semibold text-slate-800">
                        {TEMPLATE_LABELS[d.template] || d.template}
                        {d.error_code && (
                          <div className="text-[11px] text-rose-600 mt-0.5">Mã lỗi: {d.error_code}</div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-medium text-slate-700">
                        {CHANNEL_LABELS[d.channel] || d.channel}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{d.recipient_masked || '—'}</td>
                      <td className="py-3 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${st.cls}`}>
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">
                        {PROVIDER_STATUS_LABELS[providerStatusKey] || d.provider_status || '—'}
                      </td>
                      <td className="py-3 px-4 text-slate-700">{d.attempt_count ?? 0}</td>
                      <td className="py-3 px-4 text-slate-500">
                        {d.sent_at
                          ? new Date(d.sent_at).toLocaleString('vi-VN')
                          : d.queued_at
                          ? new Date(d.queued_at).toLocaleString('vi-VN')
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && meta.total > meta.size && (
          <div className="px-4 py-3 border-t border-slate-100 flex items-center justify-between text-[12px] text-slate-600">
            <span>Tổng {meta.total} bản ghi</span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Trước
              </Button>
              <span>Trang {page}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={page * meta.size >= meta.total}
                onClick={() => setPage((p) => p + 1)}
              >
                Sau
              </Button>
            </div>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
