import { useState, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  Clock,
  CreditCard,
  FileText,
  MapPin,
  Package,
  RotateCcw,
  Star,
  Store,
  Truck,
  X,
} from 'lucide-react-native';
import {
  getCarrierDisplayName,
  getShipmentStatusInfo,
} from '../../../../shared/utils/shipment';
import {
  Badge,
  Button,
  ErrorState,
  LoadingState,
} from '../../../src/components/ui';
import { useCart } from '../../../src/features/cart/hooks/useCart';
import { ORDERS_PENDING_COUNT_KEY } from '../../../src/features/orders/hooks/useOrders';
import { orderApi } from '../../../src/features/orders/services/order.api';
import {
  CANCEL_ORDER_REASONS,
  canPayOrderWithVnpay,
  createCheckoutIdempotencyKey,
  getOrderStatusMeta,
  getPaymentStatusMeta,
  hasValidReorderItems,
  isCancellableOrderStatus,
  isDeliveredStatus,
} from '../../../src/features/orders/services/order-mapper';
import { getSafeErrorMessage } from '../../../src/lib/api';
import { formatCurrencyVnd, formatDateVi, formatPriceVnd } from '../../../src/lib/format';
import { useAuth } from '../../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../../src/providers/auth-session';

export default function OrderDetailScreen() {
  const params = useLocalSearchParams();
  const orderId = Array.isArray(params.id) ? params.id[0] : params.id;
  return <OrderDetailContent key={orderId || 'none'} orderId={orderId} />;
}

function OrderDetailContent({ orderId }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { addItem } = useCart();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [selectedReason, setSelectedReason] = useState(CANCEL_ORDER_REASONS[0].code);
  const [actionNotice, setActionNotice] = useState({ type: '', text: '' });
  const [invoiceData, setInvoiceData] = useState(null);
  const [invoiceNotice, setInvoiceNotice] = useState('');
  const cancelKeyRef = useRef(createCheckoutIdempotencyKey());

  const {
    data: order,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['orders', 'detail', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderDetail(orderId),
    enabled: Boolean(orderId),
  });

  const { data: shipment, refetch: refetchShipment } = useQuery({
    queryKey: ['orders', 'shipment', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderShipment(orderId),
    enabled: Boolean(orderId),
  });

  const { data: statusTimeline, refetch: refetchTimeline } = useQuery({
    queryKey: ['orders', 'status-timeline', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderStatusTimeline(orderId),
    enabled: Boolean(orderId),
  });

  const handleRefreshAll = () => {
    refetch();
    refetchShipment();
    refetchTimeline();
  };

  const missingProductIds = (order?.items || [])
    .filter((it) => !it.image && it.productId)
    .map((it) => it.productId);

  const { data: coverMap } = useQuery({
    queryKey: ['orders', 'product-covers', userScopeKey, orderId, missingProductIds.join(',')],
    queryFn: ({ signal }) => orderApi.getProductCoverMap(missingProductIds, { signal }),
    enabled: Boolean(orderId && missingProductIds.length > 0),
    staleTime: 5 * 60 * 1000,
  });

  const invoiceMutation = useMutation({
    mutationFn: () => orderApi.getOrderInvoice(orderId),
    onSuccess: (inv) => {
      setInvoiceNotice('');
      setInvoiceData(inv);
    },
    onError: (err) => {
      setInvoiceData(null);
      const code = err?.response?.data?.error?.code;
      if (err?.response?.status === 409 || code === 'ORDER_INVOICE_NOT_READY') {
        setInvoiceNotice(
          'Hóa đơn điện tử chưa phát hành. Hệ thống sẽ phát hành sau khi đơn được xác nhận và thanh toán.'
        );
      } else {
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể kiểm tra hóa đơn điện tử lúc này.')
        );
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      orderApi.cancelOrder(order.id, {
        version: order.version,
        reason: selectedReason,
        idempotencyKey: cancelKeyRef.current,
      }),
    onSuccess: () => {
      setCancelModalVisible(false);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
      refetch();
      setActionNotice({ type: 'success', text: 'Đã hủy đơn hàng thành công.' });
    },
    onError: (err) => {
      setCancelModalVisible(false);
      if (err?.response?.status === 409) {
        refetch();
        queryClient.invalidateQueries({ queryKey: ['orders'] });
      }
      setActionNotice({
        type: 'error',
        text:
          err?.response?.status === 409
            ? 'Trạng thái đơn hàng vừa thay đổi. Hệ thống đã tải lại thông tin mới nhất.'
            : getSafeErrorMessage(err, 'Không thể hủy đơn hàng lúc này.'),
      });
    },
  });

  const reorderMutation = useMutation({
    mutationFn: async () => {
      for (const item of order.items) {
        await addItem({
          productId: item.productId,
          skuId: item.skuId,
          quantity: item.quantity,
          meta: {
            name: item.name,
            variant: item.variant,
            price: item.unitPrice,
            image: item.image,
            shopId: order.shopId,
            shopName: order.shopName,
          },
        });
      }
    },
    onSuccess: () => {
      router.push('/(tabs)/cart');
    },
    onError: (err) => {
      setActionNotice({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể thêm lại sản phẩm vào giỏ hàng.'),
      });
    },
  });

  const statusMeta = order ? getOrderStatusMeta(order.status) : null;
  const paymentMeta = order
    ? getPaymentStatusMeta(order.payment?.status, order.payment?.method)
    : null;
  const shipmentStatusInfo = shipment ? getShipmentStatusInfo(shipment.status) : null;

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/(tabs)/orders')
          }
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Chi tiết đơn hàng
        </Text>
        <View className="w-11" />
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải chi tiết đơn hàng..." />
      ) : isError || !order ? (
        <ErrorState
          title="Không thể tải đơn hàng"
          message={getSafeErrorMessage(error, 'Đơn hàng không tồn tại hoặc lỗi mạng.')}
          onRetry={refetch}
        />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={handleRefreshAll}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
        >
          {actionNotice.text ? (
            <View
              className={`flex-row items-start gap-2 rounded-card border p-3 ${
                actionNotice.type === 'error'
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-emerald-200 bg-emerald-50'
              }`}
            >
              <AlertCircle
                size={16}
                color={actionNotice.type === 'error' ? '#E11D48' : '#10A048'}
              />
              <Text
                className={`flex-1 text-xs leading-5 ${
                  actionNotice.type === 'error'
                    ? 'text-taca-sale'
                    : 'text-emerald-800'
                }`}
              >
                {actionNotice.text}
              </Text>
            </View>
          ) : null}

          {/* Status Hero */}
          <View className="rounded-card border border-taca-border bg-white p-4">
            <View className="flex-row flex-wrap items-center justify-between gap-2">
              <Text
                numberOfLines={1}
                className="flex-1 text-sm font-bold text-taca-text-main"
              >
                Đơn #{order.orderNumber}
              </Text>
              <Badge label={statusMeta.label} variant={statusMeta.variant} />
            </View>
            <View className="mt-2 flex-row flex-wrap items-center gap-2">
              <Badge label={paymentMeta.label} variant={paymentMeta.variant} />
              {order.createdAt ? (
                <Text className="text-xs text-taca-text-muted">
                  Đặt ngày {formatDateVi(order.createdAt)}
                </Text>
              ) : null}
            </View>
          </View>

          {/* Lịch sử trạng thái đơn hàng (GET /orders/{id}/status) */}
          {Array.isArray(statusTimeline) && statusTimeline.length > 0 ? (
            <View className="rounded-card border border-taca-border bg-white p-4">
              <View className="flex-row items-center gap-2">
                <Clock size={16} color="#0068A0" />
                <Text className="text-sm font-bold text-taca-text-main">
                  Tiến trình đơn hàng
                </Text>
              </View>
              <View className="mt-2.5 gap-2">
                {statusTimeline.map((entry, idx) => (
                  <View
                    key={`${entry.status}-${idx}`}
                    className="flex-row items-center justify-between gap-2"
                  >
                    <Text className="flex-1 text-xs font-semibold text-taca-text-main">
                      {entry.label}
                    </Text>
                    {entry.occurredAt ? (
                      <Text className="text-[11px] text-taca-text-muted">
                        {formatDateVi(entry.occurredAt)}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Shipment Tracking Timeline (shipment-service) */}
          {shipment ? (
            <View className="rounded-card border border-taca-border bg-white p-4">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <Truck size={17} color="#0068A0" />
                  <Text className="text-sm font-bold text-taca-text-main">
                    Thông tin vận chuyển
                  </Text>
                </View>
                <Badge label={shipmentStatusInfo.label} variant="info" />
              </View>

              <View className="mt-2.5 gap-1 rounded-control bg-taca-surface p-3">
                <Text className="text-xs font-semibold text-taca-text-main">
                  {getCarrierDisplayName(shipment.carrier)}
                </Text>
                {shipment.tracking_code ? (
                  <Text className="text-xs text-taca-text-muted">
                    Mã vận đơn: {shipment.tracking_code}
                  </Text>
                ) : null}
                {shipment.estimated_delivery?.min_date ? (
                  <Text className="text-xs text-emerald-700">
                    Dự kiến giao: {formatDateVi(shipment.estimated_delivery.min_date)}
                    {shipment.estimated_delivery.max_date
                      ? ` – ${formatDateVi(shipment.estimated_delivery.max_date)}`
                      : ''}
                  </Text>
                ) : null}
              </View>

              {Array.isArray(shipment.timeline) && shipment.timeline.length > 0 ? (
                <View className="mt-3 gap-3 pl-1">
                  {shipment.timeline.map((step, idx) => {
                    const stepMeta = getShipmentStatusInfo(step.status);
                    const isLatest = idx === 0;
                    return (
                      <View key={`${step.status}-${idx}`} className="flex-row gap-3">
                        <View className="items-center">
                          <View
                            className={`mt-1 h-2.5 w-2.5 rounded-full ${
                              isLatest ? 'bg-taca-buyer' : 'bg-slate-300'
                            }`}
                          />
                          {idx < shipment.timeline.length - 1 ? (
                            <View className="mt-1 w-0.5 flex-1 bg-slate-200" />
                          ) : null}
                        </View>
                        <View className="flex-1 pb-1">
                          <Text
                            className={`text-xs font-bold ${
                              isLatest ? 'text-taca-buyer' : 'text-taca-text-main'
                            }`}
                          >
                            {stepMeta.label}
                          </Text>
                          {step.note ? (
                            <Text className="mt-0.5 text-xs text-taca-text-muted">
                              {step.note}
                            </Text>
                          ) : null}
                          {step.occurred_at ? (
                            <Text className="mt-0.5 text-[11px] text-slate-400">
                              {formatDateVi(step.occurred_at)}
                            </Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })}
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Địa chỉ giao hàng */}
          {order.address?.fullAddress ? (
            <View className="rounded-card border border-taca-border bg-white p-4">
              <View className="flex-row items-center gap-2">
                <MapPin size={16} color="#0068A0" />
                <Text className="text-sm font-bold text-taca-text-main">
                  Địa chỉ nhận hàng
                </Text>
              </View>
              <Text className="mt-2 text-xs font-bold text-taca-text-main">
                {order.address.recipientName}
                {order.address.phoneDisplay ? ` · ${order.address.phoneDisplay}` : ''}
              </Text>
              <Text className="mt-1 text-xs leading-5 text-taca-text-muted">
                {order.address.fullAddress}
              </Text>
            </View>
          ) : null}

          {/* Danh sách sản phẩm */}
          <View className="overflow-hidden rounded-card border border-taca-border bg-white">
            <View className="flex-row items-center gap-2 border-b border-slate-100 px-4 py-3">
              <Store size={15} color="#0068A0" />
              <Text
                numberOfLines={1}
                className="flex-1 text-sm font-bold text-taca-text-main"
              >
                {order.shopName}
              </Text>
            </View>

            {order.items.length === 0 ? (
              <View className="px-4 py-4">
                <Text className="text-xs leading-5 text-taca-text-muted">
                  Chưa có danh sách dòng sản phẩm chi tiết cho đơn hàng này. Vui lòng kéo xuống làm mới để đồng bộ lại với máy chủ.
                </Text>
              </View>
            ) : order.items.map((item, idx) => {
              const thumbUrl = item.image || coverMap?.[item.productId];
              return (
              <View
                key={`${item.id}-${idx}`}
                className={`px-4 py-3 ${idx > 0 ? 'border-t border-slate-100' : ''}`}
              >
                <View className="flex-row items-center gap-3">
                  <View className="h-16 w-16 items-center justify-center overflow-hidden rounded-control border border-slate-100 bg-taca-surface">
                    {thumbUrl ? (
                      <Image
                        source={{ uri: thumbUrl }}
                        contentFit="cover"
                        style={{ width: '100%', height: '100%' }}
                      />
                    ) : (
                      <Package size={20} color="#94A3B8" />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text
                      numberOfLines={2}
                      className="text-xs font-semibold leading-4 text-taca-text-main"
                    >
                      {item.name}
                    </Text>
                    {item.variant ? (
                      <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                        {item.variant}
                      </Text>
                    ) : null}
                    <View className="mt-1.5 flex-row items-center justify-between">
                      <Text className="text-xs font-bold text-taca-sale">
                        {formatPriceVnd(item.unitPrice)}
                      </Text>
                      <Text className="text-xs text-taca-text-muted">
                        ×{item.quantity}
                      </Text>
                    </View>
                  </View>
                </View>

                {isDeliveredStatus(order.status) ? (
                  <View className="mt-2.5 items-end">
                    <Button
                      title="Viết đánh giá"
                      size="sm"
                      variant="outline"
                      icon={<Star size={13} color="#D97706" />}
                      onPress={() =>
                        router.push({
                          pathname: '/account/write-review',
                          params: {
                            orderId: order.id,
                            productId: item.productId,
                            skuId: item.skuId,
                            productName: item.name,
                            variantLabel: item.variant,
                            shopName: order.shopName,
                          },
                        })
                      }
                    />
                  </View>
                ) : null}
              </View>
              );
            })}
          </View>

          {/* Tổng tiền */}
          <View className="gap-2 rounded-card border border-taca-border bg-white p-4">
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">Tạm tính</Text>
              <Text className="text-xs font-semibold text-taca-text-main">
                {formatCurrencyVnd(order.amounts.subtotal)}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">Phí vận chuyển</Text>
              <Text className="text-xs font-semibold text-taca-text-main">
                {formatCurrencyVnd(order.amounts.shippingFee)}
              </Text>
            </View>
            {order.amounts.freeshipDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">Giảm vận chuyển</Text>
                <Text className="text-xs font-semibold text-emerald-600">
                  -{formatCurrencyVnd(order.amounts.freeshipDiscount)}
                </Text>
              </View>
            ) : null}
            {order.amounts.discount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">Giảm giá Voucher</Text>
                <Text className="text-xs font-semibold text-emerald-600">
                  -{formatCurrencyVnd(order.amounts.discount)}
                </Text>
              </View>
            ) : null}
            {order.appliedVouchers && order.appliedVouchers.length > 0 ? (
              <View className="flex-row flex-wrap items-center gap-1.5 pt-1">
                {order.appliedVouchers.map((av, idx) => (
                  <Badge
                    key={`${av.voucherId || av.code}-${idx}`}
                    label={`${av.code} (-${formatCurrencyVnd(av.discountAmount)})`}
                    variant={av.scope === 'FREESHIP' ? 'success' : 'info'}
                  />
                ))}
              </View>
            ) : null}
            <View className="mt-1 flex-row justify-between border-t border-slate-100 pt-2.5">
              <Text className="text-sm font-bold text-taca-text-main">
                Tổng thanh toán
              </Text>
              <Text className="text-base font-bold text-taca-sale">
                {formatCurrencyVnd(order.amounts.grandTotal)}
              </Text>
            </View>
            {order.amounts.tax > 0 ? (
              <Text className="text-right text-[11px] text-slate-400">
                Đã bao gồm VAT ({formatCurrencyVnd(order.amounts.tax)})
              </Text>
            ) : null}
          </View>

          {/* Hóa đơn điện tử (GET /orders/{id}/invoice) */}
          <View className="gap-2.5 rounded-card border border-taca-border bg-white p-4">
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <FileText size={16} color="#0068A0" />
                <Text className="text-sm font-bold text-taca-text-main">
                  Hóa đơn điện tử
                </Text>
              </View>
              {invoiceData?.status === 'ISSUED' ? (
                <Badge label="Đã phát hành" variant="success" />
              ) : null}
            </View>

            {invoiceNotice ? (
              <Text className="text-xs leading-5 text-amber-800">
                {invoiceNotice}
              </Text>
            ) : null}

            {invoiceData ? (
              <View className="gap-1 rounded-control bg-taca-surface p-3">
                <Text className="text-xs font-semibold text-taca-text-main">
                  Số hóa đơn: {invoiceData.invoiceNumber || '—'}
                </Text>
                <Text className="text-xs text-taca-text-muted">
                  Tổng tiền: {formatCurrencyVnd(invoiceData.totalAmount)}
                </Text>
                {invoiceData.issuedAt ? (
                  <Text className="text-[11px] text-slate-400">
                    Ngày phát hành: {formatDateVi(invoiceData.issuedAt)}
                  </Text>
                ) : null}
              </View>
            ) : (
              <Button
                title="Kiểm tra thông tin hóa đơn"
                variant="outline"
                size="sm"
                loading={invoiceMutation.isPending}
                icon={<FileText size={14} color="#0068A0" />}
                onPress={() => invoiceMutation.mutate()}
              />
            )}
          </View>

          {/* Actions */}
          <View className="gap-2.5">
            {canPayOrderWithVnpay(order) && order.payment?.paymentId ? (
              <Button
                title="Thanh toán lại VNPAY"
                icon={<CreditCard size={16} color="#FFFFFF" />}
                onPress={() =>
                  router.push({
                    pathname: '/payment/vnpay',
                    params: {
                      paymentId: order.payment.paymentId,
                      orderId: order.id,
                      amount: String(order.amounts.grandTotal),
                    },
                  })
                }
              />
            ) : null}

            {hasValidReorderItems(order.items) ? (
              <Button
                title="Mua lại đơn hàng"
                variant="secondary"
                icon={<RotateCcw size={15} color="#0068A0" />}
                loading={reorderMutation.isPending}
                onPress={() => reorderMutation.mutate()}
              />
            ) : null}

            {isCancellableOrderStatus(order.status) ? (
              <Button
                title="Hủy đơn hàng"
                variant="outline"
                textClassName="text-taca-sale"
                onPress={() => {
                  cancelKeyRef.current = createCheckoutIdempotencyKey();
                  setCancelModalVisible(true);
                }}
              />
            ) : null}
          </View>
        </ScrollView>
      )}

      {/* Modal chọn lý do hủy đơn */}
      <Modal
        visible={cancelModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setCancelModalVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/40">
          <View className="rounded-t-2xl bg-white px-4 pb-8 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Chọn lý do hủy đơn
              </Text>
              <Pressable onPress={() => setCancelModalVisible(false)} hitSlop={8}>
                <X size={20} color="#475569" />
              </Pressable>
            </View>

            <View className="mt-3 gap-2">
              {CANCEL_ORDER_REASONS.map((r) => {
                const active = selectedReason === r.code;
                return (
                  <Pressable
                    key={r.code}
                    onPress={() => {
                      cancelKeyRef.current = createCheckoutIdempotencyKey();
                      setSelectedReason(r.code);
                    }}
                    className={`flex-row items-center justify-between rounded-control border p-3 ${
                      active
                        ? 'border-taca-buyer bg-taca-buyer-light/40'
                        : 'border-taca-border bg-white'
                    }`}
                  >
                    <Text className="text-xs font-medium text-taca-text-main">
                      {r.label}
                    </Text>
                    {active ? <Check size={16} color="#0068A0" /> : null}
                  </Pressable>
                );
              })}
            </View>

            <View className="mt-5">
              <Button
                title="Xác nhận hủy đơn"
                loading={cancelMutation.isPending}
                onPress={() => cancelMutation.mutate()}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
