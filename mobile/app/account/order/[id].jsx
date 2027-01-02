import { useState, useRef, useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Check,
  ChevronLeft,
  Clock,
  Copy,
  CreditCard,
  FileText,
  MapPin,
  MessageCircle,
  Package,
  RotateCcw,
  Star,
  Store,
  Truck,
  X,
} from 'lucide-react-native';
import { formatPhoneDisplay } from '../../../../shared/utils/phone';
import {
  formatEstimatedDeliveryRange,
  getCarrierDisplayName,
  getShipmentStatusInfo,
} from '../../../../shared/utils/shipment';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../../src/components/ui';
import { useMobileOrderDetail } from '../../../src/features/orders/hooks/useMobileOrderDetail';
import {
  generateMessageIdempotencyKey,
  mobileMessageApi,
  resolveShopConversationParticipantId,
} from '../../../src/features/messages/services/message.api';
import {
  CANCEL_ORDER_REASONS,
  canPayOrderWithVnpay,
  hasValidReorderItems,
  isCancellableOrderStatus,
  isDeliveredStatus,
} from '../../../src/features/orders/services/order-mapper';
import { getSafeErrorMessage } from '../../../src/lib/api';
import {
  formatCurrencyVnd,
  formatDateTimeVi,
  formatDateVi,
} from '../../../src/lib/format';

export default function OrderDetailScreen() {
  const params = useLocalSearchParams();
  const orderId = Array.isArray(params.id) ? params.id[0] : params.id;
  return <OrderDetailContent key={orderId || 'none'} orderId={orderId} />;
}

function OrderDetailContent({ orderId }) {
  const {
    order,
    isAuthenticated,
    myReviews,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
    router,
    cancelModalVisible,
    setCancelModalVisible,
    selectedReason,
    setSelectedReason,
    customCancelReason,
    setCustomCancelReason,
    actionNotice,
    invoiceData,
    invoiceNotice,
    invoiceNoticeType,
    invoiceErrorRetryable,
    shipment,
    shipmentLoading,
    shipmentError,
    refetchShipment,
    statusTimeline,
    handleRefreshAll,
    coverMap,
    invoiceMutation,
    invoicePdfMutation,
    cancelMutation,
    confirmDeliveryMutation,
    canConfirmDelivery,
    reorderMutation,
    statusMeta,
    paymentMeta,
    shipmentStatusInfo,
  } = useMobileOrderDetail({ orderId });

  const [openingChat, setOpeningChat] = useState(false);
  const [trackingCopied, setTrackingCopied] = useState(false);
  const trackingCopiedTimerRef = useRef(null);
  const scrollViewRef = useRef(null);

  useEffect(() => {
    if (actionNotice?.text) {
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    }
  }, [actionNotice?.text]);

  useEffect(
    () => () => {
      if (trackingCopiedTimerRef.current) {
        clearTimeout(trackingCopiedTimerRef.current);
      }
    },
    []
  );

  const handleCopyTrackingCode = async (trackingCode) => {
    if (!trackingCode) return;
    try {
      await Clipboard.setStringAsync(String(trackingCode));
      setTrackingCopied(true);
      if (trackingCopiedTimerRef.current) {
        clearTimeout(trackingCopiedTimerRef.current);
      }
      trackingCopiedTimerRef.current = setTimeout(() => setTrackingCopied(false), 2000);
    } catch {
      Alert.alert('Mã vận đơn', String(trackingCode));
    }
  };

  const handleConfirmDeliveryPress = () => {
    if (confirmDeliveryMutation.isPending) return;
    const message =
      'Bạn xác nhận đã nhận đủ hàng và đúng mô tả? Đơn hàng sẽ hoàn tất và mở tính năng đánh giá sản phẩm.';
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(message)) {
        confirmDeliveryMutation.mutate();
      }
      return;
    }
    Alert.alert('Xác nhận đã nhận được hàng', message, [
      { text: 'Chưa nhận', style: 'cancel' },
      {
        text: 'Đã nhận hàng',
        onPress: () => confirmDeliveryMutation.mutate(),
      },
    ]);
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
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

      {!isAuthenticated ? (
        <EmptyState
          title="Đăng nhập để xem chi tiết đơn hàng"
          description="Vui lòng đăng nhập tài khoản Taca để theo dõi trạng thái đơn hàng và vận chuyển."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      ) : isLoading ? (
        <LoadingState message="Đang tải chi tiết đơn hàng..." />
      ) : isError || !order ? (
        <ErrorState
          title="Không thể tải đơn hàng"
          message={getSafeErrorMessage(error, 'Đơn hàng không tồn tại hoặc lỗi mạng.')}
          onRetry={refetch}
        />
      ) : (
        <ScrollView
          ref={scrollViewRef}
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
              <View className="flex-row items-center gap-2">
                <Package size={18} color="#0068A0" />
                <Text className="text-base font-bold text-taca-text-main">
                  {statusMeta.label}
                </Text>
              </View>
              <Badge label={paymentMeta.label} variant={paymentMeta.variant} />
            </View>
            {order.createdAt ? (
              <Text className="mt-2 text-xs text-taca-text-muted">
                Đặt ngày {formatDateVi(order.createdAt)}
              </Text>
            ) : null}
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
                        {formatDateTimeVi(entry.occurredAt)}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            </View>
          ) : null}

          {/* Shipment Tracking Timeline (shipment-service) — đủ 4 trạng thái Loading / Error / Empty / Success */}
          <View className="rounded-card border border-taca-border bg-white p-4">
            <View className="flex-row items-center justify-between gap-2">
              <View className="flex-row items-center gap-2">
                <Truck size={17} color="#0068A0" />
                <Text className="text-sm font-bold text-taca-text-main">
                  Thông tin vận chuyển
                </Text>
              </View>
              {shipment && shipmentStatusInfo ? (
                <Badge
                  label={shipmentStatusInfo.label}
                  variant={shipmentStatusInfo.mobileBadgeVariant || 'info'}
                />
              ) : null}
            </View>

            {shipmentLoading ? (
              <View className="mt-3 flex-row items-center gap-2 rounded-control bg-taca-surface p-3">
                <ActivityIndicator size="small" color="#0068A0" />
                <Text className="text-xs text-taca-text-muted">
                  Đang tải thông tin vận đơn...
                </Text>
              </View>
            ) : shipmentError ? (
              <View className="mt-3 gap-2.5 rounded-control border border-rose-200 bg-rose-50 p-3">
                <View className="flex-row items-start gap-2">
                  <AlertCircle size={16} color="#E11D48" />
                  <Text className="flex-1 text-xs text-rose-700">
                    {shipmentError}
                  </Text>
                </View>
                <Pressable
                  onPress={() => refetchShipment()}
                  accessibilityRole="button"
                  accessibilityLabel="Thử lại tải thông tin vận chuyển"
                  className="self-start rounded-control bg-taca-buyer px-3 py-1.5"
                >
                  <Text className="text-xs font-semibold text-white">Thử lại</Text>
                </Pressable>
              </View>
            ) : shipment ? (
              <>
                <View className="mt-2.5 gap-1.5 rounded-control bg-taca-surface p-3">
                  <Text className="text-xs font-semibold text-taca-text-main">
                    {getCarrierDisplayName(shipment.carrier)}
                  </Text>
                  {shipment.tracking_code ? (
                    <View className="flex-row items-center justify-between gap-2">
                      <Text className="flex-1 text-xs text-taca-text-muted">
                        Mã vận đơn: {shipment.tracking_code}
                      </Text>
                      <Pressable
                        onPress={() => handleCopyTrackingCode(shipment.tracking_code)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel="Sao chép mã vận đơn"
                        className="flex-row items-center gap-1 rounded-control border border-taca-border bg-white px-2 py-1"
                      >
                        {trackingCopied ? (
                          <>
                            <Check size={12} color="#059669" />
                            <Text className="text-[11px] font-semibold text-emerald-700">
                              Đã chép
                            </Text>
                          </>
                        ) : (
                          <>
                            <Copy size={12} color="#475569" />
                            <Text className="text-[11px] font-semibold text-taca-text-main">
                              Sao chép
                            </Text>
                          </>
                        )}
                      </Pressable>
                    </View>
                  ) : null}
                  {formatEstimatedDeliveryRange(shipment.estimated_delivery) ? (
                    <Text className="text-xs text-emerald-700">
                      Dự kiến giao: {formatEstimatedDeliveryRange(shipment.estimated_delivery)}
                    </Text>
                  ) : null}
                  {order.amounts?.hasShippingFee ? (
                    <View className="mt-1 flex-row items-center justify-between border-t border-slate-200/70 pt-1.5">
                      <Text className="text-xs text-taca-text-muted">
                        Phí vận chuyển của đơn này
                      </Text>
                      <Text
                        className={`text-xs font-bold ${
                          order.amounts.netShippingFee === 0
                            ? 'text-emerald-600'
                            : 'text-taca-text-main'
                        }`}
                      >
                        {order.amounts.netShippingFee === 0
                          ? 'Miễn phí'
                          : formatCurrencyVnd(order.amounts.netShippingFee)}
                        {order.amounts.freeshipDiscount > 0
                          ? ` (gốc ${formatCurrencyVnd(order.amounts.shippingFee)})`
                          : ''}
                      </Text>
                    </View>
                  ) : null}
                </View>

                {Array.isArray(shipment.timeline) && shipment.timeline.length > 0 ? (
                  <View className="mt-3 gap-3 pl-1">
                    {shipment.timeline.map((step, idx) => {
                      const stepMeta = getShipmentStatusInfo(step.status);
                      const isLatest = idx === 0;
                      return (
                        <View key={`${step.status}-${step.occurred_at || idx}`} className="flex-row gap-3">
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
                                {formatDateTimeVi(step.occurred_at)}
                              </Text>
                            ) : null}
                          </View>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </>
            ) : (
              <View className="mt-2.5 rounded-control bg-taca-surface p-3">
                {order.status === 'CANCELLED' ? (
                  <>
                    <Text className="text-xs font-semibold text-taca-text-main">
                      Đơn hàng đã bị hủy
                    </Text>
                    <Text className="mt-0.5 text-xs text-taca-text-muted">
                      Đơn hàng này không phát sinh vận đơn giao hàng.
                    </Text>
                  </>
                ) : order.status === 'PENDING_PAYMENT' ||
                  order.status === 'PENDING_INVENTORY' ? (
                  <>
                    <Text className="text-xs font-semibold text-taca-text-main">
                      Đơn hàng đang chờ xác nhận
                    </Text>
                    <Text className="mt-0.5 text-xs text-taca-text-muted">
                      Vận đơn sẽ được tạo sau khi đơn hàng được xác nhận và bàn giao cho hãng vận chuyển.
                    </Text>
                  </>
                ) : (
                  <>
                    <Text className="text-xs font-semibold text-taca-text-main">
                      Người bán đang chuẩn bị hàng
                    </Text>
                    <Text className="mt-0.5 text-xs text-taca-text-muted">
                      Mã vận đơn sẽ được cập nhật ngay khi đơn hàng được bàn giao cho đơn vị vận chuyển.
                    </Text>
                  </>
                )}
              </View>
            )}
          </View>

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
                {order.address.phoneDisplay
                  ? ` · ${formatPhoneDisplay(order.address.phoneDisplay)}`
                  : ''}
              </Text>
              <Text className="mt-1 text-xs leading-5 text-taca-text-muted">
                {order.address.fullAddress}
              </Text>
            </View>
          ) : null}

          {/* Danh sách sản phẩm */}
          <View className="overflow-hidden rounded-card border border-taca-border bg-white">
            <View className="flex-row items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <View className="flex-1 flex-row items-center gap-2">
                <Store size={15} color="#0068A0" />
                <Text
                  numberOfLines={1}
                  className="flex-1 text-sm font-bold text-taca-text-main"
                >
                  {order.shopName}
                </Text>
              </View>
              {order.shopId ? (
                <Pressable
                  disabled={openingChat}
                  onPress={async () => {
                    if (openingChat) return;
                    setOpeningChat(true);
                    try {
                      const conv = await mobileMessageApi.createOrGetConversation(
                        {
                          type: 'ORDER_CONTEXT',
                          participant_user_ids: [
                            resolveShopConversationParticipantId({
                              shopId: order.shopId,
                              sellerUserId: order.shopOwnerUserId || undefined,
                            }),
                          ],
                          shop_id: String(order.shopId),
                          shop_name: order.shopName || 'Gian hàng Taca',
                          context_type: 'ORDER',
                          context_id: String(order.id),
                          context_label: order.orderNumber || String(order.id),
                        },
                        { idempotencyKey: generateMessageIdempotencyKey('conv') }
                      );
                      if (conv?.conversation_id) {
                        router.push({
                          pathname: '/messages/[id]',
                          params: {
                            id: conv.conversation_id,
                            title: order.shopName || 'Gian hàng Taca',
                          },
                        });
                        return;
                      }
                      Alert.alert(
                        'Không thể mở trò chuyện',
                        'Không thể tạo cuộc trò chuyện lúc này. Vui lòng thử lại.'
                      );
                    } catch (err) {
                      Alert.alert(
                        'Không thể mở trò chuyện',
                        getSafeErrorMessage(err, 'Không thể mở cuộc trò chuyện với cửa hàng.')
                      );
                    } finally {
                      setOpeningChat(false);
                    }
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Chat với shop"
                  accessibilityState={{ busy: openingChat }}
                  className="min-h-[36px] flex-row items-center gap-1.5 rounded-control border border-taca-buyer/30 bg-taca-buyer-light/60 px-3 py-1.5"
                >
                  {openingChat ? (
                    <ActivityIndicator size="small" color="#0068A0" />
                  ) : (
                    <MessageCircle size={13} color="#0068A0" />
                  )}
                  <Text className="text-xs font-semibold text-taca-buyer">
                    {openingChat ? 'Đang mở...' : 'Chat shop'}
                  </Text>
                </Pressable>
              ) : null}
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
                        {formatCurrencyVnd(item.unitPrice)}
                      </Text>
                      <Text className="text-xs text-taca-text-muted">
                        ×{item.quantity}
                      </Text>
                    </View>
                  </View>
                </View>

                {isDeliveredStatus(order.status) ? (
                  <View className="mt-2.5 items-end">
                    {Array.isArray(myReviews) &&
                    myReviews.some((rv) => {
                      if (String(rv.order_id || '') !== String(order.id)) return false;
                      const rvProductId = String(rv.product_id || '');
                      const itemProductId = String(item.productId || '');
                      if (rvProductId && itemProductId && rvProductId !== itemProductId) {
                        return false;
                      }
                      const rvSkuId = String(rv.sku_id || '');
                      const itemSkuId = String(item.skuId || '');
                      if (rvSkuId && itemSkuId) {
                        return rvSkuId === itemSkuId;
                      }
                      return Boolean(rvProductId && itemProductId && rvProductId === itemProductId);
                    }) ? (
                      <Button
                        title="Đã đánh giá"
                        size="sm"
                        variant="secondary"
                        icon={<Check size={13} color="#059669" />}
                        onPress={() => router.push('/account/reviews')}
                      />
                    ) : (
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
                              orderNumber: order.orderNumber || '',
                              productId: item.productId,
                              skuId: item.skuId,
                              productName: item.name,
                              variantLabel: item.variant,
                              shopName: order.shopName,
                            },
                          })
                        }
                      />
                    )}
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
                {order.amounts.hasSubtotal
                  ? formatCurrencyVnd(order.amounts.subtotal)
                  : '—'}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">
                {order.amounts.freeshipDiscount > 0
                  ? 'Phí vận chuyển (gốc)'
                  : 'Phí vận chuyển'}
              </Text>
              <Text
                className={`text-xs font-semibold ${
                  order.amounts.hasShippingFee &&
                  order.amounts.netShippingFee === 0 &&
                  order.amounts.freeshipDiscount === 0
                    ? 'text-emerald-600'
                    : 'text-taca-text-main'
                }`}
              >
                {!order.amounts.hasShippingFee
                  ? '—'
                  : order.amounts.netShippingFee === 0 &&
                      order.amounts.freeshipDiscount === 0
                    ? 'Miễn phí'
                    : formatCurrencyVnd(order.amounts.shippingFee)}
              </Text>
            </View>
            {order.amounts.hasShippingFee && order.amounts.freeshipDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">
                  Phí vận chuyển thực trả
                </Text>
                <Text
                  className={`text-xs font-semibold ${
                    order.amounts.netShippingFee === 0
                      ? 'text-emerald-600'
                      : 'text-taca-text-main'
                  }`}
                >
                  {order.amounts.netShippingFee === 0
                    ? 'Miễn phí'
                    : formatCurrencyVnd(order.amounts.netShippingFee)}
                </Text>
              </View>
            ) : null}
            {order.amounts.freeshipDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">Giảm vận chuyển</Text>
                <Text className="text-xs font-semibold text-emerald-600">
                  -{formatCurrencyVnd(order.amounts.freeshipDiscount)}
                </Text>
              </View>
            ) : null}
            {order.amounts.shopDiscount > 0 || order.amounts.platformDiscount > 0 ? (
              <>
                {order.amounts.shopDiscount > 0 ? (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-taca-text-muted">
                      Voucher cửa hàng
                    </Text>
                    <Text className="text-xs font-semibold text-emerald-600">
                      -{formatCurrencyVnd(order.amounts.shopDiscount)}
                    </Text>
                  </View>
                ) : null}
                {order.amounts.platformDiscount > 0 ? (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-taca-text-muted">
                      Voucher toàn sàn
                    </Text>
                    <Text className="text-xs font-semibold text-emerald-600">
                      -{formatCurrencyVnd(order.amounts.platformDiscount)}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : order.amounts.goodsDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">Giảm giá Voucher</Text>
                <Text className="text-xs font-semibold text-emerald-600">
                  -{formatCurrencyVnd(order.amounts.goodsDiscount)}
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
              <Text
                className={`text-xs leading-5 ${
                  invoiceNoticeType === 'success'
                    ? 'text-emerald-700'
                    : invoiceNoticeType === 'error' || invoiceErrorRetryable
                      ? 'text-rose-700'
                      : 'text-amber-800'
                }`}
              >
                {invoiceNotice}
              </Text>
            ) : null}

            {invoiceData ? (
              <View className="gap-2">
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
                <Button
                  title="Tải hóa đơn PDF"
                  variant="outline"
                  size="sm"
                  loading={invoicePdfMutation.isPending}
                  icon={<FileText size={14} color="#0068A0" />}
                  onPress={() => invoicePdfMutation.mutate()}
                />
              </View>
            ) : (
              <Button
                title={invoiceErrorRetryable ? 'Thử lại' : 'Kiểm tra thông tin hóa đơn'}
                variant="outline"
                size="sm"
                loading={invoiceMutation.isPending}
                icon={
                  invoiceErrorRetryable ? (
                    <RotateCcw size={14} color="#0068A0" />
                  ) : (
                    <FileText size={14} color="#0068A0" />
                  )
                }
                onPress={() => invoiceMutation.mutate()}
              />
            )}
          </View>

          {/* Actions */}
          <View className="gap-2.5">
            {canConfirmDelivery ? (
              <Button
                title="Đã nhận được hàng"
                icon={<Check size={16} color="#FFFFFF" />}
                loading={confirmDeliveryMutation.isPending}
                onPress={handleConfirmDeliveryPress}
              />
            ) : null}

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
                      orderNumber: order.orderNumber || '',
                      amount:
                        order.payment?.amount !== null && order.payment?.amount > 0
                          ? String(order.payment.amount)
                          : '',
                    },
                  })
                }
              />
            ) : canPayOrderWithVnpay(order) ? (
              <View className="flex-row items-start gap-2 rounded-card border border-amber-200 bg-amber-50 p-3">
                <AlertCircle size={15} color="#D97706" />
                <Text className="flex-1 text-xs leading-5 text-amber-800">
                  Hệ thống đang khởi tạo mã giao dịch VNPAY cho đơn hàng này. Vui lòng kéo xuống làm mới sau giây lát.
                </Text>
              </View>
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
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1 justify-end bg-black/40"
        >
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel="Đóng hộp chọn lý do hủy đơn"
            onPress={() => setCancelModalVisible(false)}
          />
          <SafeAreaView
            edges={['bottom']}
            className="max-h-[85%] rounded-t-2xl bg-white px-4 pb-6 pt-4"
          >
            <View className="flex-row items-center justify-between border-b border-taca-border pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Chọn lý do hủy đơn
              </Text>
              <Pressable
                onPress={() => setCancelModalVisible(false)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <X size={20} color="#475569" />
              </Pressable>
            </View>

            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingTop: 12, paddingBottom: 8 }}
            >
              <View className="gap-2">
                {CANCEL_ORDER_REASONS.map((r) => {
                  const active = selectedReason === r.code;
                  return (
                    <Pressable
                      key={r.code}
                      onPress={() => {
                        setSelectedReason(r.code);
                      }}
                      accessibilityRole="radio"
                      accessibilityLabel={r.label}
                      accessibilityState={{ checked: active }}
                      className={`min-h-[44px] flex-row items-center justify-between rounded-control border p-3 active:opacity-80 ${
                        active
                          ? 'border-taca-buyer bg-taca-buyer-light/40'
                          : 'border-taca-border bg-white'
                      }`}
                    >
                      <Text className="flex-1 pr-2 text-xs font-medium text-taca-text-main">
                        {r.label}
                      </Text>
                      {active ? <Check size={16} color="#0068A0" /> : null}
                    </Pressable>
                  );
                })}
              </View>

              {selectedReason === 'OTHER' ? (
                <View className="mt-3">
                  <Text className="mb-1 text-xs font-semibold text-taca-text-main">
                    Nhập lý do cụ thể (tùy chọn)
                  </Text>
                  <TextInput
                    value={customCancelReason}
                    onChangeText={(text) => {
                      setCustomCancelReason(text);
                    }}
                    multiline
                    maxLength={500}
                    numberOfLines={3}
                    textAlignVertical="top"
                    placeholder="Mô tả lý do bạn muốn hủy đơn hàng..."
                    placeholderTextColor="#94A3B8"
                    accessibilityLabel="Nhập lý do hủy đơn cụ thể"
                    className="max-h-[140px] min-h-[76px] rounded-control border border-taca-border bg-taca-surface p-3 text-xs text-taca-text-main"
                  />
                </View>
              ) : null}
            </ScrollView>

            <View className="mt-3 border-t border-slate-100 pt-3">
              <Button
                title="Xác nhận hủy đơn"
                loading={cancelMutation.isPending}
                onPress={() => cancelMutation.mutate()}
              />
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
