import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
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

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function PaymentResultScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();

  const status = String(params.status || 'PENDING').toUpperCase();
  const method = String(params.method || 'COD').toUpperCase();
  const orderId = typeof params.orderId === 'string' ? params.orderId : '';
  const rawOrderNumber =
    typeof params.orderNumber === 'string' && params.orderNumber.trim()
      ? params.orderNumber.trim()
      : '';
  const orderNumber =
    rawOrderNumber && !UUID_REGEX.test(rawOrderNumber) ? rawOrderNumber : '';
  const amount = Number(params.amount || 0);
  const providerRef = typeof params.ref === 'string' ? params.ref : '';
  const reason = typeof params.reason === 'string' ? params.reason.toUpperCase() : '';
  const checkoutGroupId =
    typeof params.checkoutGroupId === 'string' ? params.checkoutGroupId : '';
  const initialExpiresAt =
    typeof params.expiresAt === 'string' ? params.expiresAt : '';
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [resolvedStatusOverride, setResolvedStatusOverride] = useState(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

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
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
        setResolvedStatusOverride('FAILED');
        setStatusNotice(
          'Đơn hàng đã tự động hủy do sản phẩm hết hàng hoặc lỗi thanh toán. Vui lòng quay lại giỏ hàng để đặt lại.'
        );
        return 'TERMINAL';
      }

      if (nextPaymentId) {
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
        router.replace({
          pathname: '/payment/vnpay',
          params: {
            paymentId: String(nextPaymentId),
            orderId: String(orderId || data?.orders?.[0]?.order_id || ''),
            amount: String(amount || 0),
            paymentUrl: String(nextAction.payment_url || ''),
            expiresAt: String(
              nextAction.expires_at || data?.reservation_expires_at || initialExpiresAt || ''
            ),
          },
        });
        return 'TERMINAL';
      }

      if (checkoutStatus === 'ORDERS_CREATED' && nextAction.type === 'NONE') {
        queryClient.invalidateQueries({ queryKey: ['orders'] });
        queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
        setResolvedStatusOverride('SUCCESS');
        setStatusNotice('Đơn hàng đã được khởi tạo thành công.');
        return 'TERMINAL';
      }

      if (checkoutStatus === 'INITIATED' || checkoutStatus === 'RESERVED') {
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
    if (isMockMode() || effectiveStatus !== 'PENDING' || reason !== 'RETRY_LATER' || !checkoutGroupId) {
      return undefined;
    }
    let cancelled = false;
    let attempts = 0;
    let timerId = null;
    const controller = new AbortController();

    const schedulePoll = () => {
      if (cancelled || attempts >= 5) return;
      timerId = setTimeout(async () => {
        if (cancelled) return;
        attempts += 1;
        const outcome = await checkStatusRef.current?.({
          silent: true,
          signal: controller.signal,
        });
        if (!cancelled && outcome === 'PENDING' && attempts < 5) {
          schedulePoll();
        }
      }, 4000);
    };

    schedulePoll();
    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
      controller.abort();
    };
  }, [effectiveStatus, reason, checkoutGroupId]);

  const normalizedStatus = String(effectiveStatus || '').toUpperCase();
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

  const config = isSuccess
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
              title: 'Đơn hàng đang chờ thanh toán',
              subtitle:
                reason === 'RETRY_LATER'
                  ? 'Đơn hàng đã được tạo và giữ chỗ, nhưng cổng VNPAY tạm thời bận. Bạn có thể mở Chi tiết đơn hàng để thanh toán lại sau ít phút.'
                  : 'Đơn hàng đã được giữ chỗ. Bạn có thể mở chi tiết đơn để thanh toán lại VNPAY trước khi hết hạn.',
              badge: 'Chờ thanh toán',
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
          <IconComp size={42} color={config.iconColor} />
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
      </View>

      <View className="gap-2.5">
        {statusNotice ? (
          <Text className="text-center text-xs leading-5 text-amber-800">
            {statusNotice}
          </Text>
        ) : null}
        {isPending && checkoutGroupId ? (
          <Button
            title="Kiểm tra lại trạng thái thanh toán"
            variant="secondary"
            loading={checkingStatus}
            icon={<RefreshCw size={15} color="#0068A0" />}
            onPress={() => handleCheckCheckoutStatus()}
          />
        ) : null}
        {orderId ? (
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
