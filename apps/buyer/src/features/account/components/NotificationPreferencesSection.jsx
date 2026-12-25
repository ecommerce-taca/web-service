import { useCallback, useEffect, useState } from 'react';
import { Bell, Lock, RefreshCw } from 'lucide-react';
import { Button, useToast } from '@taca/ui-components';
import {
  hydrateNotificationPreferences,
  notificationApi,
} from '../../../../../../shared/utils/notification.api';
import { getSafeErrorMessage } from '../../../../../../shared/utils/error-normalizer';

const CATEGORY_LABELS = {
  ORDER: 'Đơn hàng',
  PAYMENT: 'Thanh toán',
  SHIPMENT: 'Vận chuyển',
  REVIEW: 'Đánh giá sản phẩm',
  CONVERSATION: 'Tin nhắn & Trò chuyện',
  SHOP: 'Gian hàng',
  SECURITY: 'Bảo mật tài khoản',
  MARKETING: 'Khuyến mãi & Ưu đãi',
};

const CHANNEL_LABELS = {
  EMAIL: 'Email',
  IN_APP: 'Thông báo trong ứng dụng',
};

const NotificationPreferencesSection = () => {
  const { showToast } = useToast();
  const [preferences, setPreferences] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatingKey, setUpdatingKey] = useState('');

  const fetchPreferences = useCallback(async () => {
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
    fetchPreferences();
  }, [fetchPreferences]);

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
      showToast('Đã cập nhật cài đặt thông báo.', 'success');
    } catch (err) {
      showToast(
        getSafeErrorMessage(err, 'Không thể cập nhật cài đặt thông báo. Vui lòng thử lại.'),
        'error'
      );
    } finally {
      setUpdatingKey('');
    }
  };

  return (
    <section className="max-w-[600px]">
      <div className="flex items-start gap-2.5 mb-4">
        <Bell className="w-5 h-5 text-taca-primary shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <h2 className="text-[16px] font-bold text-taca-text-main m-0">Cài đặt thông báo</h2>
          <p className="text-[13px] text-taca-text-muted mt-1 mb-0">
            Tùy chỉnh các loại thông báo bạn muốn nhận qua Email và trên ứng dụng Taca.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-14 rounded-xl bg-slate-100 animate-pulse border border-slate-200/70"
            />
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[13px] text-rose-700 m-0">{error}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={fetchPreferences}
            className="!py-1.5 !px-3 text-[13px] !rounded-lg shrink-0 inline-flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Thử lại</span>
          </Button>
        </div>
      ) : preferences.length === 0 ? (
        <div className="text-center py-6 text-[13px] text-taca-text-muted bg-gray-50 rounded-xl border border-dashed border-gray-200">
          Chưa có cấu hình thông báo nào để tùy chỉnh.
        </div>
      ) : (
        <div className="divide-y divide-taca-border border border-taca-border rounded-xl bg-white overflow-hidden">
          {preferences.map((pref) => {
            const key = `${pref.category}:${pref.channel}`;
            const enabled = pref.status === 'ENABLED';
            const isUpdating = updatingKey === key;
            const categoryLabel = CATEGORY_LABELS[pref.category] || pref.category;
            const channelLabel = CHANNEL_LABELS[pref.channel] || pref.channel;

            return (
              <div
                key={key}
                className="px-4 py-3.5 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[14px] font-semibold text-taca-text-main">
                      {categoryLabel}
                    </span>
                    {pref.locked && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px] font-medium"
                        title="Thông báo bắt buộc không thể tắt"
                      >
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        Bắt buộc
                      </span>
                    )}
                  </div>
                  <p className="text-[12px] text-taca-text-muted m-0 mt-0.5">
                    Kênh: {channelLabel}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={`${categoryLabel} qua ${channelLabel}`}
                  disabled={Boolean(pref.locked) || isUpdating}
                  onClick={() => handleToggle(pref)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                    enabled ? 'bg-taca-primary' : 'bg-slate-300'
                  } ${
                    pref.locked || isUpdating
                      ? 'opacity-50 cursor-not-allowed'
                      : 'cursor-pointer'
                  }`}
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
    </section>
  );
};

export default NotificationPreferencesSection;
