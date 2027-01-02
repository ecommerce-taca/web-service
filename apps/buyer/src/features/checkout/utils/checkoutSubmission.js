import {
  getSafeErrorMessage,
  isCancellation,
  normalizeError,
} from '../../../../../../shared/utils/error-normalizer';
import { lookupBusinessError } from '../../../../../../shared/utils/error-registry';
import { shouldPreserveIdempotencyKey } from './checkoutIdempotency';
import { clearCheckoutIntent } from './checkoutIntent';

const parseFiniteMoney = (value) => {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    return Number.isFinite(num) && num >= 0 ? num : null;
  }
  return null;
};

/**
 * Trích xuất ID dòng hàng giỏ hàng thống nhất giữa Preview và Submit:
 * ưu tiên item_id / itemId (contract BE POST /checkout & /checkout/preview), fallback id -> sku_id -> product_id.
 */
export const resolveCartLineItemId = (item) => {
  if (!item || typeof item !== 'object') return null;
  const candidate =
    item.item_id ||
    item.itemId ||
    item.id ||
    item.sku_id ||
    item.skuId ||
    item.product_id ||
    item.productId ||
    null;
  if (candidate === null || candidate === undefined) return null;
  const trimmed = String(candidate).trim();
  return trimmed ? trimmed : null;
};

/**
 * Chuẩn hóa response POST /checkout/preview theo hợp đồng checkout.md §3.2.
 * Trả null nếu payload không hợp lệ hoặc thiếu grand_total/total hợp lệ (không tự suy diễn công thức ở FE).
 */
export const normalizePreviewSummary = (previewData) => {
  if (!previewData || typeof previewData !== 'object' || Array.isArray(previewData)) {
    return null;
  }
  const summarySource =
    previewData.summary !== undefined && previewData.summary !== null ? previewData.summary : previewData;
  if (!summarySource || typeof summarySource !== 'object' || Array.isArray(summarySource)) {
    return null;
  }

  const grandTotal = parseFiniteMoney(summarySource.grand_total ?? summarySource.total);
  if (grandTotal === null) {
    return null;
  }

  const grossShipping = parseFiniteMoney(
    summarySource.gross_shipping_fee ?? summarySource.shipping_fee ?? summarySource.shippingFee
  );
  const freeshipDiscount = parseFiniteMoney(summarySource.freeship_discount ?? summarySource.freeshipDiscount);
  const explicitNetShipping = parseFiniteMoney(
    summarySource.net_shipping_fee ?? summarySource.total_shipping_fee ?? summarySource.netShippingFee
  );
  const netShipping =
    explicitNetShipping !== null
      ? explicitNetShipping
      : grossShipping !== null
        ? Math.max(0, grossShipping - (freeshipDiscount ?? 0))
        : null;

  const explicitGoodsDiscount = parseFiniteMoney(summarySource.goods_discount ?? summarySource.goodsDiscount);
  const explicitTotalDiscount = parseFiniteMoney(summarySource.total_discount ?? summarySource.totalDiscount);
  const shopDiscountVal = parseFiniteMoney(summarySource.shop_discount ?? summarySource.shopDiscount);
  const platformDiscountVal = parseFiniteMoney(summarySource.platform_discount ?? summarySource.platformDiscount);

  return {
    subtotal: parseFiniteMoney(summarySource.subtotal),
    shipping_fee: grossShipping,
    gross_shipping_fee: grossShipping,
    net_shipping_fee: netShipping,
    total_shipping_fee: netShipping,
    shop_discount: shopDiscountVal,
    platform_discount: platformDiscountVal,
    freeship_discount: freeshipDiscount,
    goods_discount:
      explicitGoodsDiscount !== null
        ? explicitGoodsDiscount
        : shopDiscountVal !== null || platformDiscountVal !== null
          ? (shopDiscountVal ?? 0) + (platformDiscountVal ?? 0)
          : null,
    total_discount: explicitTotalDiscount,
    discount: parseFiniteMoney(summarySource.discount ?? summarySource.discount_amount),
    tax: parseFiniteMoney(summarySource.tax),
    grand_total: grandTotal,
    currency: typeof summarySource.currency === 'string' && summarySource.currency.trim()
      ? summarySource.currency.trim()
      : 'VND',
    expires_at: typeof previewData.expires_at === 'string' ? previewData.expires_at : null,
    quote_token:
      typeof previewData.quote_token === 'string' && previewData.quote_token.trim()
        ? previewData.quote_token.trim()
        : null,
    blocked: previewData.blocked === true,
    warnings: Array.isArray(previewData.warnings) ? previewData.warnings : [],
    shops: Array.isArray(previewData.shops)
      ? previewData.shops.map((shop) => {
          if (!shop || typeof shop !== 'object') return shop;
          const grossShipping = parseFiniteMoney(
            shop.gross_shipping_fee ?? shop.shipping_fee ?? shop.shippingFee
          );
          const freeship = parseFiniteMoney(shop.freeship_discount ?? shop.freeshipDiscount);
          const explicitNet = parseFiniteMoney(shop.net_shipping_fee ?? shop.netShippingFee);
          const netShipping =
            explicitNet !== null
              ? explicitNet
              : grossShipping !== null
                ? Math.max(0, grossShipping - (freeship ?? 0))
                : null;
          const shopDisc = parseFiniteMoney(shop.shop_discount ?? shop.shopDiscount);
          const platDisc = parseFiniteMoney(shop.platform_discount ?? shop.platformDiscount);
          const goodsDisc = parseFiniteMoney(shop.goods_discount ?? shop.goodsDiscount);
          const totalDisc = parseFiniteMoney(shop.total_discount ?? shop.totalDiscount);
          return {
            ...shop,
            shop_id: shop.shop_id ?? shop.shopId ?? null,
            shop_name: shop.shop_name ?? shop.shopName ?? null,
            subtotal: parseFiniteMoney(shop.subtotal),
            shipping_fee: grossShipping,
            gross_shipping_fee: grossShipping,
            net_shipping_fee: netShipping,
            freeship_discount: freeship,
            shop_discount: shopDisc,
            platform_discount: platDisc,
            goods_discount:
              goodsDisc !== null
                ? goodsDisc
                : shopDisc !== null || platDisc !== null
                  ? (shopDisc ?? 0) + (platDisc ?? 0)
                  : null,
            total_discount: totalDisc,
            discount: parseFiniteMoney(shop.discount ?? shop.discount_amount),
            tax: parseFiniteMoney(shop.tax),
            grand_total: parseFiniteMoney(shop.grand_total ?? shop.shop_total ?? shop.total),
            carrier: shop.carrier ?? shop.shipping_method ?? null,
            estimate: shop.estimate && typeof shop.estimate === 'object' ? shop.estimate : null,
          };
        })
      : null,
  };
};

/**
 * Kiểm tra xem có gian hàng nào trong kết quả preview không hỗ trợ COD (shops[].cod_enabled === false).
 */
export const isCodDisabledByPreview = (previewSummary) => {
  const shops = previewSummary?.shops;
  if (!Array.isArray(shops) || shops.length === 0) return false;
  return shops.some((shop) => shop && shop.cod_enabled === false);
};

/**
 * Kiểm tra xem báo giá preview (expires_at) đã hết hạn chưa.
 */
export const isPreviewQuoteExpired = (expiresAt, nowMs = Date.now()) => {
  if (!expiresAt || typeof expiresAt !== 'string') return false;
  const parsed = Date.parse(expiresAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed <= nowMs;
};

/**
 * Tổng hợp breakdown hiển thị từ server preview làm nguồn chân lý duy nhất.
 * Khi preview chưa sẵn sàng hoặc lỗi, không dùng công thức client hay shipping quote để ghi đè hoặc giả lập tổng tiền.
 */
export const resolveCheckoutBreakdown = ({
  items = [],
  previewSummary = null,
  previewLoading = false,
  previewError = '',
  shippingQuote = null,
  mockMode,
  quoteExpired = false,
} = {}) => {
  const safeItems = Array.isArray(items) ? items : [];
  const itemsSubtotal = safeItems.reduce((sum, item) => {
    const unitPrice = parseFiniteMoney(item?.price) ?? 0;
    const rawQty = Number(item?.quantity ?? 0);
    const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 0;
    return sum + unitPrice * qty;
  }, 0);

  const normalizedSummary =
    !previewError && previewSummary ? normalizePreviewSummary(previewSummary) : null;

  if (normalizedSummary) {
    const hasEmptyShops = Array.isArray(normalizedSummary.shops) && normalizedSummary.shops.length === 0;
    const isLiveCheck = mockMode === false;
    const isMockCheck = mockMode === true;
    const isBlockedPreview =
      normalizedSummary.blocked === true ||
      (!isMockCheck && hasEmptyShops && !normalizedSummary.quote_token) ||
      (isLiveCheck && (!normalizedSummary.quote_token || hasEmptyShops || Boolean(quoteExpired)));

    if (isBlockedPreview) {
      return {
        source: quoteExpired ? 'expired' : 'blocked',
        hasValidPreview: false,
        hasValidShippingQuote: false,
        isBlocked: true,
        subtotal: itemsSubtotal,
        subtotalFromServer: false,
        shippingFee: null,
        grossShippingFee: null,
        netShippingFee: null,
        shippingFromServer: false,
        shopDiscount: null,
        platformDiscount: null,
        freeshipDiscount: null,
        goodsDiscount: null,
        totalDiscount: null,
        discount: null,
        tax: null,
        grandTotal: null,
        currency: normalizedSummary.currency,
        expiresAt: normalizedSummary.expires_at,
        shops: normalizedSummary.shops,
        warnings: normalizedSummary.warnings || [],
      };
    }

    const hasPreviewShipping = normalizedSummary.shipping_fee !== null;
    const quotedShipping = parseFiniteMoney(shippingQuote?.shipping_fee);
    return {
      source: 'preview',
      hasValidPreview: true,
      hasValidShippingQuote: hasPreviewShipping || quotedShipping !== null,
      isBlocked: false,
      subtotal: normalizedSummary.subtotal !== null ? normalizedSummary.subtotal : itemsSubtotal,
      subtotalFromServer: normalizedSummary.subtotal !== null,
      shippingFee: hasPreviewShipping ? normalizedSummary.shipping_fee : quotedShipping,
      grossShippingFee: hasPreviewShipping ? normalizedSummary.gross_shipping_fee : quotedShipping,
      netShippingFee: hasPreviewShipping ? normalizedSummary.net_shipping_fee : quotedShipping,
      shippingFromServer: hasPreviewShipping,
      shopDiscount: normalizedSummary.shop_discount,
      platformDiscount: normalizedSummary.platform_discount,
      freeshipDiscount: normalizedSummary.freeship_discount,
      goodsDiscount: normalizedSummary.goods_discount,
      totalDiscount: normalizedSummary.total_discount,
      discount: normalizedSummary.discount,
      tax: normalizedSummary.tax,
      grandTotal: normalizedSummary.grand_total,
      currency: normalizedSummary.currency,
      expiresAt: normalizedSummary.expires_at,
      shops: normalizedSummary.shops,
      warnings: normalizedSummary.warnings || [],
    };
  }

  return {
    source: previewError ? 'error' : previewLoading ? 'loading' : 'pending',
    hasValidPreview: false,
    hasValidShippingQuote: false,
    isBlocked: false,
    subtotal: itemsSubtotal,
    subtotalFromServer: false,
    shippingFee: parseFiniteMoney(shippingQuote?.shipping_fee),
    shippingFromServer: false,
    shopDiscount: null,
    platformDiscount: null,
    freeshipDiscount: null,
    goodsDiscount: null,
    totalDiscount: null,
    discount: null,
    tax: null,
    grandTotal: null,
    currency: 'VND',
    expiresAt: null,
    shops: null,
    warnings: [],
  };
};

const normalizeSessionKey = (sessionId) => (sessionId ? String(sessionId) : null);

/**
 * Điều phối vòng đời phiên Checkout (địa chỉ, preview, thanh toán, và submit attempts):
 * - Tăng epoch và hủy hiệu lực mọi attempt/request thuộc phiên trước ngay khi user logout hoặc chuyển A -> B.
 * - Bảo đảm finally của request cũ không bao giờ giải phóng submittingRef hoặc loading của phiên mới.
 */
export const createCheckoutSessionController = ({ isMounted = () => true } = {}) => {
  let sessionEpoch = 0;
  let activeSessionId = undefined;
  let attemptSeq = 0;
  let activeAttemptId = 0;
  let activeAddressController = null;
  let activePreviewController = null;

  const isSessionActive = (expectedEpoch, expectedSessionId) =>
    Boolean(isMounted()) &&
    sessionEpoch === expectedEpoch &&
    activeSessionId === expectedSessionId;

  const abortPendingReads = () => {
    if (activeAddressController) {
      activeAddressController.abort();
      activeAddressController = null;
    }
    if (activePreviewController) {
      activePreviewController.abort();
      activePreviewController = null;
    }
  };

  const syncSession = (nextSessionId, resetCallbacks = {}) => {
    const normalized = normalizeSessionKey(nextSessionId);
    if (activeSessionId === normalized) {
      return { changed: false, sessionEpoch, sessionId: activeSessionId };
    }

    sessionEpoch += 1;
    activeSessionId = normalized;
    activeAttemptId = 0;
    abortPendingReads();

    const {
      idempotencyTracker,
      submittingRef,
      setIsSubmitting,
      setAddresses,
      setSelectedAddress,
      setAddressesError,
      setAddressesLoading,
      setPendingPayment,
      setPendingPaymentNotice,
      setIsVnpayModalOpen,
      setCheckoutError,
      setPreviewSummary,
      setPreviewWarnings,
      setPreviewRawWarnings,
      setPreviewLoading,
      setPreviewError,
      setSelectedShopVoucher,
      setSelectedTacaVoucher,
      setSelectedFreeshipVoucher,
      setOrderNote,
      canFetchAccountData,
    } = resetCallbacks;

    idempotencyTracker?.syncSession?.(normalized);
    if (submittingRef) {
      submittingRef.current = false;
    }
    setIsSubmitting?.(false);
    setAddresses?.([]);
    setSelectedAddress?.(null);
    setAddressesError?.('');
    if (canFetchAccountData !== undefined) {
      setAddressesLoading?.(Boolean(canFetchAccountData));
    } else {
      setAddressesLoading?.(false);
    }
    setPendingPayment?.(null);
    setPendingPaymentNotice?.(null);
    setIsVnpayModalOpen?.(false);
    setCheckoutError?.('');
    setPreviewSummary?.(null);
    setPreviewWarnings?.([]);
    setPreviewRawWarnings?.([]);
    setPreviewLoading?.(false);
    setPreviewError?.('');
    setSelectedShopVoucher?.(null);
    setSelectedTacaVoucher?.(null);
    setSelectedFreeshipVoucher?.(null);
    setOrderNote?.('');

    return { changed: true, sessionEpoch, sessionId: activeSessionId };
  };

  const beginAddressRequest = () => {
    if (activeAddressController) {
      activeAddressController.abort();
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activeAddressController = controller;
    const capturedEpoch = sessionEpoch;
    const capturedSessionId = activeSessionId;
    return {
      controller,
      signal: controller?.signal,
      isValid: () =>
        !controller?.signal?.aborted && isSessionActive(capturedEpoch, capturedSessionId),
    };
  };

  const beginPreviewRequest = () => {
    if (activePreviewController) {
      activePreviewController.abort();
    }
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activePreviewController = controller;
    const capturedEpoch = sessionEpoch;
    const capturedSessionId = activeSessionId;
    return {
      controller,
      signal: controller?.signal,
      isValid: () =>
        !controller?.signal?.aborted && isSessionActive(capturedEpoch, capturedSessionId),
    };
  };

  const beginSubmitAttempt = (attemptSessionId) => {
    const normalized = normalizeSessionKey(attemptSessionId);
    if (activeSessionId !== normalized) {
      syncSession(normalized);
    }
    if (sessionEpoch === 0) {
      sessionEpoch = 1;
    }
    const capturedEpoch = sessionEpoch;
    const capturedSessionId = activeSessionId;
    attemptSeq += 1;
    const attemptId = attemptSeq;
    activeAttemptId = attemptId;

    return {
      attemptId,
      sessionEpoch: capturedEpoch,
      sessionId: capturedSessionId,
      isValid: () =>
        isSessionActive(capturedEpoch, capturedSessionId) && activeAttemptId === attemptId,
    };
  };

  return {
    getSessionEpoch: () => sessionEpoch,
    getActiveSessionId: () => activeSessionId,
    getActiveAttemptId: () => activeAttemptId,
    isSessionActive,
    syncSession,
    abortPendingReads,
    beginAddressRequest,
    beginPreviewRequest,
    beginSubmitAttempt,
  };
};

/**
 * Tải danh sách địa chỉ giao hàng có cô lập phiên và hỗ trợ AbortController.
 */
export const loadAddressesData = async ({
  canFetchAccountData,
  addressApi,
  signal,
  isSessionActive = () => true,
  setAddresses,
  setSelectedAddress,
  setAddressesError,
  setAddressesLoading,
}) => {
  if (signal?.aborted || !isSessionActive()) {
    return { ok: false, canceled: true };
  }

  if (!canFetchAccountData) {
    setAddresses?.([]);
    setSelectedAddress?.(null);
    setAddressesError?.('');
    setAddressesLoading?.(false);
    return { ok: true, addresses: [] };
  }

  setAddressesLoading?.(true);
  setAddressesError?.('');
  try {
    const res = await addressApi.getAddresses({ signal });
    if (signal?.aborted || !isSessionActive()) {
      return { ok: false, canceled: true };
    }
    const list = res?.data?.data || res?.data || [];
    const safeList = Array.isArray(list) ? list : [];
    setAddresses?.(safeList);
    setSelectedAddress?.((prev) => {
      if (prev && safeList.some((a) => a.id === prev.id)) {
        return prev;
      }
      return safeList.find((a) => a.is_default) || safeList[0] || null;
    });
    return { ok: true, addresses: safeList };
  } catch (e) {
    if (signal?.aborted || isCancellation(e) || !isSessionActive()) {
      return { ok: false, canceled: true };
    }
    setAddressesError?.(
      getSafeErrorMessage(e, 'Không thể tải danh sách địa chỉ giao hàng. Vui lòng thử lại.')
    );
    return { ok: false, error: e };
  } finally {
    if (!signal?.aborted && isSessionActive()) {
      setAddressesLoading?.(false);
    }
  }
};

/**
 * Chạy POST /checkout/preview độc lập với checkoutError của thao tác submit và cô lập theo phiên.
 */
export const executeCheckoutPreview = async ({
  orderApi,
  cartId,
  items,
  addressId,
  voucherIds = [],
  signal,
  formatCheckoutWarnings,
  setPreviewSummary,
  setPreviewWarnings,
  setPreviewRawWarnings,
  setPreviewLoading,
  setPreviewError,
  isMockModeFn,
  isMounted = () => true,
  isSessionActive = () => true,
}) => {
  const isStillValid = () =>
    !signal?.aborted && Boolean(isMounted()) && Boolean(isSessionActive());

  if (!isStillValid()) return { canceled: true };

  if (!Array.isArray(items) || items.length === 0) {
    setPreviewLoading?.(false);
    setPreviewError?.('');
    setPreviewSummary?.(null);
    setPreviewWarnings?.([]);
    return { ok: true, skipped: true, reason: 'empty_items' };
  }

  const mockActive = Boolean(isMockModeFn?.());
  const activeCartId =
    cartId || (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null) || null;
  const selectedItemIds = Array.from(
    new Set(items.map(resolveCartLineItemId).filter(Boolean))
  );

  if (selectedItemIds.length > 100) {
    setPreviewLoading?.(false);
    setPreviewSummary?.(null);
    setPreviewWarnings?.([]);
    setPreviewError?.('Mỗi lần đặt hàng hỗ trợ tối đa 100 dòng sản phẩm. Vui lòng tách đơn.');
    return { ok: false, skipped: true, reason: 'too_many_selected_items' };
  }

  if (
    selectedItemIds.length === 0 ||
    (!mockActive && (!activeCartId || !addressId))
  ) {
    setPreviewLoading?.(false);
    setPreviewError?.('');
    setPreviewSummary?.(null);
    setPreviewWarnings?.([]);
    return {
      ok: false,
      skipped: true,
      reason: selectedItemIds.length === 0
        ? 'missing_selected_items'
        : !activeCartId
          ? 'missing_cart_id'
          : 'missing_address_id',
    };
  }

  setPreviewLoading?.(true);
  setPreviewError?.('');
  setPreviewSummary?.(null);
  setPreviewWarnings?.([]);

  const itemsById = new Map(
    items
      .map((item) => {
        const key = resolveCartLineItemId(item);
        return key ? [key, item] : null;
      })
      .filter(Boolean)
  );

  try {
    const normalizedVoucherIds = Array.isArray(voucherIds)
      ? voucherIds.filter(Boolean).map(String)
      : [];
    const res = await orderApi.previewCheckout(
      {
        ...(activeCartId ? { cart_id: activeCartId } : {}),
        selected_item_ids: selectedItemIds,
        ...(addressId ? { address_id: addressId } : {}),
        voucher_ids: normalizedVoucherIds,
      },
      { signal }
    );
    if (!isStillValid()) return { canceled: true };

    const previewData = res?.data?.data !== undefined ? res.data.data : res?.data;
    const normalizedSummary = normalizePreviewSummary(previewData);
    if (!normalizedSummary) {
      setPreviewSummary?.(null);
      setPreviewWarnings?.([]);
      setPreviewError?.(
        'Dữ liệu tạm tính từ máy chủ chưa hợp lệ. Vui lòng thử lại để kiểm tra chi tiết đơn hàng.'
      );
      return { ok: false, invalid: true };
    }

    const rawWarnings = Array.isArray(previewData?.warnings) ? previewData.warnings : [];
    setPreviewSummary?.(normalizedSummary);
    setPreviewError?.('');
    setPreviewRawWarnings?.(rawWarnings);
    if (rawWarnings.length > 0) {
      setPreviewWarnings?.(formatCheckoutWarnings(rawWarnings, { itemsById }));
    } else {
      setPreviewWarnings?.([]);
    }
    return { ok: true, summary: normalizedSummary, rawWarnings };
  } catch (err) {
    if (!isStillValid() || isCancellation(err)) {
      return { canceled: true };
    }
    // Không ghi đè checkoutError của submit nếu preview thất bại, nhưng phải xóa preview cũ để tránh hiển thị số stale
    setPreviewSummary?.(null);
    setPreviewWarnings?.([]);
    setPreviewRawWarnings?.([]);
    setPreviewError?.(
      getSafeErrorMessage(
        err,
        'Không thể tạm tính chi tiết đơn hàng lúc này. Vui lòng thử lại hoặc kiểm tra trước khi đặt hàng.'
      )
    );
    return { ok: false, error: err };
  } finally {
    if (isStillValid()) {
      setPreviewLoading?.(false);
    }
  }
};

const notifyInventoryChanged = (action, detail = {}) => {
  if (typeof window === 'undefined' || typeof window.dispatchEvent !== 'function') return;
  try {
    window.dispatchEvent(new CustomEvent('taca:inventory-changed', { detail: { action, ...detail } }));
  } catch {
    // Ignore environments without CustomEvent
  }
};

/**
 * Thực thi luồng submit đặt hàng (CheckoutPage.handlePlaceOrder) với guard đồng bộ, session/attempt isolation & Idempotency-Key.
 */
export const executeCheckoutSubmit = async ({
  submittingRef,
  items,
  canFetchAccountData,
  sessionId,
  sessionController,
  isAttemptValid,
  isMounted = () => true,
  selectedAddress,
  isMockModeFn,
  cartSyncError,
  cartId,
  retryCartSync,
  refreshCart,
  selectedShopVoucher,
  selectedShopVouchers,
  selectedTacaVoucher,
  selectedFreeshipVoucher,
  paymentMethod,
  total,
  effectiveShippingFee,
  orderNote,
  quoteToken = null,
  quoteExpiresAt = null,
  codDisabled = false,
  idempotencyTracker,
  orderApi,
  toast,
  openAuthModal,
  navigate,
  setIsAddressModalOpen,
  setIsSubmitting,
  setCheckoutError,
  setPendingPayment,
  setPendingPaymentNotice,
  setIsVnpayModalOpen,
}) => {
  if (submittingRef.current) return { blocked: 'double_submit' };

  if (!Array.isArray(items) || items.length === 0) {
    toast?.warning?.('Không có sản phẩm nào để thanh toán!');
    navigate?.('/cart');
    return { blocked: 'empty_cart' };
  }

  if (!canFetchAccountData) {
    setCheckoutError?.('Vui lòng đăng nhập tài khoản để tiếp tục đặt hàng.');
    openAuthModal?.();
    return { blocked: 'unauthenticated' };
  }

  const mockActive = Boolean(isMockModeFn?.());

  if (!selectedAddress?.id && !mockActive) {
    setCheckoutError?.('Vui lòng chọn hoặc thêm địa chỉ giao hàng trước khi đặt hàng.');
    setIsAddressModalOpen?.(true);
    return { blocked: 'missing_address' };
  }

  if (!mockActive && cartSyncError) {
    setCheckoutError?.(cartSyncError);
    return { blocked: 'cart_sync_error' };
  }

  const resolvedCartId =
    cartId || (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null) || null;

  if (!mockActive && !resolvedCartId) {
    setCheckoutError?.(
      'Giỏ hàng chưa được đồng bộ với máy chủ. Vui lòng thử đồng bộ lại giỏ hàng trước khi đặt hàng.'
    );
    if (typeof retryCartSync === 'function') {
      retryCartSync();
    } else if (typeof refreshCart === 'function') {
      refreshCart();
    }
    return { blocked: 'missing_cart_id' };
  }

  const normalizedQuoteToken =
    typeof quoteToken === 'string' && quoteToken.trim() ? quoteToken.trim() : null;

  if (!mockActive && codDisabled && paymentMethod !== 'VNPAY QR' && paymentMethod !== 'VNPAY') {
    setCheckoutError?.(
      'Một số gian hàng trong đơn hàng này không hỗ trợ thanh toán khi nhận hàng (COD). Vui lòng chọn VNPAY.'
    );
    return { blocked: 'cod_unavailable' };
  }

  if (!mockActive && !normalizedQuoteToken) {
    setCheckoutError?.(
      'Chưa có báo giá hợp lệ từ máy chủ. Vui lòng cập nhật báo giá trước khi đặt hàng.'
    );
    return { blocked: 'missing_quote_token' };
  }

  if (!mockActive && quoteExpiresAt && isPreviewQuoteExpired(quoteExpiresAt)) {
    setCheckoutError?.(
      'Báo giá đơn hàng đã hết hạn. Vui lòng bấm "Cập nhật báo giá" trước khi đặt hàng.'
    );
    return { blocked: 'quote_expired' };
  }

  const resolvedSessionId = sessionId ? String(sessionId) : 'authenticated';
  const attempt = sessionController ? sessionController.beginSubmitAttempt(resolvedSessionId) : null;
  const checkAttemptValid = () =>
    Boolean(isMounted()) &&
    (attempt ? attempt.isValid() : true) &&
    (typeof isAttemptValid === 'function' ? Boolean(isAttemptValid()) : true);

  if (!checkAttemptValid()) {
    return { status: 'stale', stale: true };
  }

  submittingRef.current = true;
  setIsSubmitting?.(true);
  setCheckoutError?.('');
  setPendingPaymentNotice?.(null);

  try {
    const resolvedShopVouchers = Array.isArray(selectedShopVouchers) && selectedShopVouchers.length > 0
      ? selectedShopVouchers
      : selectedShopVoucher
        ? [selectedShopVoucher]
        : [];
    const voucherCodes = [
      ...resolvedShopVouchers.map((v) => v?.code),
      selectedTacaVoucher?.code,
      selectedFreeshipVoucher?.code,
    ].filter(Boolean);
    const voucherIds = [
      ...resolvedShopVouchers.map((v) => v?.voucher_id || v?.id),
      selectedTacaVoucher?.voucher_id || selectedTacaVoucher?.id,
      selectedFreeshipVoucher?.voucher_id || selectedFreeshipVoucher?.id,
    ].filter(Boolean);

    const standardPaymentMethod = paymentMethod === 'VNPAY QR' ? 'VNPAY' : 'COD';
    const effectiveCartId = resolvedCartId || 'mock-cart';
    const selectedItemIds = Array.from(
      new Set(items.map(resolveCartLineItemId).filter(Boolean))
    );
    if (selectedItemIds.length > 100) {
      setCheckoutError?.('Mỗi lần đặt hàng hỗ trợ tối đa 100 dòng sản phẩm. Vui lòng tách đơn.');
      return { blocked: 'too_many_selected_items' };
    }
    const itemsDigest = items.map((item) => ({
      id: resolveCartLineItemId(item) || '',
      quantity: Number(item.quantity || 1),
      price: Number(item.price || 0),
    }));

    idempotencyTracker.syncSession?.(resolvedSessionId);

    const idempotencyKey = idempotencyTracker.getKeyForPayload({
      session_id: resolvedSessionId,
      cart_id: effectiveCartId,
      selected_item_ids: selectedItemIds,
      items_digest: itemsDigest,
      address_id: selectedAddress?.id || 'addr-mock',
      payment_method: standardPaymentMethod,
      voucher_ids: voucherIds,
      quote_token: normalizedQuoteToken || '',
      note: mockActive ? orderNote : '',
    });

    if (!checkAttemptValid()) {
      return { status: 'stale', stale: true };
    }

    const shopDiscount = resolvedShopVouchers.reduce(
      (sum, v) => sum + (v?.discount_amount || 0),
      0
    );
    const tacaDiscount = selectedTacaVoucher ? selectedTacaVoucher.discount_amount || 0 : 0;
    const freeshipDiscount = selectedFreeshipVoucher
      ? selectedFreeshipVoucher.discount_amount || 0
      : 0;

    const res = await orderApi.createOrder(
      {
        cart_id: effectiveCartId,
        selected_item_ids: selectedItemIds,
        items,
        total,
        shipping_fee: effectiveShippingFee,
        discount_amount: shopDiscount + tacaDiscount + freeshipDiscount,
        voucher_ids: voucherIds,
        voucher_codes: voucherCodes,
        payment_method: standardPaymentMethod,
        shipping_address: selectedAddress,
        address_id: selectedAddress?.id,
        note: orderNote,
        ...(normalizedQuoteToken ? { quote_token: normalizedQuoteToken } : {}),
      },
      { idempotencyKey }
    );

    if (!checkAttemptValid()) {
      return { status: 'stale', stale: true };
    }

    idempotencyTracker.clear();
    clearCheckoutIntent();

    const responseData = res?.data?.data || res?.data || {};
    const rawOrders = Array.isArray(responseData?.orders)
      ? responseData.orders
      : responseData?.data
        ? [responseData.data]
        : [];
    const createdOrders = rawOrders.map((o) => ({
      orderId: o?.order_id || o?.id || null,
      orderNumber: o?.order_number || o?.orderNumber || o?.order_id || o?.id || '',
      shopId: o?.shop_id || o?.shop?.shop_id || null,
      status: o?.status || null,
    }));
    const checkoutGroupId = responseData?.checkout_group_id || null;
    const primaryOrder = rawOrders[0] || {};
    const orderId = primaryOrder?.order_id || primaryOrder?.id || null;
    const orderNumber = primaryOrder?.order_number || orderId || '';
    const nextAction = responseData?.payment_next_action || null;
    const actionType = nextAction?.type;

    if (actionType === 'RETRY_LATER') {
      if (typeof refreshCart === 'function') {
        refreshCart();
      }
      notifyInventoryChanged('ORDER_CREATED', { orderId, checkoutGroupId, orders: createdOrders, status: 'RETRY_LATER' });
      setPendingPayment?.(null);
      setIsVnpayModalOpen?.(false);
      setPendingPaymentNotice?.({
        checkoutGroupId,
        orderId,
        orderNumber,
        orders: createdOrders,
        expiresAt: responseData?.reservation_expires_at || null,
        message:
          createdOrders.length > 1
            ? `Đã tạo ${createdOrders.length} đơn hàng con (${createdOrders.map((o) => `#${o.orderNumber}`).filter(Boolean).join(', ')}) và đang chờ hệ thống thanh toán khởi tạo giao dịch VNPAY chung.`
            : 'Đơn hàng đã được tạo và đang chờ hệ thống thanh toán khởi tạo giao dịch VNPAY. Vui lòng kiểm tra trạng thái thanh toán hoặc xem trong Chi tiết đơn hàng.',
      });
      toast?.warning?.(
        'Đơn hàng đã được tạo, thanh toán VNPAY đang tạm chờ. Vui lòng thử lại sau ít phút.'
      );
      return { status: 'RETRY_LATER', checkoutGroupId, orderId, orders: createdOrders };
    }

    if (actionType === 'VNPAY_QR' || (standardPaymentMethod === 'VNPAY' && actionType !== 'NONE')) {
      const paymentId =
        nextAction?.payment_id ||
        primaryOrder?.payment?.payment_id ||
        primaryOrder?.payment_id ||
        null;

      if (!paymentId) {
        if (typeof refreshCart === 'function') {
          refreshCart();
        }
        notifyInventoryChanged('ORDER_CREATED', { orderId, checkoutGroupId, orders: createdOrders, status: 'MISSING_PAYMENT_ID' });
        setPendingPayment?.(null);
        setIsVnpayModalOpen?.(false);
        setPendingPaymentNotice?.({
          checkoutGroupId,
          orderId,
          orderNumber,
          orders: createdOrders,
          message:
            createdOrders.length > 1
              ? `Đã tạo ${createdOrders.length} đơn hàng con (${createdOrders.map((o) => `#${o.orderNumber}`).filter(Boolean).join(', ')}) nhưng chưa nhận được mã giao dịch VNPAY. Vui lòng kiểm tra trong Đơn mua.`
              : 'Đơn hàng đang ở trạng thái chờ thanh toán nhưng chưa nhận được mã giao dịch VNPAY. Vui lòng kiểm tra trạng thái trong Chi tiết đơn hàng.',
        });
        toast?.warning?.('Chưa nhận được mã giao dịch VNPAY. Vui lòng kiểm tra trong Đơn mua.');
        return { status: 'MISSING_PAYMENT_ID', checkoutGroupId, orderId, orders: createdOrders };
      }

      const expiresAt = nextAction?.expires_at || responseData?.reservation_expires_at || null;
      const qrPayload = nextAction?.qr_payload || '';
      const paymentUrl = nextAction?.payment_url || '';
      setPendingPayment?.({
        paymentId,
        checkoutGroupId,
        orderId,
        orderNumber,
        orders: createdOrders,
        amount: Number(nextAction?.amount) > 0 ? Number(nextAction.amount) : null,
        expiresAt,
        qrPayload,
        paymentUrl,
      });
      if (typeof refreshCart === 'function') {
        refreshCart();
      }
      notifyInventoryChanged('ORDER_CREATED', { orderId, checkoutGroupId, orders: createdOrders, status: 'VNPAY_QR' });
      setIsVnpayModalOpen?.(true);
      return { status: 'VNPAY_QR', checkoutGroupId, orderId, orders: createdOrders, paymentId };
    }

    if (typeof refreshCart === 'function') {
      refreshCart();
    }
    notifyInventoryChanged('ORDER_CREATED', { orderId, checkoutGroupId, orders: createdOrders, status: 'COD_CREATED' });
    navigate?.('/account/orders');
    return { status: 'COD_CREATED', checkoutGroupId, orderId, orders: createdOrders };
  } catch (e) {
    if (!checkAttemptValid()) {
      return { status: 'stale', stale: true };
    }
    if (!shouldPreserveIdempotencyKey(e)) {
      idempotencyTracker.clear();
    }
    const normalized = e?.normalizedError || normalizeError(e);
    if (normalized.category === 'cancellation') {
      return { status: 'canceled' };
    }

    const errCode = normalized.code || e?.response?.data?.error?.code || e?.response?.data?.code;
    const verifiedEntry = errCode ? lookupBusinessError(errCode) : null;
    let errorMessage;
    if (errCode === 'CHECKOUT_IN_PROGRESS') {
      errorMessage =
        verifiedEntry?.message ||
        'Yêu cầu đặt hàng trước đang được xử lý. Vui lòng đợi giây lát rồi thử lại.';
    } else if (
      errCode === 'CHECKOUT_VOUCHER_SLOT_CONFLICT' ||
      errCode === 'ORDER_VOUCHER_SLOT_CONFLICT'
    ) {
      errorMessage =
        verifiedEntry?.message ||
        'Xung đột loại voucher: Mỗi đơn hàng chỉ được dùng tối đa 1 voucher sàn, 1 voucher shop và 1 mã freeship.';
    } else if (errCode === 'CHECKOUT_VOUCHER_INVALID' || errCode === 'ORDER_VOUCHER_INVALID') {
      errorMessage =
        verifiedEntry?.message ||
        'Mã voucher áp dụng không hợp lệ hoặc đã hết hạn sử dụng.';
    } else if (
      errCode === 'CHECKOUT_STOCK_UNAVAILABLE' ||
      errCode === 'INVENTORY_STOCK_INSUFFICIENT'
    ) {
      errorMessage =
        'Một hoặc nhiều sản phẩm trong đơn không còn đủ tồn kho khả dụng. Vui lòng quay lại giỏ hàng để kiểm tra và cập nhật số lượng.';
    } else if (errCode === 'INVENTORY_SKU_DISABLED' || errCode === 'INVENTORY_SKU_NOT_FOUND') {
      errorMessage =
        'Phân loại sản phẩm hiện đã ngừng kinh doanh hoặc không còn khả dụng. Vui lòng bỏ chọn sản phẩm này trong giỏ hàng.';
    } else if (errCode === 'INVENTORY_RESERVATION_EXPIRED') {
      errorMessage =
        'Thời gian giữ hàng cho phiên đặt hàng này đã hết hạn. Vui lòng kiểm tra lại giỏ hàng và đặt lại.';
    } else if (verifiedEntry?.message) {
      errorMessage = verifiedEntry.message;
    } else if (e?.response?.status === 409) {
      errorMessage =
        'Giá sản phẩm hoặc tồn kho đã thay đổi trong giỏ hàng. Vui lòng kiểm tra lại đơn hàng.';
    } else {
      errorMessage =
        normalized.userMessage || getSafeErrorMessage(e, 'Không thể tạo đơn hàng, vui lòng thử lại sau giây lát.');
    }

    setCheckoutError?.(errorMessage);
    return { status: 'error', errorMessage };
  } finally {
    if (checkAttemptValid()) {
      submittingRef.current = false;
      setIsSubmitting?.(false);
    }
  }
};
