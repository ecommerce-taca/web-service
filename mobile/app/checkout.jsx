import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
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
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  LoadingState,
} from '../src/components/ui';
import { formatAddressSummary } from '../src/features/account/services/account-mapper';
import { addressApi } from '../src/features/account/services/address.api';
import { CART_QUERY_KEY, useCart } from '../src/features/cart/hooks/useCart';
import { groupCartItemsByShop } from '../src/features/cart/services/cart-mapper';
import { ORDERS_PENDING_COUNT_KEY } from '../src/features/orders/hooks/useOrders';
import { orderApi } from '../src/features/orders/services/order.api';
import {
  createCheckoutIdempotencyKey,
  evaluateVoucherSelection,
  formatCheckoutSubmitError,
  formatCheckoutWarning,
  resolveCheckoutNextRoute,
  shouldPreserveCheckoutIdempotencyKey,
} from '../src/features/orders/services/order-mapper';
import { getSafeErrorMessage, isMockMode } from '../src/lib/api';
import { formatCurrencyVnd, formatPriceVnd } from '../src/lib/format';
import { useAuth } from '../src/providers/AuthProvider';

export default function CheckoutScreen() {
  const { user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  return <CheckoutScreenContent key={userScopeKey} userScopeKey={userScopeKey} />;
}

function CheckoutScreenContent({ userScopeKey }) {
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();

  const { cartId, items: cartItems, isLoading: isLoadingCart } = useCart();

  const requestedIds = useMemo(() => {
    const raw = typeof params.itemIds === 'string' ? params.itemIds : '';
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [params.itemIds]);

  const checkoutItems = useMemo(() => {
    const available = cartItems.filter((item) => item.available);
    if (requestedIds.length === 0) return available;
    const set = new Set(requestedIds);
    return available.filter((item) => set.has(item.id) || set.has(item.itemId));
  }, [cartItems, requestedIds]);

  const shopGroups = useMemo(
    () => groupCartItemsByShop(checkoutItems),
    [checkoutItems]
  );

  const [selectedAddressIdOverride, setSelectedAddressIdOverride] = useState(null);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [voucherModalVisible, setVoucherModalVisible] = useState(false);
  const [selectedVoucherIds, setSelectedVoucherIds] = useState([]);
  const [draftVoucherIds, setDraftVoucherIds] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState('COD'); // 'COD' | 'VNPAY'
  const [submitError, setSubmitError] = useState('');

  // Giữ Idempotency-Key ổn định theo payload cho retry an toàn
  const idempotencyRef = useRef({ fingerprint: '', key: '' });
  const submittingRef = useRef(false);

  const selectedItemIds = useMemo(
    () => checkoutItems.map((i) => i.itemId || i.id),
    [checkoutItems]
  );

  const shopSubtotals = useMemo(
    () =>
      checkoutItems.reduce((acc, item) => {
        if (item?.shopId) {
          acc[item.shopId] =
            (acc[item.shopId] || 0) + Number(item.lineTotal ?? item.price * item.quantity);
        }
        return acc;
      }, {}),
    [checkoutItems]
  );

  const {
    data: addresses = [],
    isLoading: isLoadingAddresses,
    isError: isAddressesError,
    error: addressesErrorObj,
    refetch: refetchAddresses,
  } = useQuery({
    queryKey: ['account', 'addresses', userScopeKey],
    queryFn: () => addressApi.getAddresses(),
  });

  const {
    data: availableVouchers = [],
    isError: isVouchersError,
    refetch: refetchVouchers,
  } = useQuery({
    queryKey: ['checkout', 'vouchers', userScopeKey, cartId || '', selectedItemIds.join(',')],
    queryFn: () =>
      orderApi.getAvailableVouchers({
        cartId,
        itemIds: selectedItemIds,
      }),
    enabled: checkoutItems.length > 0,
  });

  const selectedAddress = useMemo(() => {
    if (selectedAddressIdOverride) {
      const found = addresses.find((a) => a.id === selectedAddressIdOverride);
      if (found) return found;
    }
    return addresses.find((a) => a.is_default) || addresses[0] || null;
  }, [addresses, selectedAddressIdOverride]);

  const localSubtotal = useMemo(
    () =>
      checkoutItems.reduce(
        (sum, item) => sum + Number(item.lineTotal ?? item.price * item.quantity),
        0
      ),
    [checkoutItems]
  );

  const baseShippingFee = isMockMode() ? Math.max(1, shopGroups.length) * 35000 : 0;

  const voucherEval = useMemo(
    () =>
      evaluateVoucherSelection(
        availableVouchers,
        localSubtotal,
        baseShippingFee,
        selectedVoucherIds,
        { shopSubtotals }
      ),
    [availableVouchers, localSubtotal, baseShippingFee, selectedVoucherIds, shopSubtotals]
  );

  const draftVoucherEval = useMemo(
    () =>
      evaluateVoucherSelection(
        availableVouchers,
        localSubtotal,
        baseShippingFee,
        draftVoucherIds,
        { shopSubtotals }
      ),
    [availableVouchers, localSubtotal, baseShippingFee, draftVoucherIds, shopSubtotals]
  );

  const canRunPreview =
    checkoutItems.length > 0 &&
    (isMockMode() || (Boolean(cartId) && Boolean(selectedAddress?.id)));

  const {
    data: preview,
    isFetching: isPreviewing,
    isError: isPreviewError,
    error: previewErrorObj,
    refetch: refetchPreview,
  } = useQuery({
    queryKey: [
      'checkout',
      'preview',
      userScopeKey,
      cartId,
      selectedItemIds.join(','),
      selectedAddress?.id || '',
      voucherEval.appliedVoucherIds.join(','),
    ],
    queryFn: ({ signal }) =>
      orderApi.previewCheckout(
        {
          cartId,
          selectedItemIds,
          addressId: selectedAddress?.id || null,
          voucherIds: voucherEval.appliedVoucherIds,
          items: checkoutItems,
          vouchers: availableVouchers,
        },
        { signal }
      ),
    enabled: canRunPreview,
  });

  const displayTotals = preview || {
    subtotal: voucherEval.subtotal,
    shippingFee: isMockMode() ? voucherEval.shippingFee : 0,
    freeshipDiscount: voucherEval.freeshipDiscount,
    voucherDiscount: voucherEval.voucherDiscount,
    tax: 0,
    totalSavings: voucherEval.totalSavings,
    grandTotal: isMockMode() ? voucherEval.grandTotal : voucherEval.subtotal,
    warnings: [],
  };

  const checkoutMutation = useMutation({
    mutationFn: async () => {
      const fingerprint = JSON.stringify({
        userScopeKey,
        cartId,
        selectedItemIds,
        addressId: selectedAddress?.id,
        paymentMethod,
        vouchers: voucherEval.appliedVoucherIds,
      });
      if (idempotencyRef.current.fingerprint !== fingerprint || !idempotencyRef.current.key) {
        idempotencyRef.current = {
          fingerprint,
          key: createCheckoutIdempotencyKey(),
        };
      }

      return orderApi.submitCheckout(
        {
          cartId,
          selectedItemIds,
          addressId: selectedAddress?.id,
          addressSummary: selectedAddress
            ? {
                recipient_name: selectedAddress.recipient,
                phone: selectedAddress.phone,
                detail_address: formatAddressSummary(selectedAddress),
              }
            : null,
          paymentMethod,
          voucherIds: voucherEval.appliedVoucherIds,
          items: checkoutItems,
          previewTotals: displayTotals,
        },
        { idempotencyKey: idempotencyRef.current.key }
      );
    },
    onSuccess: (result) => {
      submittingRef.current = false;
      idempotencyRef.current = { fingerprint: '', key: '' };
      queryClient.invalidateQueries({ queryKey: CART_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });

      const nextRoute = resolveCheckoutNextRoute(
        result,
        paymentMethod,
        displayTotals.grandTotal
      );
      router.replace(nextRoute);
    },
    onError: (err) => {
      submittingRef.current = false;
      if (!shouldPreserveCheckoutIdempotencyKey(err)) {
        idempotencyRef.current = { fingerprint: '', key: '' };
      }
      const fallback = getSafeErrorMessage(
        err,
        'Không thể đặt hàng lúc này. Vui lòng kiểm tra thông tin và thử lại.'
      );
      setSubmitError(formatCheckoutSubmitError(err, fallback));
    },
  });

  const handleToggleDraftVoucher = (voucher) => {
    if (!voucher.eligible) return;
    setDraftVoucherIds((prev) => {
      const exists = prev.includes(voucher.id);
      if (exists) {
        return prev.filter((id) => id !== voucher.id);
      }
      // Luật 3-slot (checkout.md §3.3): tối đa 1 mã mỗi slot (FREESHIP / PLATFORM / SHOP:<shopId>)
      const sameSlotIds = new Set(
        draftVoucherEval.vouchers
          .filter((v) => v.slotKey === voucher.slotKey)
          .map((v) => v.id)
      );
      return [...prev.filter((id) => !sameSlotIds.has(id)), voucher.id];
    });
  };

  const handlePlaceOrder = () => {
    if (submittingRef.current || checkoutMutation.isPending) return;
    setSubmitError('');
    if (!selectedAddress?.id) {
      setSubmitError('Vui lòng thêm hoặc chọn địa chỉ nhận hàng trước khi đặt hàng.');
      return;
    }
    if (checkoutItems.length === 0) {
      setSubmitError('Không có sản phẩm hợp lệ để đặt hàng.');
      return;
    }
    if (!isMockMode() && (isPreviewing || isPreviewError || !preview)) {
      setSubmitError('Vui lòng chờ hoặc tải lại tạm tính từ máy chủ trước khi đặt hàng.');
      return;
    }
    submittingRef.current = true;
    checkoutMutation.mutate();
  };

  if (isLoadingCart || isLoadingAddresses) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
        <View className="h-14 flex-row items-center border-b border-taca-border bg-white px-3">
          <Pressable onPress={() => router.back()} hitSlop={8} className="h-11 w-11 items-center justify-center">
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

  if (checkoutItems.length === 0) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
        <View className="h-14 flex-row items-center border-b border-taca-border bg-white px-3">
          <Pressable onPress={() => router.back()} hitSlop={8} className="h-11 w-11 items-center justify-center">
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
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Header */}
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => router.back()}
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
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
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

          {Array.isArray(displayTotals.warnings) && displayTotals.warnings.length > 0 ? (
            <View className="rounded-card border border-amber-200 bg-amber-50 p-3">
              <Text className="text-xs font-bold text-amber-800">
                Lưu ý trước khi đặt hàng
              </Text>
              {displayTotals.warnings.map((w, idx) => (
                <Text key={idx} className="mt-1 text-xs leading-4 text-amber-700">
                  • {formatCheckoutWarning(w)}
                </Text>
              ))}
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
                  {selectedAddress.recipient} · {selectedAddress.phone}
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

          {/* Sản phẩm theo Shop */}
          {shopGroups.map((group) => (
            <View
              key={group.shopId}
              className="overflow-hidden rounded-card border border-taca-border bg-white"
            >
              <View className="flex-row items-center gap-2 border-b border-slate-100 px-4 py-2.5">
                <Store size={15} color="#0068A0" />
                <Text className="text-[13px] font-bold text-taca-text-main">
                  {group.shopName}
                </Text>
              </View>

              {group.items.map((item, idx) => (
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
                    <View className="mt-1.5 flex-row items-center justify-between">
                      <Text className="text-xs font-bold text-taca-sale">
                        {formatPriceVnd(item.price)}
                      </Text>
                      <Text className="text-xs font-semibold text-taca-text-muted">
                        ×{item.quantity}
                      </Text>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          ))}

          {/* Taca Voucher (CHK-01) */}
          <Pressable
            onPress={() => {
              setDraftVoucherIds(voucherEval.appliedVoucherIds);
              setVoucherModalVisible(true);
            }}
            className="flex-row items-center justify-between rounded-card border border-taca-border bg-white p-4"
          >
            <View className="flex-1 flex-row items-center gap-2.5 pr-2">
              <Ticket size={18} color="#E11D48" />
              <View className="flex-1">
                <Text className="text-sm font-bold text-taca-text-main">
                  Taca Voucher & Freeship
                </Text>
                <Text className="mt-0.5 text-xs text-taca-text-muted">
                  {voucherEval.totalSavings > 0
                    ? `Đang áp dụng ${voucherEval.appliedVoucherIds.length} mã · Tiết kiệm ${formatCurrencyVnd(voucherEval.totalSavings)}`
                    : availableVouchers.length > 0
                      ? 'Cộng dồn tối đa 1 mã Sàn + 1 Freeship + 1 mã Shop'
                      : 'Hiện chưa có mã khả dụng'}
                </Text>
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
              const selected = paymentMethod === opt.id;
              const IconComp = opt.Icon;
              return (
                <Pressable
                  key={opt.id}
                  onPress={() => setPaymentMethod(opt.id)}
                  className={`flex-row items-center gap-3 rounded-control border p-3 ${
                    selected
                      ? 'border-taca-buyer bg-taca-buyer-light/40'
                      : 'border-taca-border bg-white'
                  }`}
                >
                  <View className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface">
                    <IconComp size={18} color={opt.color} />
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-bold text-taca-text-main">
                      {opt.title}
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
              <Text className="text-xs text-taca-text-muted">Phí vận chuyển</Text>
              <Text className="text-xs font-semibold text-taca-text-main">
                {formatCurrencyVnd(displayTotals.shippingFee)}
              </Text>
            </View>
            {displayTotals.freeshipDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">
                  Giảm phí vận chuyển
                </Text>
                <Text className="text-xs font-semibold text-emerald-600">
                  -{formatCurrencyVnd(displayTotals.freeshipDiscount)}
                </Text>
              </View>
            ) : null}
            {displayTotals.voucherDiscount > 0 ? (
              <View className="flex-row justify-between">
                <Text className="text-xs text-taca-text-muted">
                  Giảm giá Voucher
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
                {formatCurrencyVnd(displayTotals.grandTotal)}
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
                {formatCurrencyVnd(displayTotals.grandTotal)}
              </Text>
            </View>
            <View className="w-40">
              <Button
                title={
                  isPreviewing && !isMockMode()
                    ? 'Đang tạm tính...'
                    : paymentMethod === 'VNPAY'
                      ? 'Thanh toán VNPAY'
                      : 'Đặt hàng'
                }
                loading={checkoutMutation.isPending}
                disabled={
                  checkoutMutation.isPending ||
                  (!isMockMode() && (isPreviewing || isPreviewError || !preview))
                }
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
          <View className="max-h-[75%] rounded-t-2xl bg-white pb-6 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Chọn địa chỉ nhận hàng
              </Text>
              <Pressable onPress={() => setAddressModalVisible(false)} hitSlop={8}>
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
                        {addr.recipient} · {addr.phone}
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
          </View>
        </View>
      </Modal>

      {/* Modal chọn Voucher (CHK-01) */}
      <Modal
        visible={voucherModalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setVoucherModalVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/40">
          <View className="max-h-[78%] rounded-t-2xl bg-white pb-6 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
              <View>
                <Text className="text-base font-bold text-taca-text-main">
                  Chọn Taca Voucher
                </Text>
                <Text className="text-[11px] text-taca-text-muted">
                  Tối đa 1 Voucher Sàn + 1 Freeship + 1 Voucher mỗi Shop
                </Text>
              </View>
              <Pressable onPress={() => setVoucherModalVisible(false)} hitSlop={8}>
                <X size={20} color="#475569" />
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
              {draftVoucherEval.vouchers.length === 0 ? (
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
              <Button
                title={
                  draftVoucherEval.totalSavings > 0
                    ? `Xác nhận (Tiết kiệm ${formatCurrencyVnd(draftVoucherEval.totalSavings)})`
                    : 'Xác nhận'
                }
                onPress={() => {
                  setSelectedVoucherIds(draftVoucherEval.appliedVoucherIds);
                  setVoucherModalVisible(false);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
