import { useCallback, useEffect, useState } from 'react';
import { Bell, Lock, RefreshCw } from 'lucide-react';
import { Button, useToast } from '@taca/ui-components';
import { notificationApi } from '../../../../../../../shared/utils/notification.api';
import { hydrateNotificationPreferences } from '../../../../../../../shared/utils/notification-helpers';
import { getSafeErrorMessage } from '../../../../../../../shared/utils/error-normalizer';

const CATEGORY_LABELS = {
  ORDER: 'Đơn hàng',
  PAYMENT: 'Thanh toán & Ví',
  SHIPMENT: 'Vận chuyển',
  REVIEW: 'Đánh giá sản phẩm',
  CONVERSATION: 'Tin nhắn khách hàng',
  SHOP: 'Gian hàng & KYC',
  SECURITY: 'Bảo mật tài khoản',
  MARKETING: 'Khuyến mãi & Sự kiện',
};

const CHANNEL_LABELS = {
  IN_APP: 'Trong ứng dụng',
  EMAIL: 'Email',
};

export default function NotificationSettingsTab() {
  const { toast } = useToast();
  const [preferences, setPreferences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingKey, setUpdatingKey] = useState('');

  const loadPreferences = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await notificationApi.getPreferences();
      const raw = response?.data?.preferences || response?.preferences || response?.data || [];
      setPreferences(hydrateNotificationPreferences(Array.isArray(raw) ? raw : []));
    } catch (err) {
      setError(getSafeErrorMessage(err, 'Không thể tải cài đặt thông báo lúc này.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadPreferences();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPreferences]);

  const handleToggle = async (pref) => {
    if (!pref || pref.locked) return;
    const key = `${pref.category}:${pref.channel}`;
    if (updatingKey === key) return;

    const nextStatus = pref.status === 'ENABLED' ? 'DISABLED' : 'ENABLED';
    setUpdatingKey(key);
    try {
      await notificationApi.updatePreference({
        category: pref.category,
        channel: pref.channel,
        status: nextStatus,
      });
      setPreferences((prev) =>
        prev.map((item) =>
          item.category === pref.category && item.channel === pref.channel
            ? { ...item, status: nextStatus }
            : item
        )
      );
      toast?.success?.('Đã cập nhật cài đặt thông báo.');
    } catch (err) {
      toast?.error?.(
        getSafeErrorMessage(err, 'Không thể cập nhật cài đặt thông báo. Vui lòng thử lại.')
      );
    } finally {
      setUpdatingKey('');
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-2xs">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#4F46E5] flex items-center justify-center shrink-0">
          <Bell className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h2 className="text-[16px] font-bold text-slate-900 m-0">Cài đặt nhận thông báo</h2>
          <p className="text-[12px] text-slate-500 mt-1 mb-0">
            Tùy chỉnh các loại thông báo gian hàng muốn nhận qua ứng dụng và Email. Thông báo bảo mật luôn được bật bắt buộc.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          {[1, 2, 3, 4].map((idx) => (
            <div key={idx} className="h-14 rounded-xl bg-slate-100 animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[13px] text-rose-700 m-0">{error}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={loadPreferences}
            className="shrink-0 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {preferences.map((pref) => {
            const key = `${pref.category}:${pref.channel}`;
            const enabled = pref.status === 'ENABLED';
            const isUpdating = updatingKey === key;
            const categoryLabel = CATEGORY_LABELS[pref.category] || pref.category;
            const channelLabel = CHANNEL_LABELS[pref.channel] || pref.channel;

            return (
              <div key={key} className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[13px] font-semibold text-slate-900">{categoryLabel}</span>
                    {pref.locked && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold"
                        title="Thông báo bảo mật bắt buộc"
                      >
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        Bắt buộc
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-slate-500 m-0 mt-0.5">Kênh: {channelLabel}</p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`${categoryLabel} qua ${channelLabel}`}
                  disabled={Boolean(pref.locked) || isUpdating}
                  onClick={() => handleToggle(pref)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    enabled ? 'bg-[#4F46E5]' : 'bg-slate-300'
                  } ${pref.locked || isUpdating ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      enabled ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
