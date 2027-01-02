import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Image } from 'expo-image';
import { AppState, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Clock,
  CreditCard,
  ExternalLink,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react-native';
import { Badge, Button, ErrorState, LoadingState } from '../../src/components/ui';
import { ORDERS_PENDING_COUNT_KEY } from '../../src/features/orders/hooks/useOrders';
import { orderApi } from '../../src/features/orders/services/order.api';
import { sanitizeVnpayGatewayUrl } from '../../src/features/orders/services/order-mapper';
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { formatCurrencyVnd } from '../../src/lib/format';
import { appStorage, STORAGE_KEYS } from '../../src/lib/storage';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

const normalizePaymentId = (raw) => {
  const value = String(raw || '').trim();
  if (/^[0-9a-fA-F]{32}$/.test(value)) {
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }
  return value;
};

const formatSeconds = (sec) => {
  const safe = Math.max(0, Math.floor(sec));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
};

export default function VnpayPaymentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const paymentId = normalizePaymentId(
    typeof params.paymentId === 'string'
      ? params.paymentId
      : typeof params.payment_id === 'string'
        ? params.payment_id
        : ''
  );
  const checkoutGroupId =
    typeof params.checkoutGroupId === 'string' ? params.checkoutGroupId : '';
  const orderId = typeof params.orderId === 'string' ? params.orderId : '';
  const orderNumber = typeof params.orderNumber === 'string' ? params.orderNumber : '';
  const parsedFallbackAmount =
    typeof params.amount === 'string' && params.amount.trim() !== '' && Number.isFinite(Number(params.amount)) && Number(params.amount) > 0
      ? Number(params.amount)
      : null;
  const initialOrders = (() => {
    if (typeof params.ordersJson !== 'string' || !params.ordersJson.trim()) return [];
    try {
      const parsed = JSON.parse(params.ordersJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();
  const initialPaymentUrl = typeof params.paymentUrl === 'string' ? params.paymentUrl : '';
  const initialQrPayload = typeof params.qrPayload === 'string' ? params.qrPayload : '';
  const initialExpiresAt = typeof params.expiresAt === 'string' ? params.expiresAt : '';

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [browserError, setBrowserError] = useState('');
  const [copiedQr, setCopiedQr] = useState(false);
  const copiedQrTimerRef = useRef(null);
  const navigatedRef = useRef(false);
  const pollAttemptsRef = useRef(0);

  useEffect(
    () => () => {
      if (copiedQrTimerRef.current) {
        clearTimeout(copiedQrTimerRef.current);
      }
    },
    []
  );

  const {
    data: payment,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['payment', 'status', userScopeKey, paymentId],
    queryFn: ({ signal }) => {
      pollAttemptsRef.current += 1;
      return orderApi.getPaymentStatus(paymentId, { signal });
    },
    enabled: Boolean(paymentId),
    refetchInterval: (query) => {
      if (query.state.status === 'error') return false;
      const st = query.state.data?.status;
      if (st && st !== 'PENDING') return false;
      const exp = query.state.data?.expiresAt || initialExpiresAt;
      const expMs = exp ? new Date(exp).getTime() : 0;
      if (Number.isFinite(expMs) && expMs > 0 && expMs <= Date.now()) {
        return false;
      }
      if (pollAttemptsRef.current > 180) return false;
      if (pollAttemptsRef.current <= 6) return 2500;
      if (pollAttemptsRef.current <= 24) return 5000;
      return 10000;
    },
  });

  const effectiveExpiresAt = payment?.expiresAt || initialExpiresAt || null;
  const parsedExpiresMs = effectiveExpiresAt ? new Date(effectiveExpiresAt).getTime() : 0;
  const expiresMs = Number.isFinite(parsedExpiresMs) ? parsedExpiresMs : 0;
  const remainingSeconds = expiresMs > 0 ? Math.max(0, Math.floor((expiresMs - nowMs) / 1000)) : 0;
  const isLocallyExpired = expiresMs > 0 && remainingSeconds <= 0;
  const isTerminalState =
    Boolean(payment?.status && payment.status !== 'PENDING') || isLocallyExpired;

  useEffect(() => {
    if (isTerminalState) return undefined;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isTerminalState]);

  // Tự động chuyển sang màn Payment Result & xóa VNPAY khỏi Back Stack (SPEC-01 #9)
  useEffect(() => {
    if (navigatedRef.current) return;
    if (!payment?.status || payment.status === 'PENDING') return;
    navigatedRef.current = true;
    appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
    queryClient.invalidateQueries({ queryKey: ['orders'] });
    queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
    const mergedOrders =
      Array.isArray(payment.orders) && payment.orders.length > 0
        ? payment.orders
            .map((o) => {
              const id = String(o?.order_id || o?.orderId || o?.id || '').trim();
              if (!id) return null;
              return {
                id,
                label: String(o?.order_number || o?.orderNumber || id.slice(0, 8)),
              };
            })
            .filter(Boolean)
        : initialOrders;
    router.replace({
      pathname: '/payment/result',
      params: {
        status: payment.status,
        method: 'VNPAY',
        orderId: payment.orderId || orderId,
        orderNumber: payment.orderNumber || orderNumber,
        ...(mergedOrders.length > 1 ? { ordersJson: JSON.stringify(mergedOrders) } : {}),
        paymentId: payment.paymentId || paymentId,
        amount: String(
          Number(payment.amount) > 0 ? Number(payment.amount) : parsedFallbackAmount || 0
        ),
        ref: payment.providerRefMasked || '',
      },
    });
  }, [payment, orderId, orderNumber, paymentId, parsedFallbackAmount, initialOrders, router, queryClient]);

  const mockConfirmMutation = useMutation({
    mutationFn: () => orderApi.confirmMockPaymentSuccess(paymentId),
    onSuccess: () => {
      refetch();
    },
  });

  // Khớp Web PR #173: chỉ chấp nhận số tiền authoritative > 0 từ GET /payments/{id} hoặc payment_next_action.amount
  const serverAmount =
    payment?.amount !== undefined &&
    payment?.amount !== null &&
    Number.isFinite(Number(payment.amount)) &&
    Number(payment.amount) > 0
      ? Number(payment.amount)
      : null;
  const authoritativeAmount = serverAmount !== null ? serverAmount : parsedFallbackAmount;
  const displayOrders = (() => {
    const rawList =
      Array.isArray(payment?.orders) && payment.orders.length > 0
        ? payment.orders
        : initialOrders;
    const seen = new Set();
    const result = [];
    for (const item of rawList) {
      const id = String(item?.order_id || item?.orderId || item?.id || '').trim();
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const parsedItemAmt =
        item?.amount !== undefined && item?.amount !== null && Number.isFinite(Number(item.amount))
          ? Number(item.amount)
          : null;
      const rawLabel = String(
        item?.order_number || item?.orderNumber || item?.label || ''
      ).trim();
      const safeLabel =
        rawLabel && !/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(rawLabel)
          ? rawLabel
          : `Đơn hàng ${result.length + 1}`;
      result.push({
        id,
        label: safeLabel,
        amount: parsedItemAmt,
      });
    }
    return result;
  })();
  const effectiveQrPayload = payment?.qrPayload || initialQrPayload || '';
  const isImageQrPayload = /^data:image\/|^https:\/\/.+\.(png|jpg|jpeg|svg|webp)(\?|$)/i.test(
    String(effectiveQrPayload).trim()
  );
  const effectivePaymentUrl =
    sanitizeVnpayGatewayUrl(payment?.paymentUrl) ||
    sanitizeVnpayGatewayUrl(initialPaymentUrl) ||
    (!isImageQrPayload ? sanitizeVnpayGatewayUrl(effectiveQrPayload) : '');
  const isServerTerminal = Boolean(payment?.status && payment.status !== 'PENDING');

  useEffect(() => {
    if (isServerTerminal || !paymentId) return undefined;
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        pollAttemptsRef.current = 0;
        refetch();
      }
    });
    return () => sub.remove();
  }, [isServerTerminal, paymentId, refetch]);

  const handleOpenVnpayGateway = async () => {
    setBrowserError('');
    if (!effectivePaymentUrl) {
      setBrowserError('Đường dẫn cổng VNPAY chưa sẵn sàng hoặc không hợp lệ (yêu cầu HTTPS). Bạn có thể bấm "Kiểm tra trạng thái thanh toán".');
      return;
    }
    try {
      if (Platform.OS === 'web') {
        if (typeof window !== 'undefined' && typeof window.open === 'function') {
          window.open(effectivePaymentUrl, '_blank', 'noopener,noreferrer');
        } else {
          await Linking.openURL(effectivePaymentUrl);
        }
      } else {
        const returnUrl = Linking.createURL('payment/vnpay-return');
        await WebBrowser.openAuthSessionAsync(effectivePaymentUrl, returnUrl);
      }
      // Luôn xác minh trạng thái giao dịch thật từ BE (GET /payments/{paymentId}), không tin query param deep link
      pollAttemptsRef.current = 0;
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
      refetch();
    } catch (err) {
      setBrowserError(getSafeErrorMessage(err, 'Không thể mở trình duyệt thanh toán VNPAY.'));
    }
  };

  const handleClosePending = () => {
    router.replace({
      pathname: '/payment/result',
      params: {
        status: 'PENDING',
        method: 'VNPAY',
        ...(checkoutGroupId || payment?.checkoutGroupId
          ? { checkoutGroupId: String(checkoutGroupId || payment?.checkoutGroupId || '') }
          : {}),
        orderId: payment?.orderId || orderId,
        orderNumber: payment?.orderNumber || orderNumber,
        ...(displayOrders.length > 1
          ? { ordersJson: JSON.stringify(displayOrders.map((o) => ({ id: o.id, label: o.label }))) }
          : {}),
        paymentId,
        amount: authoritativeAmount !== null ? String(authoritativeAmount) : '',
      },
    });
  };

  const handleBackToOrder = () => {
    const resolvedOrderId = payment?.orderId || orderId;
    if (resolvedOrderId) {
      router.replace(`/account/order/${resolvedOrderId}`);
      return;
    }
    router.replace('/(tabs)/orders');
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-4">
        <View className="flex-row items-center gap-2">
          <CreditCard size={19} color="#0068A0" />
          <Text className="text-base font-bold text-taca-text-main">
            Thanh toán VNPAY
          </Text>
        </View>
        <Pressable
          onPress={handleClosePending}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Đóng màn thanh toán"
          className="h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
        >
          <X size={19} color="#475569" />
        </Pressable>
      </View>

      {!paymentId ? (
        <ErrorState
          title="Không tìm thấy phiên thanh toán"
          message="Thiếu mã giao dịch VNPAY hợp lệ. Vui lòng kiểm tra lại trong mục Đơn hàng của tôi."
          retryLabel="Xem đơn hàng"
          onRetry={handleBackToOrder}
        />
      ) : isLoading ? (
        <LoadingState message="Đang khởi tạo phiên thanh toán VNPAY..." />
      ) : isError ? (
        <ErrorState
          title="Không thể kết nối cổng thanh toán"
          message={getSafeErrorMessage(
            error,
            'Chưa thể kiểm tra trạng thái giao dịch VNPAY từ máy chủ. Vui lòng thử lại.'
          )}
          onRetry={refetch}
        />
      ) : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32 }}>
          <View className="items-center rounded-card border border-taca-border bg-white p-5">
            <Badge label="Cổng thanh toán VNPAY" variant="info" />
            <Text className="mt-3 text-xs text-taca-text-muted">
              {displayOrders.length > 1
                ? `Tổng thanh toán (${displayOrders.length} đơn con)`
                : 'Số tiền cần thanh toán'}
            </Text>
            <Text className="mt-1 text-2xl font-bold text-taca-sale">
              {authoritativeAmount !== null
                ? formatCurrencyVnd(authoritativeAmount)
                : isFetching
                  ? 'Đang cập nhật...'
                  : 'Chưa xác định'}
            </Text>

            {displayOrders.length > 1 ? (
              <View className="mt-3 w-full gap-1.5 rounded-control border border-slate-100 bg-taca-surface p-2.5">
                <Text className="text-[11px] font-semibold text-taca-text-muted">
                  Giao dịch gộp thanh toán cho các đơn hàng:
                </Text>
                {displayOrders.map((ord) => (
                  <View key={ord.id} className="flex-row items-center justify-between">
                    <Text className="text-xs font-semibold text-taca-text-main">
                      #{ord.label}
                    </Text>
                    {ord.amount !== null ? (
                      <Text className="text-xs font-semibold text-taca-text-main">
                        {formatCurrencyVnd(ord.amount)}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ) : null}

            {expiresMs > 0 ? (
              <View className={`mt-3 flex-row items-center gap-1.5 rounded-pill px-3 py-1 ${isLocallyExpired ? 'bg-rose-50' : 'bg-amber-50'}`}>
                <Clock size={13} color={isLocallyExpired ? '#E11D48' : '#D97706'} />
                <Text className={`text-xs font-bold ${isLocallyExpired ? 'text-rose-700' : 'text-amber-700'}`}>
                  {isLocallyExpired
                    ? 'Mã thanh toán đã hết hạn'
                    : `Hết hạn sau ${formatSeconds(remainingSeconds)}`}
                </Text>
              </View>
            ) : null}

            <View className="mt-4 flex-row items-center gap-1.5">
              <ShieldCheck size={15} color="#10A048" />
              <Text className="text-xs text-taca-text-muted">
                Trạng thái được xác nhận tự động qua máy chủ Taca
              </Text>
            </View>
          </View>

          {browserError ? (
            <View className="flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
              <AlertCircle size={17} color="#E11D48" />
              <Text className="flex-1 text-xs leading-5 text-taca-sale">
                {browserError}
              </Text>
            </View>
          ) : null}

          <View className="gap-3">
            {effectivePaymentUrl && authoritativeAmount !== null && !isLocallyExpired ? (
              <Button
                title="Mở cổng thanh toán VNPAY"
                icon={<ExternalLink size={16} color="#FFFFFF" />}
                onPress={handleOpenVnpayGateway}
              />
            ) : effectivePaymentUrl && authoritativeAmount === null && !isLocallyExpired ? (
              <View className="rounded-card border border-amber-200 bg-amber-50 p-3">
                <Text className="text-xs leading-5 text-amber-800">
                  Đang đồng bộ số tiền giao dịch hợp lệ từ máy chủ. Vui lòng bấm &quot;Kiểm tra trạng thái thanh toán&quot; trước khi mở cổng VNPAY.
                </Text>
              </View>
            ) : isLocallyExpired ? (
              <View className="rounded-card border border-rose-200 bg-rose-50 p-3">
                <Text className="text-xs leading-5 text-rose-700">
                  Phiên thanh toán VNPAY đã hết hạn hiệu lực. Vui lòng quay lại chi tiết đơn hàng để hủy đơn và đặt lại nếu cần.
                </Text>
              </View>
            ) : effectiveQrPayload && authoritativeAmount !== null ? (
              <View className="gap-2.5 rounded-card border border-taca-buyer-border bg-taca-buyer-light p-3.5">
                <Text className="text-xs font-semibold leading-5 text-taca-buyer">
                  Mã thanh toán VNPAY QR đã sẵn sàng
                </Text>
                {isImageQrPayload ? (
                  <View className="items-center rounded-card bg-white p-3">
                    <Image
                      source={{ uri: effectiveQrPayload }}
                      style={{ width: 192, height: 192 }}
                      contentFit="contain"
                      accessibilityLabel="Mã QR thanh toán VNPAY"
                    />
                  </View>
                ) : (
                  <Text className="text-xs leading-5 text-slate-700" numberOfLines={2}>
                    {effectiveQrPayload}
                  </Text>
                )}
                <Button
                  title={copiedQr ? 'Đã sao chép mã QR thanh toán' : 'Sao chép mã QR thanh toán'}
                  size="sm"
                  variant="outline"
                  onPress={async () => {
                    await Clipboard.setStringAsync(effectiveQrPayload).catch(() => {});
                    setCopiedQr(true);
                    if (copiedQrTimerRef.current) clearTimeout(copiedQrTimerRef.current);
                    copiedQrTimerRef.current = setTimeout(() => setCopiedQr(false), 2000);
                  }}
                />
              </View>
            ) : (
              <View className="rounded-card border border-amber-200 bg-amber-50 p-3.5">
                <Text className="text-xs font-semibold leading-5 text-amber-900">
                  Liên kết cổng VNPAY của phiên cũ không thể mở lại sau khi đóng.
                </Text>
                <Text className="mt-1 text-xs leading-5 text-amber-800">
                  Nếu bạn đã chuyển khoản xong, hãy bấm &quot;Kiểm tra trạng thái thanh toán&quot;. Nếu chưa thanh toán, vui lòng quay lại chi tiết đơn hàng để hủy và đặt lại.
                </Text>
              </View>
            )}

            <Button
              title={isFetching ? 'Đang kiểm tra trạng thái...' : 'Kiểm tra trạng thái thanh toán'}
              variant="outline"
              loading={isFetching}
              disabled={isFetching}
              icon={<RefreshCw size={15} color="#0068A0" />}
              textClassName="text-taca-buyer"
              onPress={() => {
                pollAttemptsRef.current = 0;
                refetch();
              }}
            />

            {!effectivePaymentUrl || isLocallyExpired ? (
              <Button
                title="Quay lại chi tiết đơn hàng"
                variant="secondary"
                onPress={handleBackToOrder}
              />
            ) : null}

            {isMockMode() && !isLocallyExpired ? (
              <Button
                title="Giả lập thanh toán thành công (Mock Mode)"
                variant="secondary"
                loading={mockConfirmMutation.isPending}
                onPress={() => mockConfirmMutation.mutate()}
              />
            ) : null}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
