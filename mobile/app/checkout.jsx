import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Banknote,
  Check,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  MapPin,
  Package,
  Store,
  Ticket,
  Truck,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../src/components/ui';
import { useMobileCheckout } from '../src/features/orders/hooks/useMobileCheckout';
import { formatPhoneDisplay } from '../../shared/utils/phone';
import { getCarrierDisplayName } from '../../shared/utils/shipment';
import {
  formatAddressSummary,
} from '../src/features/account/services/account-mapper';
import { formatCheckoutWarning } from '../src/features/orders/services/order-mapper';
import { getSafeErrorMessage, isMockMode } from '../src/lib/api';
import { formatCurrencyVnd } from '../src/lib/format';
import { safeGoBack } from '../src/lib/navigation';
import { useAuth } from '../src/providers/AuthProvider';

export default function CheckoutScreen() {
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="text-base font-bold text-taca-text-main">Thanh toán</Text>
          <View className="h-11 w-11" />
        </View>
        <EmptyState
          title="Đăng nhập để thanh toán"
          description="Vui lòng đăng nhập tài khoản Taca để xem báo giá và hoàn tất đặt hàng."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  return <CheckoutScreenContent key={userScopeKey} userScopeKey={userScopeKey} />;
}

function CheckoutScreenContent({ userScopeKey }) {
  const {
    isLoadingCart,
    isCartError,
    cartErrorObj,
    refetchCart,
    isLoadingAddresses,
    isAddressesError,
    addressesErrorObj,
    refetchAddresses,
    isVouchersError,
    isFetchingVouchers,
    refetchVouchers,
    isPreviewing,
    isPreviewError,
    hasValidPreview,
    previewErrorObj,
    refetchPreview,
    addresses,
    availableVouchers,
    degradedFreeshipFallback,
    preview,
    router,
    checkoutItems,
    subOrderGroups,
    itemWarningsById,
    hasBlockingPreviewWarnings,
    pendingRecovery,
    dismissRecovery,
    setSelectedAddressIdOverride,
    addressModalVisible,
    setAddressModalVisible,
    voucherModalVisible,
    setVoucherModalVisible,
    setSelectedVoucherIds,
    voucherCodeInput,
    setVoucherCodeInput,
    voucherCodeError,
    setVoucherCodeError,
    voucherCandidates,
    validateVoucherMutation,
    handleValidateVoucherCode,
    handleSelectVoucherCandidate,
    paymentMethod,
    setPaymentMethod,
    codDisabled,
    isQuoteExpired,
    hasValidQuote,
    submitError,
    selectedAddress,
    voucherEval,
    draftVoucherEval,
    displayTotals,
    checkoutMutation,
    handleOpenVoucherModal,
    handleToggleDraftVoucher,
    handlePlaceOrder,
  } = useMobileCheckout({ userScopeKey });

  const itemsById = {};
  checkoutItems.forEach((item) => {
    const key = String(item.itemId || item.id || '').trim();
    if (key) itemsById[key] = item;
  });

  if (isLoadingCart || isLoadingAddresses) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/(tabs)/cart')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="flex-1 text-center text-base font-bold text-taca-text-main">
            Thanh toán
          </Text>
          <View className="w-11" />
        </View>
        <LoadingState message="Đang chuẩn bị thông tin thanh toán..." />
      </SafeAreaView>
    );
  }

  if (isCartError) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/(tabs)/cart')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="flex-1 text-center text-base font-bold text-taca-text-main">
            Thanh toán
          </Text>
          <View className="w-11" />
        </View>
        <ErrorState
          title="Không thể tải giỏ hàng để thanh toán"
          message={getSafeErrorMessage(
            cartErrorObj,
            'Kết nối máy chủ giỏ hàng thất bại. Vui lòng thử lại.'
          )}
          onRetry={refetchCart}
        />
      </SafeAreaView>
    );
  }

  if (checkoutItems.length === 0) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/(tabs)/cart')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="flex-1 text-center text-base font-bold text-taca-text-main">
            Thanh toán
          </Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<Package size={26} color="#0068A0" />}
          title="Chưa chọn sản phẩm thanh toán"
          description="Quay lại giỏ hàng để chọn sản phẩm bạn muốn đặt mua."
          actionLabel="Về giỏ hàng"
          onAction={() => router.replace('/(tabs)/cart')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      {/* Header */}
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router, '/(tabs)/cart')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Xác nhận thanh toán
        </Text>
        <View className="w-11" />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 28 }}
        >
          {submitError ? (
            <View className="flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
              <AlertCircle size={17} color="#E11D48" />
              <Text className="flex-1 text-xs leading-5 text-taca-sale">
                {submitError}
              </Text>
            </View>
          ) : null}

          {isPreviewError && !isMockMode() ? (
            <View className="flex-row items-center justify-between gap-2 rounded-card border border-amber-200 bg-amber-50 p-3">
              <Text className="flex-1 text-xs leading-4 text-amber-800">
                {getSafeErrorMessage(
                  previewErrorObj,
                  'Chưa thể tải tạm tính từ máy chủ. Nhấn thử lại trước khi đặt hàng.'
                )}
              </Text>
              <Pressable
                onPress={() => refetchPreview()}
                className="rounded-control bg-white px-2.5 py-1.5"
              >
                <Text className="text-xs font-bold text-taca-buyer">Thử lại</Text>
              </Pressable>
            </View>
          ) : null}

          {pendingRecovery ? (
            <View className="gap-2 rounded-card border border-sky-200 bg-sky-50 p-3">
              <View className="flex-row items-start justify-between gap-2">
                <Text className="flex-1 text-xs font-semibold leading-4 text-taca-buyer">
                  Bạn có phiên thanh toán VNPAY đang chờ xử lý gần đây.
                </Text>
                <Pressable onPress={dismissRecovery} hitSlop={8}>
                  <X size={15} color="#0068A0" />
                </Pressable>
              </View>
              <View className="flex-row gap-2">
                <Pressable
                  onPress={() => {
                    if (pendingRecovery.paymentId) {
                      router.push({
                        pathname: '/payment/vnpay',
                        params: {
                          paymentId: pendingRecovery.paymentId,
                          checkoutGroupId: pendingRecovery.checkoutGroupId || '',
                          orderId: pendingRecovery.orderId || '',
                          orderNumber: pendingRecovery.orderNumber || '',
                          ...(pendingRecovery.ordersJson
                            ? { ordersJson: pendingRecovery.ordersJson }
                            : {}),
                          expiresAt: pendingRecovery.expiresAt || '',
                        },
                      });
                    } else if (pendingRecovery.checkoutGroupId) {
                      router.push({
                        pathname: '/payment/result',
                        params: {
                          status: 'PENDING',
                          method: 'VNPAY',
                          reason: 'RETRY_LATER',
                          checkoutGroupId: pendingRecovery.checkoutGroupId,
                          orderId: pendingRecovery.orderId || '',
                          orderNumber: pendingRecovery.orderNumber || '',
                          ...(pendingRecovery.ordersJson
                            ? { ordersJson: pendingRecovery.ordersJson }
                            : {}),
                          expiresAt: pendingRecovery.expiresAt || '',
                        },
                      });
                    }
                  }}
                  className="rounded-control bg-taca-buyer px-3 py-1.5"
                >
                  <Text className="text-xs font-bold text-white">Tiếp tục thanh toán</Text>
                </Pressable>
                <Pressable
                  onPress={() => {
                    dismissRecovery();
                    router.push('/(tabs)/orders');
                  }}
                  className="rounded-control border border-sky-300 bg-white px-3 py-1.5"
                >
                  <Text className="text-xs font-semibold text-taca-buyer">Xem đơn hàng</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {!isMockMode() && !isPreviewing && !isPreviewError && preview && !preview.blocked && (isQuoteExpired || (!preview.quoteToken && !hasBlockingPreviewWarnings)) ? (
            <View className="flex-row items-center justify-between gap-2 rounded-card border border-amber-200 bg-amber-50 p-3">
              <Text className="flex-1 text-xs leading-4 text-amber-800">
                {isQuoteExpired
                  ? 'Báo giá đơn hàng đã hết hạn. Vui lòng cập nhật báo giá mới trước khi đặt hàng.'
                  : 'Chưa nhận được mã báo giá hợp lệ từ máy chủ. Vui lòng cập nhật báo giá.'}
              </Text>
              <Pressable
                onPress={() => refetchPreview()}
                className="rounded-control bg-white px-2.5 py-1.5"
              >
                <Text className="text-xs font-bold text-taca-buyer">Cập nhật báo giá</Text>
              </Pressable>
            </View>
          ) : null}

          {Array.isArray(displayTotals.warnings) && displayTotals.warnings.length > 0 ? (
            <View className="rounded-card border border-amber-200 bg-amber-50 p-3">
              <Text className="text-xs font-bold text-amber-800">
                {hasBlockingPreviewWarnings
                  ? 'Không thể đặt hàng — vui lòng xử lý các mục sau'
                  : 'Lưu ý trước khi đặt hàng'}
              </Text>
              {displayTotals.warnings.map((w, idx) => (
                <Text key={idx} className="mt-1 text-xs leading-4 text-amber-700">
                  • {formatCheckoutWarning(w, { itemsById })}
                </Text>
              ))}
              {hasBlockingPreviewWarnings ? (
                <Pressable
                  onPress={() => router.replace('/(tabs)/cart')}
                  className="mt-2.5 self-start rounded-control border border-amber-300 bg-white px-3 py-1.5"
                >
                  <Text className="text-xs font-bold text-amber-800">
                    Quay lại giỏ hàng để chỉnh sửa
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {isAddressesError ? (
            <View className="flex-row items-center justify-between gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
              <Text className="flex-1 text-xs leading-4 text-taca-sale">
                {getSafeErrorMessage(
                  addressesErrorObj,
                  'Không thể tải danh sách địa chỉ nhận hàng.'
                )}
              </Text>
              <Pressable
                onPress={() => refetchAddresses()}
                className="rounded-control bg-white px-2.5 py-1.5"
              >
                <Text className="text-xs font-bold text-taca-buyer">Thử lại</Text>
              </Pressable>
            </View>
          ) : null}

          {isVouchersError ? (
            <View className="flex-row items-center justify-between gap-2 rounded-card border border-amber-200 bg-amber-50 p-3">
              <Text className="flex-1 text-xs leading-4 text-amber-800">
                Chưa thể tải danh sách mã giảm giá từ máy chủ.
              </Text>
              <Pressable
                onPress={() => refetchVouchers()}
                className="rounded-control bg-white px-2.5 py-1.5"
              >
                <Text className="text-xs font-bold text-taca-buyer">Thử lại</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Địa chỉ nhận hàng */}
          <Pressable
            onPress={() =>
              addresses.length > 0
                ? setAddressModalVisible(true)
                : router.push('/account/addresses')
            }
            className="rounded-card border border-taca-border bg-white p-4"
          >
            <View className="flex-row items-center justify-between">
              <View className="flex-row items-center gap-2">
                <MapPin size={17} color="#0068A0" />
                <Text className="text-xs font-bold uppercase tracking-wide text-taca-buyer">
                  Địa chỉ nhận hàng
                </Text>
              </View>
              <ChevronRight size={17} color="#94A3B8" />
            </View>

            {selectedAddress ? (
              <View className="mt-2">
                <Text className="text-sm font-bold text-taca-text-main">
                  {selectedAddress.recipient} · {formatPhoneDisplay(selectedAddress.phone)}
                </Text>
                <Text className="mt-1 text-xs leading-5 text-taca-text-muted">
                  {formatAddressSummary(selectedAddress)}
                </Text>
              </View>
            ) : (
              <Text className="mt-2 text-xs font-medium text-taca-sale">
                Bạn chưa có địa chỉ nhận hàng. Chạm để thêm địa chỉ mới.
              </Text>
            )}
          </Pressable>

          {/* Sản phẩm & Vận chuyển tách theo từng đơn con / Shop */}
          {subOrderGroups.length > 1 ? (
            <View className="flex-row items-center justify-between px-1">
              <Text className="text-xs font-bold text-taca-text-main">
                Sản phẩm & Vận chuyển
              </Text>
              <Badge label={`${subOrderGroups.length} đơn hàng con`} variant="info" />
            </View>
          ) : null}

          {subOrderGroups.map((group, groupIndex) => (
            <View
              key={group.key}
              className="overflow-hidden rounded-card border border-taca-border bg-white"
            >
              <View className="flex-row items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
                <View className="flex-1 flex-row items-center gap-2">
                  <Store size={15} color="#0068A0" />
                  <Text numberOfLines={1} className="flex-1 text-[13px] font-bold text-taca-text-main">
                    {group.shopName}
                  </Text>
                </View>
                {subOrderGroups.length > 1 ? (
                  <Text className="text-[11px] font-semibold text-taca-text-muted">
                    Đơn {groupIndex + 1}/{subOrderGroups.length}
                  </Text>
                ) : null}
              </View>

              {group.items.map((item, idx) => {
                const lineItemId = String(item.itemId || item.id || '').trim();
                const lineWarnings =
                  lineItemId && itemWarningsById instanceof Map
                    ? itemWarningsById.get(lineItemId) || []
                    : [];
                return (
                <View
                  key={item.id}
                  className={`flex-row items-center gap-3 px-4 py-3 ${
                    idx > 0 ? 'border-t border-slate-100' : ''
                  }`}
                >
                  <View className="h-16 w-16 items-center justify-center overflow-hidden rounded-control border border-slate-100 bg-taca-surface">
                    {item.image ? (
                      <Image
                        source={{ uri: item.image }}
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
                    <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                      {item.variant}
                    </Text>
                    {lineWarnings.length > 0 ? (
                      <View className="mt-1 flex-row flex-wrap gap-1">
                        {lineWarnings.map((warning) => (
                          <Badge
                            key={`${lineItemId}-${warning.code}`}
                            label={warning.label}
                            variant={warning.severity === 'danger' ? 'danger' : 'warning'}
                          />
                        ))}
                      </View>
                    ) : null}
                    <View className="mt-1.5 flex-row items-center justify-between">
                      <Text className="text-xs font-bold text-taca-sale">
                        {formatCurrencyVnd(item.price)}
                      </Text>
                      <Text className="text-xs font-semibold text-taca-text-muted">
                        ×{item.quantity}
                      </Text>
                    </View>
                  </View>
                </View>
                );
              })}

              {hasValidPreview && (group.hasServerShippingFee || group.grandTotal !== null) ? (
                <View className="gap-1.5 border-t border-slate-100 bg-taca-surface/70 px-4 py-2.5">
                  {group.hasServerShippingFee ? (
                    <View className="flex-row items-center justify-between gap-2">
                      <View className="flex-1 flex-row items-center gap-1.5">
                        <Truck size={13} color="#059669" />
                        <Text numberOfLines={2} className="flex-1 text-[11px] text-taca-text-muted">
                          Vận chuyển
                          {group.carrier ? ` (${getCarrierDisplayName(group.carrier)})` : ''}
                          {group.estimate?.min_days != null && group.estimate?.max_days != null
                            ? ` · ${group.estimate.min_days}–${group.estimate.max_days} ngày`
                            : ''}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-1">
                        <Text
                          className={`text-xs font-semibold ${
                            (group.netShippingFee ?? group.shippingFee) === 0
                              ? 'text-emerald-600'
                              : 'text-taca-text-main'
                          }`}
                        >
                          {(group.netShippingFee ?? group.shippingFee) === 0
                            ? 'Miễn phí'
                            : formatCurrencyVnd(group.netShippingFee ?? group.shippingFee)}
                        </Text>
                        {group.freeshipDiscount > 0 && group.shippingFee > 0 ? (
                          <Text className="text-[10px] text-slate-400 line-through">
                            {formatCurrencyVnd(group.shippingFee)}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ) : null}
                  {group.grandTotal !== null && subOrderGroups.length > 1 ? (
                    <View className="flex-row items-center justify-between pt-1">
                      <Text className="text-xs font-semibold text-taca-text-main">
                        Tổng đơn con
                      </Text>
                      <Text className="text-xs font-bold text-taca-sale">
                        {formatCurrencyVnd(group.grandTotal)}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          ))}

          {/* Taca Voucher (CHK-01) */}
          <Pressable
            onPress={handleOpenVoucherModal}
            className="flex-row items-center justify-between rounded-card border border-taca-border bg-white p-4"
          >
            <View className="flex-1 flex-row items-center gap-2.5 pr-2">
              <Ticket size={18} color="#E11D48" />
              <View className="flex-1">
                <Text className="text-sm font-bold text-taca-text-main">
                  Taca Voucher & Freeship
                </Text>
                <Text className="mt-0.5 text-xs text-taca-text-muted">
                  {voucherEval.appliedVoucherIds.length > 0
                    ? voucherEval.totalSavings > 0
                      ? `Đang áp dụng ${voucherEval.appliedVoucherIds.length} mã · Ước tính giảm ${formatCurrencyVnd(voucherEval.totalSavings)}`
                      : `Đang áp dụng ${voucherEval.appliedVoucherIds.length} mã ưu đãi`
                    : availableVouchers.length > 0
                      ? 'Cộng dồn tối đa 1 mã Sàn + 1 Freeship + 1 mã Shop'
                      : 'Hiện chưa có mã khả dụng'}
                </Text>
                {voucherEval.appliedVoucherIds.length > 0 ? (
                  <View className="mt-1.5 flex-row flex-wrap gap-1.5">
                    {[
                      ...(voucherEval.activeShopVouchers || []).map((v) => ({
                        key: `shop-${v.id}`,
                        label: v.code,
                        bg: 'bg-rose-50 border-rose-200',
                        text: 'text-rose-700',
                      })),
                      ...(voucherEval.activePlatform
                        ? [
                            {
                              key: `plat-${voucherEval.activePlatform.id}`,
                              label: voucherEval.activePlatform.code,
                              bg: 'bg-indigo-50 border-indigo-200',
                              text: 'text-indigo-700',
                            },
                          ]
                        : []),
                      ...(voucherEval.activeFreeship
                        ? [
                            {
                              key: `ship-${voucherEval.activeFreeship.id}`,
                              label: voucherEval.activeFreeship.code,
                              bg: 'bg-emerald-50 border-emerald-200',
                              text: 'text-emerald-700',
                            },
                          ]
                        : []),
                    ]
                      .filter((chip) => chip.label)
                      .map((chip) => (
                        <View
                          key={chip.key}
                          className={`rounded border px-2 py-0.5 ${chip.bg}`}
                        >
                          <Text className={`text-[10px] font-bold ${chip.text}`}>
                            {chip.label}
                          </Text>
                        </View>
                      ))}
                  </View>
                ) : null}
              </View>
            </View>
            <ChevronRight size={17} color="#94A3B8" />
          </Pressable>

          {/* Phương thức thanh toán */}
          <View className="gap-2.5 rounded-card border border-taca-border bg-white p-4">
            <Text className="text-sm font-bold text-taca-text-main">
              Phương thức thanh toán
            </Text>

            {[
              {
                id: 'COD',
                title: 'Thanh toán khi nhận hàng (COD)',
                subtitle: 'Trả tiền mặt trực tiếp cho đơn vị vận chuyển',
                Icon: Banknote,
                color: '#10A048',
              },
              {
                id: 'VNPAY',
                title: 'Thanh toán qua VNPAY QR / Ngân hàng',
                subtitle: 'Xác nhận giao dịch tức thì qua cổng VNPAY',
                Icon: CreditCard,
                color: '#0068A0',
              },
            ].map((opt) => {
              const isDisabled = opt.id === 'COD' && codDisabled;
              const selected = paymentMethod === opt.id;
              const IconComp = opt.Icon;
              return (
                <Pressable
                  key={opt.id}
                  disabled={isDisabled}
                  onPress={() => {
                    if (!isDisabled) setPaymentMethod(opt.id);
                  }}
                  accessibilityRole="radio"
                  accessibilityLabel={`${opt.title}${isDisabled ? ', không khả dụng' : ''}`}
                  accessibilityState={{ checked: selected, disabled: isDisabled }}
                  className={`flex-row items-center gap-3 rounded-control border p-3 active:opacity-85 ${
                    isDisabled
                      ? 'border-slate-200 bg-slate-100 opacity-60'
                      : selected
                        ? 'border-taca-buyer bg-taca-buyer-light/40'
                        : 'border-taca-border bg-white'
                  }`}
                >
                  <View className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface">
                    <IconComp size={18} color={isDisabled ? '#94A3B8' : opt.color} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-bold text-taca-text-main">
                      {opt.title}{isDisabled ? ' (Không khả dụng)' : ''}
                    </Text>
                    <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                      {opt.subtitle}
                    </Text>
                  </View>
                  <View
                    className={`h-5 w-5 items-center justify-center rounded-full border ${
                      selected
                        ? 'border-taca-buyer bg-taca-buyer'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {selected ? <Check size={12} color="#FFFFFF" strokeWidth={3} /> : null}
                  </View>
                </Pressable>
              );
            })}

            {codDisabled ? (
              <View className="flex-row items-start gap-2 rounded-control border border-amber-200 bg-amber-50 p-2.5">
                <AlertCircle size={15} color="#D97706" />
                <Text className="flex-1 text-[11px] leading-4 text-amber-800">
                  Một số gian hàng trong đơn hàng này không hỗ trợ COD. Hệ thống đã tự động chuyển sang VNPAY.
                </Text>
              </View>
            ) : null}
          </View>

          {/* Chi tiết thanh toán (checkout.md §3.2) */}
          <View className="gap-2 rounded-card border border-taca-border bg-white p-4">
            <Text className="text-sm font-bold text-taca-text-main">
              Chi tiết thanh toán
            </Text>
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">
                Tạm tính ({checkoutItems.length} sản phẩm)
              </Text>
              <Text className="text-xs font-semibold text-taca-text-main">
                {formatCurrencyVnd(displayTotals.subtotal)}
              </Text>
            </View>
            <View className="flex-row justify-between">
              <Text className="text-xs text-taca-text-muted">
                {hasValidPreview && displayTotals.freeshipDiscount > 0
                  ? 'Phí vận chuyển (gốc)'
                  : 'Phí vận chuyển'}
              </Text>
              <Text
                className={`text-xs font-semibold ${
                  hasValidPreview &&
                  displayTotals.freeshipDiscount === 0 &&
                  (displayTotals.netShippingFee ?? displayTotals.shippingFee) === 0
                    ? 'text-emerald-600'
                    : 'text-taca-text-main'
                }`}
              >
                {!isMockMode() && !hasValidPreview
                  ? isPreviewing
                    ? 'Đang tính...'
                    : 'Chưa xác định'
                  : (displayTotals.netShippingFee ?? displayTotals.shippingFee) === null ||
                      (displayTotals.netShippingFee ?? displayTotals.shippingFee) === undefined
                    ? 'Chưa xác định'
                    : displayTotals.freeshipDiscount > 0
                      ? formatCurrencyVnd(displayTotals.shippingFee ?? 0)
                      : (displayTotals.netShippingFee ?? displayTotals.shippingFee) === 0
                        ? 'Miễn phí'
                        : formatCurrencyVnd(
                            displayTotals.netShippingFee ?? displayTotals.shippingFee
                          )}
              </Text>
            </View>
            {hasValidPreview &&
            (displayTotals.shopDiscount > 0 ||
              displayTotals.platformDiscount > 0 ||
              displayTotals.freeshipDiscount > 0) ? (
              <>
                {displayTotals.shopDiscount > 0 ? (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-emerald-700">
                      Giảm giá cửa hàng
                    </Text>
                    <Text className="text-xs font-semibold text-emerald-600">
                      -{formatCurrencyVnd(displayTotals.shopDiscount)}
                    </Text>
                  </View>
                ) : null}
                {displayTotals.platformDiscount > 0 ? (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-emerald-700">
                      Voucher Taca toàn sàn
                    </Text>
                    <Text className="text-xs font-semibold text-emerald-600">
                      -{formatCurrencyVnd(displayTotals.platformDiscount)}
                    </Text>
                  </View>
                ) : null}
                {displayTotals.freeshipDiscount > 0 ? (
                  <View className="flex-row justify-between">
                    <Text className="text-xs text-emerald-700">
                      Hỗ trợ phí vận chuyển
                    </Text>
                    <Text className="text-xs font-semibold text-emerald-600">
                      -{formatCurrencyVnd(displayTotals.freeshipDiscount)}
                    </Text>
                  </View>
                ) : null}
              </>
            ) : hasValidPreview && displayTotals.voucherDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-emerald-700">
                  Giảm giá voucher
                </Text>
                <Text className="text-xs font-semibold text-emerald-600">
                  -{formatCurrencyVnd(displayTotals.voucherDiscount)}
                </Text>
              </View>
            ) : null}
            <View className="mt-1 flex-row justify-between border-t border-slate-100 pt-2.5">
              <Text className="text-sm font-bold text-taca-text-main">
                Tổng thanh toán
              </Text>
              <Text className="text-base font-bold text-taca-sale">
                {!isMockMode() && !hasValidPreview
                  ? isPreviewing
                    ? 'Đang tạm tính...'
                    : 'Chưa xác định'
                  : formatCurrencyVnd(displayTotals.grandTotal)}
              </Text>
            </View>
            {displayTotals.tax > 0 ? (
              <Text className="text-right text-[11px] text-slate-400">
                Đã bao gồm VAT ({formatCurrencyVnd(displayTotals.tax)})
              </Text>
            ) : null}
          </View>
        </ScrollView>

        {/* Sticky Place Order Bar */}
        <View className="border-t border-taca-border bg-white px-4 py-3">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="text-[11px] text-taca-text-muted">
                Tổng thanh toán
              </Text>
              <Text className="text-lg font-bold text-taca-sale">
                {!isMockMode() && !hasValidPreview
                  ? isPreviewing
                    ? 'Đang tạm tính...'
                    : 'Chưa xác định'
                  : formatCurrencyVnd(displayTotals.grandTotal)}
              </Text>
            </View>
            <View className="min-w-[164px] shrink-0">
              <Button
                title={
                  isPreviewing && !isMockMode()
                    ? 'Đang tạm tính...'
                    : isQuoteExpired
                      ? 'Báo giá hết hạn'
                      : paymentMethod === 'VNPAY'
                        ? 'Đặt hàng VNPAY'
                        : 'Đặt hàng'
                }
                loading={checkoutMutation.isPending}
                disabled={
                  checkoutMutation.isPending ||
                  hasBlockingPreviewWarnings ||
                  (!isMockMode() && (isPreviewing || isPreviewError || !hasValidQuote))
                }
                className="px-3"
                onPress={handlePlaceOrder}
              />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>

      {/* Modal chọn địa chỉ */}
      <Modal
        visible={addressModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setAddressModalVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/40">
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel="Đóng hộp chọn địa chỉ"
            onPress={() => setAddressModalVisible(false)}
          />
          <SafeAreaView edges={['bottom']} className="max-h-[75%] rounded-t-2xl bg-white pb-6 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Chọn địa chỉ nhận hàng
              </Text>
              <Pressable
                onPress={() => setAddressModalVisible(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <X size={20} color="#475569" />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
              {addresses.map((addr) => {
                const active = selectedAddress?.id === addr.id;
                return (
                  <Pressable
                    key={addr.id}
                    onPress={() => {
                      setSelectedAddressIdOverride(addr.id);
                      setAddressModalVisible(false);
                    }}
                    className={`rounded-card border p-3.5 ${
                      active
                        ? 'border-taca-buyer bg-taca-buyer-light/40'
                        : 'border-taca-border bg-white'
                    }`}
                  >
                    <View className="flex-row items-center justify-between">
                      <Text className="text-sm font-bold text-taca-text-main">
                        {addr.recipient} · {formatPhoneDisplay(addr.phone)}
                      </Text>
                      {addr.is_default ? <Badge label="Mặc định" variant="info" /> : null}
                    </View>
                    <Text className="mt-1 text-xs leading-5 text-taca-text-muted">
                      {formatAddressSummary(addr)}
                    </Text>
                  </Pressable>
                );
              })}
              <Button
                title="Quản lý / Thêm địa chỉ mới"
                variant="outline"
                onPress={() => {
                  setAddressModalVisible(false);
                  router.push('/account/addresses');
                }}
              />
            </ScrollView>
          </SafeAreaView>
        </View>
      </Modal>

      {/* Modal chọn Voucher (CHK-01) */}
      <Modal
        visible={voucherModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setVoucherModalVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          className="flex-1 justify-end bg-black/40"
        >
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel="Đóng hộp chọn voucher"
            onPress={() => setVoucherModalVisible(false)}
          />
          <SafeAreaView edges={['bottom']} className="max-h-[78%] rounded-t-2xl bg-white pb-6 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
              <View>
                <Text className="text-base font-bold text-taca-text-main">
                  Chọn Taca Voucher
                </Text>
                <Text className="text-[11px] text-taca-text-muted">
                  Tối đa 1 Voucher Sàn + 1 Freeship + 1 Voucher mỗi Shop
                </Text>
              </View>
              <Pressable
                onPress={() => setVoucherModalVisible(false)}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <X size={20} color="#475569" />
              </Pressable>
            </View>

            {degradedFreeshipFallback ? (
              <View className="border-b border-amber-200 bg-amber-50 px-4 py-2">
                <Text className="text-[11px] leading-4 text-amber-800">
                  Danh sách mã miễn phí vận chuyển đang tạm bảo trì. Bạn vẫn có thể áp dụng Voucher Sàn và Voucher Shop bình thường.
                </Text>
              </View>
            ) : null}

            <View className="border-b border-taca-border px-4 py-3">
              <View className="flex-row items-center gap-2">
                <TextInput
                  value={voucherCodeInput}
                  onChangeText={(text) => {
                    setVoucherCodeInput(text);
                    if (voucherCodeError) setVoucherCodeError('');
                  }}
                  placeholder="Nhập mã giảm giá (VD: TACA50K)"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="characters"
                  returnKeyType="done"
                  onSubmitEditing={handleValidateVoucherCode}
                  className="h-10 flex-1 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-semibold text-taca-text-main"
                />
                <View className="w-24">
                  <Button
                    title="Áp dụng"
                    size="sm"
                    loading={validateVoucherMutation.isPending}
                    onPress={handleValidateVoucherCode}
                  />
                </View>
              </View>
              {voucherCodeError ? (
                <Text className="mt-1.5 text-[11px] font-medium text-rose-600">
                  {voucherCodeError}
                </Text>
              ) : null}
              {voucherCandidates.length > 0 ? (
                <View className="mt-2 gap-1.5">
                  {voucherCandidates.map((cand) => (
                    <Pressable
                      key={cand.id}
                      disabled={validateVoucherMutation.isPending}
                      onPress={() => handleSelectVoucherCandidate(cand)}
                      className="flex-row items-center justify-between rounded-control border border-taca-buyer/40 bg-taca-buyer-light/30 px-3 py-2"
                    >
                      <View className="flex-1 pr-2">
                        <Text className="text-xs font-bold text-taca-text-main">
                          {(voucherCodeInput || cand.code || '').trim().toUpperCase()} ·{' '}
                          {cand.shopName || 'Cửa hàng'}
                        </Text>
                        <Text className="text-[11px] text-taca-text-muted">
                          {cand.title}
                        </Text>
                      </View>
                      <Text className="text-xs font-bold text-taca-buyer">Chọn</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ padding: 16, gap: 10 }}
            >
              {isFetchingVouchers && draftVoucherEval.vouchers.length === 0 ? (
                <LoadingState message="Đang tải danh sách mã giảm giá..." />
              ) : isVouchersError && draftVoucherEval.vouchers.length === 0 ? (
                <ErrorState
                  title="Không thể tải danh sách voucher"
                  message="Vui lòng kiểm tra kết nối mạng và thử tải lại."
                  onRetry={refetchVouchers}
                />
              ) : draftVoucherEval.vouchers.length === 0 ? (
                <Text className="py-6 text-center text-xs text-taca-text-muted">
                  Hiện chưa có mã giảm giá khả dụng cho đơn hàng này.
                </Text>
              ) : (
                draftVoucherEval.vouchers.map((v) => (
                  <Pressable
                    key={v.id}
                    disabled={!v.eligible}
                    onPress={() => handleToggleDraftVoucher(v)}
                    className={`flex-row items-center gap-3 rounded-card border p-3.5 ${
                      v.selected
                        ? 'border-taca-buyer bg-taca-buyer-light/40'
                        : 'border-taca-border bg-white'
                    } ${!v.eligible ? 'opacity-60' : ''}`}
                  >
                    <View className="flex-1">
                      <View className="flex-row items-center gap-2">
                        <Badge
                          label={v.code}
                          variant={
                            v.scope === 'FREESHIP'
                              ? 'success'
                              : v.scope === 'SHOP'
                                ? 'info'
                                : 'danger'
                          }
                        />
                        <Badge
                          label={
                            v.scope === 'FREESHIP'
                              ? 'Freeship'
                              : v.scope === 'SHOP'
                                ? 'Voucher Shop'
                                : 'Voucher Sàn'
                          }
                          variant="neutral"
                        />
                      </View>
                      <Text className="mt-1.5 text-xs font-bold text-taca-text-main">
                        {v.title}
                      </Text>
                      <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                        {v.eligible ? v.subtitle : v.ineligibleReason}
                      </Text>
                    </View>
                    <View
                      className={`h-5 w-5 items-center justify-center rounded border ${
                        v.selected
                          ? 'border-taca-buyer bg-taca-buyer'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {v.selected ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
                    </View>
                  </Pressable>
                ))
              )}
            </ScrollView>

            <View className="border-t border-taca-border px-4 pt-3">
              {draftVoucherEval.totalSavings > 0 ? (
                <Text className="mb-2 text-center text-xs font-semibold text-emerald-700">
                  Tiết kiệm ước tính: {formatCurrencyVnd(draftVoucherEval.totalSavings)}
                </Text>
              ) : (
                <Text className="mb-2 text-center text-[11px] text-taca-text-muted">
                  Mức giảm chính thức sẽ được máy chủ tạm tính ở bước Thanh toán
                </Text>
              )}
              <Button
                title="Xác nhận"
                onPress={() => {
                  setSelectedVoucherIds(draftVoucherEval.appliedVoucherIds);
                  setVoucherModalVisible(false);
                }}
              />
            </View>
          </SafeAreaView>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}
