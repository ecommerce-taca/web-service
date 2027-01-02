import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Home,
  Package,
  RefreshCw,
} from 'lucide-react-native';
import { Badge, Button } from '../../src/components/ui';
import { ORDERS_PENDING_COUNT_KEY } from '../../src/features/orders/hooks/useOrders';
import { orderApi } from '../../src/features/orders/services/order.api';
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { formatPriceVnd } from '../../src/lib/format';
import { appStorage, STORAGE_KEYS } from '../../src/lib/storage';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PAYMENT_POLL_ATTEMPTS = 5;
const PAYMENT_POLL_INTERVAL_MS = 3000;
const TERMINAL_PAYMENT_STATUSES = new Set([
  'SUCCESS',
  'PAID',
  'CAPTURED',
  'SUCCEEDED',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'REFUNDED',
  'PARTIALLY_REFUNDED',
  'PENDING_COD',
]);

const normalizePaymentId = (raw) => {
  const value = String(raw || '').trim();
  if (/^[0-9a-fA-F]{32}$/.test(value)) {
    return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20)}`;
  }
  return value;
};

export default function PaymentResultScreen({ forceVerifyFromServer = false } = {}) {
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();

  const paymentIdParam = normalizePaymentId(
    (typeof params.payment_id === 'string' && params.payment_id) ||
      (typeof params.paymentId === 'string' && params.paymentId) ||
      (typeof params.vnp_TxnRef === 'string' && params.vnp_TxnRef) ||
      ''
  );
  const hasRawVnpayParams = Boolean(
    (typeof params.vnp_ResponseCode === 'string' && params.vnp_ResponseCode) ||
      (typeof params.vnp_TxnRef === 'string' && params.vnp_TxnRef)
  );
  const hasVnpayReturnParams = Boolean(paymentIdParam || hasRawVnpayParams);
  const method = String(
    params.method || (hasVnpayReturnParams ? 'VNPAY' : 'COD')
  ).toUpperCase();
  const rawStatusParam =
    typeof params.status === 'string' ? params.status.trim().toUpperCase() : '';
  // Chống giả mạo kết quả thành công qua deep-link taca://payment/result?status=SUCCESS&method=VNPAY:
  // mọi trạng thái VNPAY SUCCESS ở Live mode bắt buộc xác minh lại qua GET /payments/{paymentId}
  const requiresServerVerifyForVnpaySuccess =
    !isMockMode() && method === 'VNPAY' && rawStatusParam === 'SUCCESS';
  // Tuyệt đối không tin tham số `status` trên deep-link trả về từ bên ngoài (taca:// hoặc VNPAY return)
  const hasExplicitStatus =
    !forceVerifyFromServer &&
    !hasRawVnpayParams &&
    !requiresServerVerifyForVnpaySuccess &&
    typeof params.status === 'string' &&
    params.status.trim().length > 0;
  const shouldVerifyPaymentOnMount = Boolean(paymentIdParam) && !hasExplicitStatus;
  const checkoutGroupId =
    typeof params.checkoutGroupId === 'string' ? params.checkoutGroupId : '';

  const status = hasExplicitStatus
    ? rawStatusParam
    : shouldVerifyPaymentOnMount
      ? 'LOADING'
      : checkoutGroupId && !requiresServerVerifyForVnpaySuccess
        ? 'PENDING'
        : 'UNVERIFIABLE';
  const initialOrderId =
    (typeof params.orderId === 'string' && params.orderId) ||
    (typeof params.order_id === 'string' && params.order_id) ||
    '';
  const rawOrderNumber =
    typeof params.orderNumber === 'string' && params.orderNumber.trim()
      ? params.orderNumber.trim()
      : '';
  const initialOrderNumber =
    rawOrderNumber && !UUID_REGEX.test(rawOrderNumber) ? rawOrderNumber : '';
  const initialAmount = Number(params.amount || 0);
  const initialProviderRef = typeof params.ref === 'string' ? params.ref : '';
  const reason = typeof params.reason === 'string' ? params.reason.toUpperCase() : '';
  const initialExpiresAt =
    typeof params.expiresAt === 'string' ? params.expiresAt : '';
  const initialOrders = (() => {
    if (typeof params.ordersJson !== 'string' || !params.ordersJson.trim()) return [];
    try {
      const parsed = JSON.parse(params.ordersJson);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [resolvedStatusOverride, setResolvedStatusOverride] = useState(null);
  const [resolvedPaymentDetails, setResolvedPaymentDetails] = useState(null);
  const [resolvedOrders, setResolvedOrders] = useState(initialOrders);
  const [pollExhausted, setPollExhausted] = useState(false);
  const [verifyRetryToken, setVerifyRetryToken] = useState(0);
  const isMountedRef = useRef(true);

  const orderId = resolvedPaymentDetails?.orderId || initialOrderId;
  const orderNumber = resolvedPaymentDetails?.orderNumber || initialOrderNumber;
  const amount = resolvedPaymentDetails?.amount || initialAmount;
  const providerRef = resolvedPaymentDetails?.providerRef || initialProviderRef;

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  // Khi quay về từ deep-link VNPAY (/payment/vnpay/return hoặc /payment/vnpay-return),
  // hoặc khi người dùng bấm "Kiểm tra lại trạng thái thanh toán" từ màn chờ có paymentIdParam,
  // luôn xác minh trực tiếp qua GET /payments/{paymentId}, KHÔNG tin query param vnp_ResponseCode.
  const shouldRunPaymentVerify = Boolean(
    paymentIdParam && (shouldVerifyPaymentOnMount || verifyRetryToken > 0)
  );
  useEffect(() => {
    if (!shouldRunPaymentVerify || !paymentIdParam) return undefined;

    let cancelled = false;
    let timerId = null;
    let attempts = 0;
    const controller = new AbortController();

    const verifyPaymentStatus = async () => {
      if (isMountedRef.current && !cancelled) {
        setCheckingStatus(true);
        if (attempts === 0) {
          setStatusNotice('');
          setPollExhausted(false);
        }
      }
      try {
        const verified = await orderApi.getPaymentStatus(paymentIdParam, {
          signal: controller.signal,
        });
        if (cancelled || !isMountedRef.current || controller.signal.aborted) return;
        const nextStatus = String(verified?.status || '').toUpperCase() || 'PENDING';
        const rawNum = String(verified?.orderNumber || '').trim();
        setResolvedPaymentDetails({
          orderId: verified?.orderId || '',
          orderNumber: rawNum && !UUID_REGEX.test(rawNum) ? rawNum : '',
          amount: Number(verified?.amount || 0),
          providerRef: verified?.providerRefMasked || '',
        });
        if (Array.isArray(verified?.orders) && verified.orders.length > 0) {
          const seen = new Set();
          const deduped = [];
          for (const item of verified.orders) {
            const oid = String(item?.order_id || item?.orderId || item?.id || '').trim();
            if (!oid || seen.has(oid)) continue;
            seen.add(oid);
            const rawOrdLabel = String(item?.order_number || item?.orderNumber || '').trim();
            deduped.push({
              id: oid,
              label:
                rawOrdLabel && !UUID_REGEX.test(rawOrdLabel)
                  ? rawOrdLabel
                  : `Đơn hàng ${deduped.length + 1}`,
            });
          }
          if (deduped.length > 0) setResolvedOrders(deduped);
        }
        setResolvedStatusOverride(nextStatus);
        setStatusNotice('');
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });

        if (TERMINAL_PAYMENT_STATUSES.has(nextStatus)) {
          appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
        } else if (attempts < MAX_PAYMENT_POLL_ATTEMPTS) {
          attempts += 1;
          timerId = setTimeout(verifyPaymentStatus, PAYMENT_POLL_INTERVAL_MS);
        } else {
          setPollExhausted(true);
        }
      } catch (err) {
        if (cancelled || !isMountedRef.current || controller.signal.aborted) return;
        setResolvedStatusOverride('ERROR');
        setStatusNotice(
          getSafeErrorMessage(
            err,
            'Không thể xác minh trạng thái thanh toán từ máy chủ lúc này. Vui lòng thử lại hoặc kiểm tra trong mục Đơn hàng của tôi.'
          )
        );
      } finally {
        if (isMountedRef.current && !cancelled) {
          setCheckingStatus(false);
        }
      }
    };

    verifyPaymentStatus();

    return () => {
      cancelled = true;
      controller.abort();
      if (timerId) clearTimeout(timerId);
    };
  }, [shouldRunPaymentVerify, paymentIdParam, verifyRetryToken, queryClient]);

  const effectiveStatus = resolvedStatusOverride || status;

  const handleCheckCheckoutStatus = async ({ silent = false, signal } = {}) => {
    if (!checkoutGroupId || checkingStatus) return 'SKIPPED';
    setCheckingStatus(true);
    if (!silent) setStatusNotice('');
    try {
      const data = await orderApi.getCheckoutStatus(checkoutGroupId, { signal });
      if (!isMountedRef.current || signal?.aborted) return 'ABORTED';
      const checkoutStatus = String(data?.status || '').toUpperCase();
      const nextAction = data?.payment_next_action || {};
      const nextPaymentId =
        nextAction.payment_id || data?.orders?.[0]?.payment_id || '';

      if (checkoutStatus === 'FAILED' || checkoutStatus === 'COMPENSATED') {
        appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
        setPollExhausted(false);
        setResolvedStatusOverride('FAILED');
        setStatusNotice(
          'Đơn hàng đã tự động hủy do sản phẩm hết hàng hoặc lỗi thanh toán. Vui lòng quay lại giỏ hàng để đặt lại.'
        );
        return 'TERMINAL';
      }

      if (nextPaymentId) {
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
        const polledOrders = Array.isArray(data?.orders)
          ? data.orders
              .map((o) => {
                const oid = String(o?.order_id || o?.id || '').trim();
                if (!oid) return null;
                return {
                  id: oid,
                  label: String(o?.order_number || o?.orderNumber || oid.slice(0, 8)),
                };
              })
              .filter(Boolean)
          : resolvedOrders;
        const polledAmount = Number(nextAction.amount) > 0 ? String(Number(nextAction.amount)) : '';
        router.replace({
          pathname: '/payment/vnpay',
          params: {
            paymentId: String(nextPaymentId),
            checkoutGroupId: String(checkoutGroupId),
            orderId: String(orderId || data?.orders?.[0]?.order_id || ''),
            orderNumber: String(orderNumber || data?.orders?.[0]?.order_number || ''),
            ...(polledOrders.length > 1 ? { ordersJson: JSON.stringify(polledOrders) } : {}),
            amount: polledAmount,
            paymentUrl: String(nextAction.payment_url || ''),
            qrPayload: String(nextAction.qr_payload || ''),
            expiresAt: String(
              nextAction.expires_at || data?.reservation_expires_at || initialExpiresAt || ''
            ),
          },
        });
        return 'TERMINAL';
      }

      if (checkoutStatus === 'ORDERS_CREATED' && nextAction.type === 'NONE') {
        appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
        const createdOrders = Array.isArray(data?.orders)
          ? data.orders
              .map((o) => {
                const oid = String(o?.order_id || o?.id || '').trim();
                if (!oid) return null;
                return {
                  id: oid,
                  label: String(o?.order_number || o?.orderNumber || oid.slice(0, 8)),
                };
              })
              .filter(Boolean)
          : [];
        if (createdOrders.length > 0) {
          setResolvedOrders(createdOrders);
          const first = data.orders[0];
          const firstRawNum = String(first?.order_number || first?.orderNumber || '').trim();
          setResolvedPaymentDetails((prev) => ({
            orderId: prev?.orderId || createdOrders[0].id,
            orderNumber:
              prev?.orderNumber ||
              (firstRawNum && !UUID_REGEX.test(firstRawNum) ? firstRawNum : ''),
            amount: prev?.amount || Number(first?.grand_total || amount || 0),
            providerRef: prev?.providerRef || '',
          }));
        }
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
        setPollExhausted(false);
        setResolvedStatusOverride('SUCCESS');
        setStatusNotice('Đơn hàng đã được khởi tạo thành công.');
        return 'TERMINAL';
      }

      if (
        checkoutStatus === 'PENDING' ||
        checkoutStatus === 'RECONCILING' ||
        checkoutStatus === 'INITIATED' ||
        checkoutStatus === 'RESERVED'
      ) {
        if (!silent) {
          setStatusNotice(
            'Hệ thống đang giữ hàng và khởi tạo phiên thanh toán. Vui lòng kiểm tra lại sau ít giây.'
          );
        }
        return 'PENDING';
      }

      if (!silent) {
        setStatusNotice(
          'Hệ thống vẫn đang khởi tạo phiên thanh toán. Vui lòng thử kiểm tra lại sau ít giây.'
        );
      }
      return 'PENDING';
    } catch (err) {
      if (err?.response?.status === 404 && !signal?.aborted) {
        appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
        setStatusNotice(
          'Không tìm thấy phiên thanh toán này trên máy chủ. Vui lòng kiểm tra trong mục Đơn hàng của tôi.'
        );
        return 'TERMINAL';
      }
      if (!silent && !signal?.aborted) {
        setStatusNotice(
          getSafeErrorMessage(err, 'Không thể kiểm tra trạng thái thanh toán lúc này.')
        );
      }
      return 'ERROR';
    } finally {
      if (isMountedRef.current) {
        setCheckingStatus(false);
      }
    }
  };

  const checkStatusRef = useRef(handleCheckCheckoutStatus);
  useEffect(() => {
    checkStatusRef.current = handleCheckCheckoutStatus;
  });

  useEffect(() => {
    // Chỉ tự poll checkoutGroupId khi phiên thanh toán VNPAY CHƯA được khởi tạo (chưa có paymentIdParam);
    // tránh vòng lặp đẩy người dùng quay lại /payment/vnpay sau khi họ bấm X đóng màn hình VNPAY.
    if (
      isMockMode() ||
      effectiveStatus !== 'PENDING' ||
      !checkoutGroupId ||
      Boolean(paymentIdParam)
    ) {
      return undefined;
    }
    let cancelled = false;
    let attempts = 0;
    let timerId = null;
    const controller = new AbortController();

    const schedulePoll = () => {
      if (cancelled) return;
      if (attempts >= 5) {
        setPollExhausted(true);
        return;
      }
      timerId = setTimeout(async () => {
        if (cancelled) return;
        attempts += 1;
        const outcome = await checkStatusRef.current?.({
          silent: true,
          signal: controller.signal,
        });
        if (!cancelled && outcome === 'PENDING') {
          if (attempts < 5) {
            schedulePoll();
          } else {
            setPollExhausted(true);
          }
        }
      }, 4000);
    };

    schedulePoll();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      controller.abort();
    };
  }, [effectiveStatus, reason, checkoutGroupId, paymentIdParam]);

  const normalizedStatus = String(effectiveStatus || '').toUpperCase();
  const isLoading = normalizedStatus === 'LOADING';
  const isError = normalizedStatus === 'ERROR';
  const isUnverifiable = normalizedStatus === 'UNVERIFIABLE';
  const isSuccess =
    normalizedStatus === 'SUCCESS' ||
    normalizedStatus === 'PAID' ||
    normalizedStatus === 'CAPTURED' ||
    normalizedStatus === 'SUCCEEDED';
  const isPending = normalizedStatus === 'PENDING';
  const isPendingCod = normalizedStatus === 'PENDING_COD';
  const isRefunded =
    normalizedStatus === 'REFUNDED' || normalizedStatus === 'PARTIALLY_REFUNDED';
  const isCancelled = normalizedStatus === 'CANCELLED';

  const config = isLoading
    ? {
        Icon: RefreshCw,
        iconColor: '#0068A0',
        bg: 'bg-sky-50',
        title: 'Đang xác nhận thanh toán VNPAY',
        subtitle:
          'Hệ thống đang đối chiếu kết quả giao dịch trực tiếp với máy chủ. Vui lòng chờ trong giây lát.',
        badge: 'Đang xác minh',
        badgeVariant: 'info',
      }
    : isError
      ? {
          Icon: AlertCircle,
          iconColor: '#D97706',
          bg: 'bg-amber-50',
          title: 'Chưa thể xác minh thanh toán',
          subtitle:
            'Kết nối tới máy chủ tạm gián đoạn. Vui lòng bấm kiểm tra lại hoặc mở Đơn hàng của tôi để xem trạng thái mới nhất.',
          badge: 'Chưa xác minh',
          badgeVariant: 'warning',
        }
      : isUnverifiable
        ? {
            Icon: AlertCircle,
            iconColor: '#D97706',
            bg: 'bg-amber-50',
            title: 'Không thể xác minh thanh toán',
            subtitle:
              'Không tìm thấy mã giao dịch thanh toán để đối chiếu với máy chủ. Vui lòng mở mục Đơn hàng của tôi để kiểm tra trạng thái mới nhất.',
            badge: 'Không thể xác minh',
            badgeVariant: 'warning',
          }
      : isSuccess
    ? {
        Icon: CheckCircle2,
        iconColor: '#10A048',
        bg: 'bg-emerald-50',
        title: method === 'COD' ? 'Đặt hàng thành công!' : 'Thanh toán VNPAY thành công!',
        subtitle:
          method === 'COD'
            ? 'Đơn hàng đã được gửi tới cửa hàng để chuẩn bị và giao tận nơi cho bạn.'
            : 'Giao dịch đã được xác nhận bởi hệ thống thanh toán Taca.',
        badge: 'Thành công',
        badgeVariant: 'success',
      }
    : isPendingCod
      ? {
          Icon: CheckCircle2,
          iconColor: '#0068A0',
          bg: 'bg-sky-50',
          title: 'Đặt hàng COD thành công!',
          subtitle:
            'Đơn hàng đã được xác nhận thanh toán khi nhận hàng (COD). Vui lòng chuẩn bị tiền mặt khi nhận hàng.',
          badge: 'Thanh toán khi nhận hàng',
          badgeVariant: 'info',
        }
      : isRefunded
        ? {
            Icon: CheckCircle2,
            iconColor: '#0068A0',
            bg: 'bg-sky-50',
            title:
              normalizedStatus === 'PARTIALLY_REFUNDED'
                ? 'Đã hoàn tiền một phần'
                : 'Giao dịch đã được hoàn tiền',
            subtitle:
              'Khoản tiền hoàn đang được xử lý về phương thức thanh toán ban đầu của bạn.',
            badge:
              normalizedStatus === 'PARTIALLY_REFUNDED'
                ? 'Hoàn tiền một phần'
                : 'Đã hoàn tiền',
            badgeVariant: 'info',
          }
        : isPending
          ? {
              Icon: Clock,
              iconColor: '#D97706',
              bg: 'bg-amber-50',
              title: pollExhausted
                ? 'Chưa nhận được kết quả cuối cùng'
                : 'Đơn hàng đang chờ thanh toán',
              subtitle: pollExhausted
                ? 'Giao dịch vẫn đang được cổng thanh toán đối chiếu. Vui lòng bấm "Kiểm tra lại trạng thái thanh toán" hoặc xem trong Đơn hàng của tôi.'
                : reason === 'RETRY_LATER'
                  ? 'Đơn hàng đã được tạo và giữ chỗ, nhưng cổng VNPAY tạm thời bận. Bạn có thể kiểm tra lại sau ít phút hoặc mở Đơn hàng của tôi.'
                  : 'Đơn hàng đã được giữ chỗ. Bạn có thể mở chi tiết đơn để thanh toán lại VNPAY trước khi hết hạn.',
              badge: pollExhausted ? 'Tạm dừng tự kiểm tra' : 'Chờ thanh toán',
              badgeVariant: 'warning',
            }
          : isCancelled
            ? {
                Icon: AlertCircle,
                iconColor: '#64748B',
                bg: 'bg-slate-100',
                title: 'Giao dịch đã bị hủy',
                subtitle:
                  'Giao dịch thanh toán đã bị hủy. Bạn có thể kiểm tra lại đơn hàng hoặc đặt đơn mới.',
                badge: 'Đã hủy',
                badgeVariant: 'neutral',
              }
            : {
                Icon: AlertCircle,
                iconColor: '#E11D48',
                bg: 'bg-rose-50',
                title: 'Thanh toán chưa hoàn tất',
                subtitle:
                  resolvedStatusOverride === 'FAILED'
                    ? 'Đơn hàng đã tự động hủy do hết hàng hoặc lỗi thanh toán. Bạn có thể quay lại giỏ hàng để đặt lại.'
                    : 'Giao dịch thanh toán thất bại hoặc đã hết hạn. Vui lòng kiểm tra lại đơn hàng của bạn.',
                badge: normalizedStatus === 'EXPIRED' ? 'Hết hạn' : 'Thất bại',
                badgeVariant: 'danger',
              };

  const IconComp = config.Icon;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={['top', 'bottom']}>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{
          flexGrow: 1,
          justifyContent: 'space-between',
          paddingHorizontal: 20,
          paddingVertical: 28,
          gap: 24,
        }}
      >
        <View className="flex-1 items-center justify-center">
        <View className={`h-20 w-20 items-center justify-center rounded-full ${config.bg}`}>
          {isLoading ? (
            <ActivityIndicator size="large" color={config.iconColor} />
          ) : (
            <IconComp size={42} color={config.iconColor} />
          )}
        </View>

        <View className="mt-4">
          <Badge label={config.badge} variant={config.badgeVariant} />
        </View>

        <Text className="mt-3 text-center text-xl font-bold text-taca-text-main">
          {config.title}
        </Text>
        <Text className="mt-2 text-center text-xs leading-5 text-taca-text-muted">
          {config.subtitle}
        </Text>

        <View className="mt-6 w-full gap-2 rounded-card border border-taca-border bg-taca-surface p-4">
          {orderNumber ? (
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">Mã đơn hàng</Text>
              <Text className="text-xs font-bold text-taca-text-main">
                #{orderNumber}
              </Text>
            </View>
          ) : null}
          <View className="flex-row justify-between">
            <Text className="text-xs text-taca-text-muted">Phương thức</Text>
            <Text className="text-xs font-semibold text-taca-text-main">
              {method === 'VNPAY' ? 'VNPAY QR' : 'Thanh toán khi nhận hàng (COD)'}
            </Text>
          </View>
          {amount > 0 ? (
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">Tổng thanh toán</Text>
              <Text className="text-sm font-bold text-taca-sale">
                {formatPriceVnd(amount)}
              </Text>
            </View>
          ) : null}
          {providerRef ? (
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">Mã tham chiếu</Text>
              <Text className="text-xs font-semibold text-taca-text-main">
                {providerRef}
              </Text>
            </View>
          ) : null}
        </View>

        {resolvedOrders.length > 1 ? (
          <View className="mt-3 w-full gap-2 rounded-card border border-taca-border bg-taca-surface p-3.5">
            <Text className="text-xs font-bold text-taca-text-main">
              Các đơn hàng thuộc giao dịch ({resolvedOrders.length})
            </Text>
            <View className="flex-row flex-wrap gap-2">
              {resolvedOrders.map((ord, idx) => (
                <Pressable
                  key={ord.id}
                  onPress={() => router.replace(`/account/order/${ord.id}`)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`Xem chi tiết ${ord.label.startsWith('Đơn hàng') ? ord.label : `Đơn hàng ${ord.label || idx + 1}`}`}
                  className="min-h-[36px] justify-center rounded-control border border-taca-border bg-white px-3 py-1.5 active:opacity-75"
                >
                  <Text className="text-xs font-semibold text-taca-buyer">
                    {ord.label.startsWith('Đơn hàng') ? ord.label : `#${ord.label}`}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      <View className="gap-2.5">
        {statusNotice ? (
          <Text className="text-center text-xs leading-5 text-amber-800">
            {statusNotice}
          </Text>
        ) : null}
        {paymentIdParam && (isPending || isError) ? (
          <Button
            title="Kiểm tra lại trạng thái thanh toán"
            variant="secondary"
            loading={checkingStatus}
            icon={<RefreshCw size={15} color="#0068A0" />}
            onPress={() => {
              setPollExhausted(false);
              setVerifyRetryToken((v) => v + 1);
            }}
          />
        ) : isPending && checkoutGroupId ? (
          <Button
            title="Kiểm tra lại trạng thái thanh toán"
            variant="secondary"
            loading={checkingStatus}
            icon={<RefreshCw size={15} color="#0068A0" />}
            onPress={() => {
              setPollExhausted(false);
              handleCheckCheckoutStatus();
            }}
          />
        ) : null}
        {orderId && resolvedOrders.length <= 1 ? (
          <Button
            title="Xem chi tiết đơn hàng"
            icon={<Package size={16} color="#FFFFFF" />}
            onPress={() => router.replace(`/account/order/${orderId}`)}
          />
        ) : (
          <Button
            title="Xem đơn hàng của tôi"
            icon={<Package size={16} color="#FFFFFF" />}
            onPress={() => router.replace('/(tabs)/orders')}
          />
        )}
        <Button
          title="Tiếp tục mua sắm"
          variant="outline"
          icon={<Home size={16} color="#0068A0" />}
          textClassName="text-taca-buyer"
          onPress={() => router.replace('/(tabs)')}
        />
      </View>
      </ScrollView>
    </SafeAreaView>
  );
}
