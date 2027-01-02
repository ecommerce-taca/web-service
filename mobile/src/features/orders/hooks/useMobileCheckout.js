import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { formatAddressSummary } from '../../account/services/account-mapper';
import { addressApi } from '../../account/services/address.api';
import { CART_QUERY_KEY, useCart } from '../../cart/hooks/useCart';
import { groupCartItemsByShop } from '../../cart/services/cart-mapper';
import { groupCheckoutItemsBySubOrder } from '../../../../../shared/utils/shipment';
import { ORDERS_PENDING_COUNT_KEY } from './useOrders';
import { orderApi } from '../services/order.api';
import {
  createCheckoutIdempotencyKey,
  evaluateVoucherSelection,
  formatCheckoutSubmitError,
  isBlockingCheckoutWarning,
  resolveCheckoutNextRoute,
  shouldPreserveCheckoutIdempotencyKey,
} from '../services/order-mapper';
import { getSafeErrorMessage, isMockMode } from '../../../lib/api';
import { appStorage, STORAGE_KEYS } from '../../../lib/storage';

const CHECKOUT_RECOVERY_TTL_MS = 30 * 60 * 1000;

export function useMobileCheckout({ userScopeKey } = {}) {
  const router = useRouter();
  const params = useLocalSearchParams();
  const queryClient = useQueryClient();

  const {
    cartId,
    items: cartItems,
    isLoading: isLoadingCartRaw,
    isRefetching: isRefetchingCart,
    isSyncingGuestCart,
    isError: isCartError,
    error: cartErrorObj,
    refetch: refetchCart,
  } = useCart();

  const requestedIds = useMemo(() => {
    const raw = typeof params.itemIds === 'string' ? params.itemIds : '';
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }, [params.itemIds]);

  const buyNowProductId =
    typeof params.buyNowProductId === 'string' ? params.buyNowProductId.trim() : '';
  const buyNowSkuId =
    typeof params.buyNowSkuId === 'string' ? params.buyNowSkuId.trim() : '';

  const checkoutItems = useMemo(() => {
    const available = cartItems.filter((item) => item.available);
    // Buy Now tuyệt đối không fallback sang toàn bộ giỏ hàng nếu SKU chưa đồng bộ hoặc không khả dụng
    if (buyNowSkuId) {
      return available.filter(
        (item) =>
          String(item.skuId || '') === buyNowSkuId &&
          (!buyNowProductId || String(item.productId || '') === buyNowProductId)
      );
    }
    if (requestedIds.length === 0) return available;
    const set = new Set(requestedIds);
    return available.filter((item) => set.has(item.id) || set.has(item.itemId));
  }, [cartItems, requestedIds, buyNowProductId, buyNowSkuId]);

  const isLoadingCart =
    isLoadingCartRaw ||
    Boolean(isSyncingGuestCart) ||
    (Boolean(buyNowSkuId) && checkoutItems.length === 0 && Boolean(isRefetchingCart));

  const shopGroups = useMemo(
    () => groupCartItemsByShop(checkoutItems),
    [checkoutItems]
  );

  const [selectedAddressIdOverride, setSelectedAddressIdOverride] = useState(null);
  const [addressModalVisible, setAddressModalVisible] = useState(false);
  const [voucherModalVisible, setVoucherModalVisible] = useState(false);
  const [selectedVoucherIds, setSelectedVoucherIds] = useState([]);
  const [draftVoucherIds, setDraftVoucherIds] = useState([]);
  const [validatedVouchers, setValidatedVouchers] = useState([]);
  const [voucherCodeInput, setVoucherCodeInput] = useState('');
  const [voucherCodeError, setVoucherCodeError] = useState('');
  const [voucherCandidates, setVoucherCandidates] = useState([]);
  const [paymentMethod, setPaymentMethod] = useState('COD'); // 'COD' | 'VNPAY'
  const [submitError, setSubmitError] = useState('');
  const [quoteNowMs, setQuoteNowMs] = useState(() => Date.now());
  const [pendingRecovery, setPendingRecovery] = useState(null);

  useEffect(() => {
    let active = true;
    const loadRecovery = async () => {
      if (!userScopeKey || userScopeKey === 'anon') return;
      const saved = await appStorage.getJSON(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY, null);
      if (!active || !saved || typeof saved !== 'object') return;
      if (saved.ownerKey !== String(userScopeKey)) return;
      if (saved.ttlExpiresAt && Number(saved.ttlExpiresAt) <= Date.now()) {
        await appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY);
        return;
      }
      if (saved.checkoutGroupId || saved.paymentId) {
        setPendingRecovery(saved);
      }
    };
    loadRecovery();
    return () => {
      active = false;
    };
  }, [userScopeKey]);

  const dismissRecovery = () => {
    setPendingRecovery(null);
    appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
  };

  // Giữ Idempotency-Key ổn định theo payload cho retry an toàn
  const idempotencyRef = useRef({ fingerprint: '', key: '' });
  const submittingRef = useRef(false);

  const selectedItemIds = useMemo(
    () =>
      Array.from(
        new Set(checkoutItems.map((i) => i.itemId || i.id).filter(Boolean).map(String))
      ),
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
    data: vouchersResult,
    isFetching: isFetchingVouchers,
    isError: isVouchersError,
    refetch: refetchVouchers,
  } = useQuery({
    queryKey: ['checkout', 'vouchers', userScopeKey, cartId || '', selectedItemIds.join(',')],
    queryFn: ({ signal }) =>
      orderApi.getAvailableVouchersWithMeta(
        {
          cartId,
          itemIds: selectedItemIds,
          status: 'AVAILABLE',
        },
        { signal }
      ),
    enabled: checkoutItems.length > 0 && (isMockMode() || Boolean(cartId)),
  });

  const availableVouchers = useMemo(
    () => (Array.isArray(vouchersResult?.items) ? vouchersResult.items : []),
    [vouchersResult]
  );
  const degradedFreeshipFallback = Boolean(vouchersResult?.degradedFreeshipFallback);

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

  const itemsDigest = useMemo(
    () =>
      checkoutItems
        .map(
          (item) =>
            `${String(item.itemId || item.id || '')}:${Number(item.quantity || 0)}:${Number(item.price || 0)}`
        )
        .sort()
        .join('|'),
    [checkoutItems]
  );

  const mergedVouchers = useMemo(() => {
    const map = new Map();
    availableVouchers.forEach((v) => {
      if (v?.id) map.set(v.id, v);
    });
    validatedVouchers.forEach((v) => {
      if (v?.id && !map.has(v.id)) map.set(v.id, v);
    });
    return Array.from(map.values());
  }, [availableVouchers, validatedVouchers]);

  const voucherEval = useMemo(
    () =>
      evaluateVoucherSelection(
        mergedVouchers,
        localSubtotal,
        baseShippingFee,
        selectedVoucherIds,
        { shopSubtotals }
      ),
    [mergedVouchers, localSubtotal, baseShippingFee, selectedVoucherIds, shopSubtotals]
  );

  const canRunPreview =
    checkoutItems.length > 0 &&
    (isMockMode() || (Boolean(cartId) && Boolean(selectedAddress?.id)));

  const sortedSelectedItemIdsKey = useMemo(
    () => [...selectedItemIds].map(String).sort().join(','),
    [selectedItemIds]
  );
  const sortedAppliedVoucherIdsKey = useMemo(
    () => [...voucherEval.appliedVoucherIds].map(String).sort().join(','),
    [voucherEval.appliedVoucherIds]
  );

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
      sortedSelectedItemIdsKey,
      itemsDigest,
      selectedAddress?.id || '',
      sortedAppliedVoucherIdsKey,
    ],
    queryFn: ({ signal }) =>
      orderApi.previewCheckout(
        {
          cartId,
          selectedItemIds,
          addressId: selectedAddress?.id || null,
          voucherIds: voucherEval.appliedVoucherIds,
          items: checkoutItems,
          vouchers: mergedVouchers,
        },
        { signal }
      ),
    enabled: canRunPreview,
    staleTime: 0,
    gcTime: 0,
  });

  const effectiveShippingFee =
    preview?.shippingFee !== null &&
    preview?.shippingFee !== undefined &&
    Number.isFinite(Number(preview.shippingFee))
      ? Number(preview.shippingFee)
      : baseShippingFee;

  // Đánh giá lại hiển thị ưu đãi (gồm Freeship) theo phí vận chuyển thực tế từ preview
  const resolvedVoucherEval = useMemo(
    () =>
      evaluateVoucherSelection(
        mergedVouchers,
        localSubtotal,
        effectiveShippingFee,
        selectedVoucherIds,
        { shopSubtotals }
      ),
    [mergedVouchers, localSubtotal, effectiveShippingFee, selectedVoucherIds, shopSubtotals]
  );

  const draftVoucherEval = useMemo(
    () =>
      evaluateVoucherSelection(
        mergedVouchers,
        localSubtotal,
        effectiveShippingFee,
        draftVoucherIds,
        { shopSubtotals }
      ),
    [mergedVouchers, localSubtotal, effectiveShippingFee, draftVoucherIds, shopSubtotals]
  );

  const codDisabled =
    Array.isArray(preview?.shops) &&
    preview.shops.some((shop) => shop && shop.cod_enabled === false);

  const effectivePaymentMethod =
    codDisabled && paymentMethod === 'COD' ? 'VNPAY' : paymentMethod;

  const handleSelectPaymentMethod = (nextMethod) => {
    if (codDisabled && nextMethod === 'COD') return;
    setPaymentMethod(nextMethod);
  };

  const previewExpiresAt = preview?.expiresAt || null;

  useEffect(() => {
    if (isMockMode() || !previewExpiresAt) return undefined;
    const expiresMs = Date.parse(previewExpiresAt);
    if (!Number.isFinite(expiresMs)) return undefined;
    const remainingMs = expiresMs - Date.now();
    const delayMs = remainingMs <= 0 ? 0 : Math.min(2147483647, remainingMs + 50);
    const timer = setTimeout(() => {
      setQuoteNowMs(Date.now());
    }, delayMs);
    return () => clearTimeout(timer);
  }, [previewExpiresAt]);

  const parsedPreviewExpiresAt = previewExpiresAt ? Date.parse(previewExpiresAt) : NaN;
  const isQuoteExpired =
    !isMockMode() &&
    Boolean(previewExpiresAt) &&
    Number.isFinite(parsedPreviewExpiresAt) &&
    parsedPreviewExpiresAt <= quoteNowMs;

  const hasValidPreview = isMockMode() || (Boolean(preview) && !isPreviewError);

  const hasValidQuote =
    isMockMode() || (Boolean(preview?.quoteToken) && !isQuoteExpired);

  const subOrderGroups = useMemo(
    () => groupCheckoutItemsBySubOrder(checkoutItems, preview?.shops),
    [checkoutItems, preview?.shops]
  );

  const hasBlockingPreviewWarnings =
    Array.isArray(preview?.warnings) &&
    preview.warnings.some((w) => isBlockingCheckoutWarning(w));

  const displayTotals = preview || {
    subtotal: voucherEval.subtotal,
    shippingFee: isMockMode() ? voucherEval.shippingFee : 0,
    grossShippingFee: isMockMode() ? voucherEval.shippingFee : 0,
    netShippingFee: isMockMode()
      ? Math.max(0, voucherEval.shippingFee - voucherEval.freeshipDiscount)
      : 0,
    shopDiscount: voucherEval.shopDiscount,
    platformDiscount: voucherEval.platformDiscount,
    freeshipDiscount: voucherEval.freeshipDiscount,
    goodsDiscount: voucherEval.voucherDiscount,
    voucherDiscount: voucherEval.voucherDiscount,
    discount: voucherEval.totalSavings,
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
        selectedItemIds: [...selectedItemIds].map(String).sort(),
        itemsDigest,
        addressId: selectedAddress?.id,
        paymentMethod: effectivePaymentMethod,
        vouchers: [...voucherEval.appliedVoucherIds].map(String).sort(),
        quoteToken: preview?.quoteToken ? String(preview.quoteToken).trim() : '',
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
          paymentMethod: effectivePaymentMethod,
          voucherIds: voucherEval.appliedVoucherIds,
          quoteToken: preview?.quoteToken || null,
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
      queryClient.invalidateQueries({ queryKey: ['product', 'detail'] });
      queryClient.invalidateQueries({ queryKey: ['home', 'featured-products'] });
      queryClient.invalidateQueries({ queryKey: ['deals', 'flash-sale'] });
      queryClient.invalidateQueries({ queryKey: ['search', 'products'] });
      queryClient.invalidateQueries({ queryKey: ['shop', 'products'] });

      const nextRoute = resolveCheckoutNextRoute(
        result,
        effectivePaymentMethod,
        displayTotals.grandTotal
      );
      if (
        userScopeKey &&
        userScopeKey !== 'anon' &&
        (nextRoute.pathname === '/payment/vnpay' || nextRoute.params?.reason === 'RETRY_LATER')
      ) {
        const now = Date.now();
        appStorage
          .setJSON(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY, {
            ownerKey: String(userScopeKey),
            checkoutGroupId: String(result?.checkout_group_id || ''),
            paymentId: String(nextRoute.params?.paymentId || ''),
            orderId: String(nextRoute.params?.orderId || ''),
            orderNumber: String(nextRoute.params?.orderNumber || ''),
            ordersJson: String(nextRoute.params?.ordersJson || ''),
            expiresAt: String(nextRoute.params?.expiresAt || ''),
            ttlExpiresAt: now + CHECKOUT_RECOVERY_TTL_MS,
          })
          .catch(() => {});
      } else {
        appStorage.remove(STORAGE_KEYS.CHECKOUT_GROUP_RECOVERY).catch(() => {});
      }
      router.replace(nextRoute);
    },
    onError: (err) => {
      submittingRef.current = false;
      if (!shouldPreserveCheckoutIdempotencyKey(err)) {
        idempotencyRef.current = { fingerprint: '', key: '' };
      }
      const errCode = String(
        err?.response?.data?.error?.code || err?.response?.data?.code || err?.code || ''
      ).toUpperCase();
      if (
        errCode === 'CHECKOUT_PRICE_CHANGED' ||
        errCode === 'CHECKOUT_RESERVATION_EXPIRED' ||
        errCode === 'CHECKOUT_QUOTE_EXPIRED'
      ) {
        refetchPreview();
      }
      const fallback = getSafeErrorMessage(
        err,
        'Không thể đặt hàng lúc này. Vui lòng kiểm tra thông tin và thử lại.'
      );
      setSubmitError(formatCheckoutSubmitError(err, fallback));
    },
  });

  const applyValidatedVoucher = (voucher) => {
    if (!voucher?.id) return;
    setValidatedVouchers((prev) =>
      prev.some((item) => item.id === voucher.id) ? prev : [...prev, voucher]
    );
    setDraftVoucherIds((prev) => {
      const sameSlotIds = new Set(
        mergedVouchers
          .filter((v) => v.slotKey === voucher.slotKey)
          .map((v) => v.id)
      );
      return [...prev.filter((id) => !sameSlotIds.has(id)), voucher.id];
    });
    setVoucherCandidates([]);
    setVoucherCodeInput('');
    setVoucherCodeError('');
  };

  const validateVoucherMutation = useMutation({
    mutationFn: (input) => {
      const payload =
        typeof input === 'string'
          ? { code: input, shopId: undefined }
          : { code: input?.code, shopId: input?.shopId };
      return orderApi.validateVoucher({
        code: payload.code,
        shopId: payload.shopId,
        cartId,
        selectedItemIds,
      });
    },
    onSuccess: (res) => {
      if (res?.ambiguous && Array.isArray(res.candidates) && res.candidates.length > 0) {
        setVoucherCandidates(res.candidates);
        setVoucherCodeError('Mã giảm giá áp dụng cho nhiều cửa hàng. Vui lòng chọn 1 mã bên dưới.');
        return;
      }
      if (res?.valid && res.voucher) {
        applyValidatedVoucher(res.voucher);
        return;
      }
      setVoucherCodeError(
        res?.message || 'Mã giảm giá không hợp lệ hoặc chưa đủ điều kiện áp dụng.'
      );
    },
    onError: (err) => {
      setVoucherCandidates([]);
      setVoucherCodeError(
        getSafeErrorMessage(err, 'Mã giảm giá không tồn tại hoặc đã hết hạn.')
      );
    },
  });

  const handleValidateVoucherCode = () => {
    const clean = voucherCodeInput.trim().toUpperCase();
    if (!clean) {
      setVoucherCodeError('Vui lòng nhập mã giảm giá.');
      return;
    }
    setVoucherCodeError('');
    setVoucherCandidates([]);
    validateVoucherMutation.mutate({ code: clean });
  };

  const handleSelectVoucherCandidate = (candidate) => {
    const clean = (voucherCodeInput || candidate?.code || '').trim().toUpperCase();
    if (candidate?.shopId && clean) {
      setVoucherCodeError('');
      validateVoucherMutation.mutate({ code: clean, shopId: candidate.shopId });
      return;
    }
    applyValidatedVoucher(candidate);
  };

  const handleOpenVoucherModal = () => {
    setDraftVoucherIds(voucherEval.appliedVoucherIds);
    setVoucherCodeInput('');
    setVoucherCodeError('');
    setVoucherCandidates([]);
    setVoucherModalVisible(true);
    refetchVouchers();
  };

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
    if (selectedItemIds.length > 100) {
      setSubmitError('Mỗi lần đặt hàng hỗ trợ tối đa 100 dòng sản phẩm. Vui lòng tách đơn.');
      return;
    }
    if (hasBlockingPreviewWarnings) {
      setSubmitError(
        'Một số sản phẩm trong đơn không đủ điều kiện đặt hàng. Vui lòng quay lại giỏ hàng để chỉnh sửa.'
      );
      return;
    }
    if (!isMockMode() && (isPreviewing || isPreviewError || !preview)) {
      setSubmitError('Vui lòng chờ hoặc tải lại tạm tính từ máy chủ trước khi đặt hàng.');
      return;
    }
    if (!isMockMode() && !preview?.quoteToken) {
      setSubmitError('Chưa có mã báo giá hợp lệ từ máy chủ. Vui lòng cập nhật báo giá trước khi đặt hàng.');
      return;
    }
    const expiredNow =
      !isMockMode() &&
      Boolean(previewExpiresAt) &&
      Number.isFinite(parsedPreviewExpiresAt) &&
      parsedPreviewExpiresAt <= Date.now();
    if (!isMockMode() && (isQuoteExpired || expiredNow)) {
      setQuoteNowMs(Date.now());
      setSubmitError('Báo giá đơn hàng đã hết hạn. Vui lòng nhấn "Cập nhật báo giá" trước khi đặt hàng.');
      return;
    }
    submittingRef.current = true;
    checkoutMutation.mutate();
  };

  return {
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
    shopGroups,
    subOrderGroups,
    hasBlockingPreviewWarnings,
    pendingRecovery,
    dismissRecovery,
    setSelectedAddressIdOverride,
    addressModalVisible,
    setAddressModalVisible,
    voucherModalVisible,
    setVoucherModalVisible,
    setSelectedVoucherIds,
    setDraftVoucherIds,
    voucherCodeInput,
    setVoucherCodeInput,
    voucherCodeError,
    setVoucherCodeError,
    voucherCandidates,
    validateVoucherMutation,
    handleValidateVoucherCode,
    handleSelectVoucherCandidate,
    applyValidatedVoucher,
    paymentMethod: effectivePaymentMethod,
    setPaymentMethod: handleSelectPaymentMethod,
    codDisabled,
    isQuoteExpired,
    hasValidQuote,
    submitError,
    selectedAddress,
    voucherEval: resolvedVoucherEval,
    draftVoucherEval,
    displayTotals,
    checkoutMutation,
    handleOpenVoucherModal,
    handleToggleDraftVoucher,
    handlePlaceOrder,
  };
}

export default useMobileCheckout;
