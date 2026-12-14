import {
  getSafeErrorMessage,
  isCancellation,
  normalizeError,
} from '../../../../../../shared/utils/error-normalizer';
import { shouldPreserveIdempotencyKey } from './checkoutIdempotency';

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
    console.error('Failed to load saved addresses', e);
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
  voucherIds,
  signal,
  formatCheckoutWarnings,
  setPreviewSummary,
  setPreviewWarnings,
  isMounted = () => true,
  isSessionActive = () => true,
}) => {
  const isStillValid = () =>
    !signal?.aborted && Boolean(isMounted()) && Boolean(isSessionActive());

  if (!isStillValid()) return { canceled: true };

  if (!Array.isArray(items) || items.length === 0) {
    setPreviewSummary?.(null);
    setPreviewWarnings?.([]);
    return { ok: true };
  }

  try {
    const activeCartId =
      cartId || (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null);
    const res = await orderApi.previewCheckout(
      {
        ...(activeCartId ? { cart_id: activeCartId } : {}),
        selected_item_ids: items.map((i) => i.item_id || i.id || i.product_id),
        address_id: addressId,
        voucher_ids: voucherIds,
      },
      { signal }
    );
    if (!isStillValid()) return { canceled: true };
    const previewData = res?.data?.data || res?.data;
    if (previewData && typeof previewData === 'object') {
      setPreviewSummary?.(previewData.summary || previewData);
    }
    if (previewData?.warnings && previewData.warnings.length > 0) {
      setPreviewWarnings?.(formatCheckoutWarnings(previewData.warnings));
    } else {
      setPreviewWarnings?.([]);
    }
    return { ok: true };
  } catch (err) {
    if (!isStillValid() || isCancellation(err)) {
      return { canceled: true };
    }
    // Không ghi đè checkoutError của submit nếu preview thất bại
    console.warn('Checkout preview error', err);
    return { ok: false, error: err };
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
  selectedTacaVoucher,
  selectedFreeshipVoucher,
  paymentMethod,
  total,
  effectiveShippingFee,
  orderNote,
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
    const voucherCodes = [
      selectedShopVoucher?.code,
      selectedTacaVoucher?.code,
      selectedFreeshipVoucher?.code,
    ].filter(Boolean);
    const voucherIds = [
      selectedShopVoucher?.id || selectedShopVoucher?.voucher_id,
      selectedTacaVoucher?.id || selectedTacaVoucher?.voucher_id,
      selectedFreeshipVoucher?.id || selectedFreeshipVoucher?.voucher_id,
    ].filter(Boolean);

    const standardPaymentMethod = paymentMethod === 'VNPAY QR' ? 'VNPAY' : 'COD';
    const effectiveCartId = resolvedCartId || 'mock-cart';
    const selectedItemIds = items.map((item) => String(item.id || item.sku_id || item.item_id));
    const itemsDigest = items.map((item) => ({
      id: String(item.id || item.sku_id || item.item_id),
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
      note: orderNote,
    });

    if (!checkAttemptValid()) {
      return { status: 'stale', stale: true };
    }

    const shopDiscount = selectedShopVoucher ? selectedShopVoucher.discount_amount || 0 : 0;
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
      },
      { idempotencyKey }
    );

    if (!checkAttemptValid()) {
      return { status: 'stale', stale: true };
    }

    idempotencyTracker.clear();

    const responseData = res?.data?.data || res?.data || {};
    const orders = responseData?.orders || (responseData?.data ? [responseData.data] : []);
    const primaryOrder = orders[0] || {};
    const orderId = primaryOrder?.order_id || primaryOrder?.id || null;
    const orderNumber = primaryOrder?.order_number || orderId || '';
    const nextAction = responseData?.payment_next_action || null;
    const actionType = nextAction?.type;

    if (actionType === 'RETRY_LATER') {
      if (typeof refreshCart === 'function') {
        refreshCart();
      }
      setPendingPayment?.(null);
      setIsVnpayModalOpen?.(false);
      setPendingPaymentNotice?.({
        orderId,
        orderNumber,
        message:
          'Đơn hàng đã được tạo và đang chờ hệ thống thanh toán khởi tạo giao dịch VNPAY. Vui lòng thử thanh toán lại sau ít phút trong Chi tiết đơn hàng.',
      });
      toast?.warning?.(
        'Đơn hàng đã được tạo, thanh toán VNPAY đang tạm chờ. Vui lòng thử lại sau ít phút.'
      );
      return { status: 'RETRY_LATER', orderId };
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
        setPendingPayment?.(null);
        setIsVnpayModalOpen?.(false);
        setPendingPaymentNotice?.({
          orderId,
          orderNumber,
          message:
            'Đơn hàng đang ở trạng thái chờ thanh toán nhưng chưa nhận được mã giao dịch VNPAY. Vui lòng kiểm tra trạng thái trong Chi tiết đơn hàng.',
        });
        toast?.warning?.('Chưa nhận được mã giao dịch VNPAY. Vui lòng kiểm tra trong Đơn mua.');
        return { status: 'MISSING_PAYMENT_ID', orderId };
      }

      const expiresAt = responseData?.reservation_expires_at || null;
      setPendingPayment?.({
        paymentId,
        orderId,
        amount: total,
        expiresAt,
      });
      setIsVnpayModalOpen?.(true);
      return { status: 'VNPAY_QR', orderId, paymentId };
    }

    if (typeof refreshCart === 'function') {
      refreshCart();
    }
    navigate?.('/account/orders');
    return { status: 'COD_CREATED', orderId };
  } catch (e) {
    if (!checkAttemptValid()) {
      return { status: 'stale', stale: true };
    }
    console.error('Failed to create order', e);
    if (!shouldPreserveIdempotencyKey(e)) {
      idempotencyTracker.clear();
    }
    const normalized = e?.normalizedError || normalizeError(e);
    if (normalized.category === 'cancellation') {
      return { status: 'canceled' };
    }

    const errCode = normalized.code || e?.response?.data?.error?.code || e?.response?.data?.code;
    let errorMessage;
    if (errCode === 'CHECKOUT_IN_PROGRESS') {
      errorMessage = 'Yêu cầu đặt hàng trước đang được xử lý. Vui lòng đợi giây lát rồi thử lại.';
    } else if (
      errCode === 'CHECKOUT_VOUCHER_SLOT_CONFLICT' ||
      errCode === 'ORDER_VOUCHER_SLOT_CONFLICT'
    ) {
      errorMessage =
        'Xung đột loại voucher: Mỗi đơn hàng chỉ được dùng tối đa 1 voucher sàn, 1 voucher shop và 1 mã freeship.';
    } else if (errCode === 'CHECKOUT_VOUCHER_INVALID' || errCode === 'ORDER_VOUCHER_INVALID') {
      errorMessage = 'Mã voucher áp dụng không hợp lệ hoặc đã hết hạn sử dụng.';
    } else if (
      errCode === 'CHECKOUT_STOCK_UNAVAILABLE' ||
      errCode === 'INVENTORY_STOCK_INSUFFICIENT'
    ) {
      errorMessage =
        'Một hoặc nhiều sản phẩm trong đơn không còn đủ tồn kho khả dụng. Vui lòng quay lại giỏ hàng để kiểm tra và cập nhật số lượng.';
    } else if (errCode === 'INVENTORY_SKU_DISABLED' || errCode === 'INVENTORY_SKU_NOT_FOUND') {
      errorMessage =
        'Phân loại sản phẩm (SKU) hiện đã ngừng kinh doanh hoặc chưa sẵn sàng bán. Vui lòng bỏ chọn sản phẩm này trong giỏ hàng.';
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
