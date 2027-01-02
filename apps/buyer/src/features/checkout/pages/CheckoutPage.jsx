import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../../cart/hooks/useCart';
import { useAuth } from '../../auth/hooks/useAuth';
import { addressApi } from '../../account/services/address.api';
import { orderApi } from '../../account/services/order.api';
import { formatPhoneDisplay } from '../../../../../../shared/utils/phone';
import DeliveryAddressModal from '../components/DeliveryAddressModal';
import ApplyVoucherModal from '../components/ApplyVoucherModal';
import VnpayQrModal from '../components/VnpayQrModal';
import { AlertBanner, Button, useToast } from '@taca/ui-components';
import CheckoutItemsSection from '../components/CheckoutItemsSection';
import CheckoutPaymentSection from '../components/CheckoutPaymentSection';
import CheckoutSummarySidebar from '../components/CheckoutSummarySidebar';
import { AlertTriangle, LogIn, MapPin, Plus, RefreshCw } from 'lucide-react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  formatCheckoutWarnings,
  hasBlockingPreviewWarnings,
  mapPreviewWarningsByItemId,
} from '../utils/checkoutWarning';
import { createCheckoutAttemptTracker } from '../utils/checkoutIdempotency';
import {
  clearCheckoutGroupRecovery,
  loadCheckoutGroupRecovery,
  parseCheckoutIntentRaw,
  readCheckoutIntentRaw,
  resolveCheckoutItemsFromIntent,
  resolveRecoveryOwnerKey,
  saveCheckoutGroupRecovery,
} from '../utils/checkoutIntent';
import {
  createCheckoutSessionController,
  executeCheckoutPreview,
  executeCheckoutSubmit,
  isCodDisabledByPreview,
  isPreviewQuoteExpired,
  loadAddressesData,
  resolveCheckoutBreakdown,
} from '../utils/checkoutSubmission';

const formatCurrency = (value) => {
  const num = Number(value);
  return new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
    Number.isFinite(num) ? num : 0
  );
};

export default function CheckoutPage() {
  const { user, isAuthenticated } = useAuth();
  const canFetchAccountData = isAuthenticated || isMockMode();
  const checkoutSessionIdentity = canFetchAccountData
    ? String(user?.id || user?.user_id || user?.email || 'authenticated')
    : null;

  return (
    <CheckoutPageContent
      key={checkoutSessionIdentity || 'guest'}
      canFetchAccountData={canFetchAccountData}
      checkoutSessionIdentity={checkoutSessionIdentity}
    />
  );
}

function CheckoutPageContent({ canFetchAccountData, checkoutSessionIdentity }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const {
    cartId,
    items: cartItems,
    loading: cartLoading,
    selectedItems,
    refreshCart,
    cartSyncError,
    retryCartSync,
  } = useCart();

  // Đọc chuỗi raw để memoize ổn định: tránh tạo object/array reference mới mỗi lần render
  // gây vòng lặp vô hạn trong useEffect chạy POST /checkout/preview
  const rawCheckoutIntentText = readCheckoutIntentRaw();
  const hasProviderItemsList = Array.isArray(cartItems);

  const checkoutIntentResult = useMemo(
    () =>
      parseCheckoutIntentRaw(rawCheckoutIntentText, {
        ownerKey: checkoutSessionIdentity,
      }),
    [rawCheckoutIntentText, checkoutSessionIdentity]
  );

  // Khôi phục đúng danh sách sản phẩm theo Checkout Intent (BUY_NOW hoặc CART_CHECKOUT), không fallback sang toàn bộ giỏ hàng
  const checkoutResolution = useMemo(() => {
    if (!hasProviderItemsList && !checkoutIntentResult.valid) {
      return {
        mode: null,
        items: (selectedItems || []).filter((item) => item.available !== false),
        errorReason: null,
      };
    }
    return resolveCheckoutItemsFromIntent({
      intentResult: checkoutIntentResult,
      cartItems,
      cartLoading,
      isAuthenticated,
    });
  }, [
    hasProviderItemsList,
    checkoutIntentResult,
    cartItems,
    cartLoading,
    isAuthenticated,
    selectedItems,
  ]);
  const items = checkoutResolution.items;
  const isMissingOrInvalidIntent =
    hasProviderItemsList && !checkoutIntentResult.valid;

  const [paymentMethod, setPaymentMethod] = useState('COD');
  const [addresses, setAddresses] = useState([]);
  const [selectedAddress, setSelectedAddress] = useState(null);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressesError, setAddressesError] = useState('');
  const [orderNote, setOrderNote] = useState('');

  // Modals state
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [isVnpayModalOpen, setIsVnpayModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const idempotencyTrackerRef = useRef(null);
  const isMountedRef = useRef(true);
  const sessionControllerRef = useRef(null);

  const getSessionController = () => {
    if (!sessionControllerRef.current) {
      sessionControllerRef.current = createCheckoutSessionController({
        isMounted: () => isMountedRef.current,
      });
    }
    return sessionControllerRef.current;
  };

  useEffect(() => {
    isMountedRef.current = true;
    const ctrl = getSessionController();
    return () => {
      isMountedRef.current = false;
      ctrl.abortPendingReads();
    };
  }, []);

  // Tính tạm tính giỏ hàng (server preview sẽ cung cấp breakdown chính thức gồm ship, giảm giá, thuế, tổng)
  const itemsSubtotal = useMemo(
    () => items.reduce((sum, item) => sum + Number(item.price || 0) * Number(item.quantity || 0), 0),
    [items]
  );

  const shopSubtotals = useMemo(() => {
    const map = {};
    let hasShopId = false;
    items.forEach((item) => {
      const sid = item?.shopId || item?.shop_id;
      if (sid) {
        hasShopId = true;
        map[String(sid)] =
          (map[String(sid)] || 0) + Number(item.price || 0) * Number(item.quantity || 0);
      }
    });
    return hasShopId ? map : null;
  }, [items]);

  const selectedItemIdsList = useMemo(
    () =>
      items
        .map((item) => item?.item_id || item?.itemId || item?.id || item?.sku_id || item?.skuId || item?.product_id)
        .filter(Boolean)
        .map(String),
    [items]
  );

  // Quản lý voucher linh hoạt theo chuẩn 3-slot: SHOP (mỗi shop 1), PLATFORM, FREESHIP
  // Chỉ tự chọn voucher mẫu khi đang ở chế độ Mock (tránh gửi voucher giả lên BE gây 400 CHECKOUT_VOUCHER_INVALID)
  const [selectedShopVouchers, setSelectedShopVouchers] = useState(() => {
    if (isMockMode() && itemsSubtotal >= 10000000) {
      return [
        {
          id: 'SHOP_DISCOUNT_APPLE300K',
          voucher_id: 'SHOP_DISCOUNT_APPLE300K',
          code: 'APPLE300K',
          title: 'Giảm 300.000 ₫',
          discount_amount: 300000,
          scope: 'SHOP',
          provider: 'SHOP',
        },
      ];
    }
    return [];
  });
  const selectedShopVoucher = selectedShopVouchers[0] || null;
  const setSelectedShopVoucher = (v) => setSelectedShopVouchers(v ? [v] : []);

  const [selectedTacaVoucher, setSelectedTacaVoucher] = useState(() => {
    if (isMockMode() && itemsSubtotal >= 5000000) {
      return {
        id: 'TACA_DISCOUNT_TACA200K',
        code: 'TACA200K',
        title: 'Giảm 200.000 ₫ toàn sàn',
        discount_amount: 200000,
        provider: 'TACA'
      };
    }
    return null;
  });

  const [selectedFreeshipVoucher, setSelectedFreeshipVoucher] = useState(() => {
    if (isMockMode() && itemsSubtotal >= 150000) {
      return {
        id: 'TACA_FREESHIP_1',
        code: 'FREESHIP50K',
        title: 'Miễn phí vận chuyển',
        discount_amount: 50000,
        type: 'SHIPPING',
        provider: 'TACA'
      };
    }
    return null;
  });

  const [pendingPayment, setPendingPayment] = useState(null);
  const [pendingPaymentNotice, setPendingPaymentNotice] = useState(null);
  const [checkoutPollTimedOut, setCheckoutPollTimedOut] = useState(false);
  const [checkingCheckoutStatus, setCheckingCheckoutStatus] = useState(false);
  const recoveryHydratedRef = useRef(false);

  const recoveryOwnerKey = useMemo(() => resolveRecoveryOwnerKey(user), [user]);

  // Khôi phục nhóm checkout đang chờ thanh toán sau khi reload/redirect
  useEffect(() => {
    if (recoveryHydratedRef.current || !recoveryOwnerKey) return;
    recoveryHydratedRef.current = true;
    const saved = loadCheckoutGroupRecovery({ ownerKey: recoveryOwnerKey });
    if (!saved) return;
    if (saved.paymentId) {
      setPendingPayment((prev) => prev || {
        paymentId: saved.paymentId,
        checkoutGroupId: saved.checkoutGroupId,
        orderId: saved.orders?.[0]?.orderId || null,
        orderNumber: saved.orders?.[0]?.orderNumber || '',
        orders: saved.orders || [],
        amount: null,
        expiresAt: saved.expiresAt || null,
        qrPayload: '',
        paymentUrl: '',
      });
    }
    if (saved.checkoutGroupId) {
      setPendingPaymentNotice((prev) => prev || {
        checkoutGroupId: saved.checkoutGroupId,
        orderId: saved.orders?.[0]?.orderId || null,
        orderNumber: saved.orders?.[0]?.orderNumber || '',
        orders: saved.orders || [],
        expiresAt: saved.expiresAt || null,
        message: 'Hệ thống đã khôi phục phiên đặt hàng gần nhất. Bạn có thể kiểm tra lại trạng thái thanh toán.',
      });
    }
  }, [recoveryOwnerKey]);

  // Đồng bộ recovery metadata vào sessionStorage (chỉ khi có stable user ID; không lưu secret/token/PII)
  useEffect(() => {
    if (!recoveryHydratedRef.current || !recoveryOwnerKey) return;
    if (pendingPayment?.paymentId || pendingPaymentNotice?.checkoutGroupId) {
      saveCheckoutGroupRecovery({
        ownerKey: recoveryOwnerKey,
        checkoutGroupId: pendingPayment?.checkoutGroupId || pendingPaymentNotice?.checkoutGroupId,
        paymentId: pendingPayment?.paymentId || null,
        orders: pendingPayment?.orders?.length ? pendingPayment.orders : pendingPaymentNotice?.orders || [],
        status: 'PENDING',
        expiresAt: pendingPayment?.expiresAt || pendingPaymentNotice?.expiresAt || null,
      });
    }
  }, [recoveryOwnerKey, pendingPayment, pendingPaymentNotice]);
  const [checkoutError, setCheckoutError] = useState('');
  const [previewWarnings, setPreviewWarnings] = useState([]);
  const [previewRawWarnings, setPreviewRawWarnings] = useState([]);
  const [previewSummary, setPreviewSummary] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewRetryNonce, setPreviewRetryNonce] = useState(0);
  const [quoteNowMs, setQuoteNowMs] = useState(() => Date.now());
  const manualPreviewRetryRef = useRef(false);

  const codDisabled = useMemo(() => isCodDisabledByPreview(previewSummary), [previewSummary]);
  const effectivePaymentMethod = codDisabled && paymentMethod === 'COD' ? 'VNPAY QR' : paymentMethod;
  const codDisabledReason = codDisabled
    ? 'Một số gian hàng trong đơn hàng này không hỗ trợ thanh toán khi nhận hàng (COD). Hệ thống đã tự động chuyển sang VNPAY QR.'
    : '';

  useEffect(() => {
    const expiresAtStr = previewSummary?.expires_at;
    if (isMockMode() || !expiresAtStr) return undefined;
    const expiresMs = Date.parse(expiresAtStr);
    if (!Number.isFinite(expiresMs)) return undefined;
    const remainingMs = expiresMs - Date.now();
    const delayMs = remainingMs <= 0 ? 0 : Math.min(2147483647, remainingMs + 50);
    const timer = setTimeout(() => {
      setQuoteNowMs(Date.now());
    }, delayMs);
    return () => clearTimeout(timer);
  }, [previewSummary?.expires_at]);

  const isQuoteExpired =
    !isMockMode() &&
    Boolean(previewSummary?.expires_at) &&
    isPreviewQuoteExpired(previewSummary.expires_at, quoteNowMs);
  const missingQuoteToken =
    !isMockMode() &&
    canFetchAccountData &&
    items.length > 0 &&
    !previewLoading &&
    !previewError &&
    Boolean(previewSummary) &&
    !previewSummary.quote_token;

  const itemWarningsById = useMemo(
    () => mapPreviewWarningsByItemId(previewRawWarnings),
    [previewRawWarnings]
  );
  const hasBlockingWarnings = useMemo(
    () => hasBlockingPreviewWarnings(previewRawWarnings),
    [previewRawWarnings]
  );

  const breakdown = useMemo(
    () =>
      resolveCheckoutBreakdown({
        items,
        previewSummary,
        previewLoading,
        previewError,
        mockMode: isMockMode(),
        quoteExpired: isQuoteExpired,
      }),
    [items, previewSummary, previewLoading, previewError, isQuoteExpired]
  );

  // Tải danh sách địa chỉ đã lưu theo phiên hiện tại (cô lập hoàn toàn khi logout hoặc đổi A -> B)
  const fetchAddresses = () => {
    const controller = getSessionController();
    const addrReq = controller.beginAddressRequest();
    return loadAddressesData({
      canFetchAccountData,
      addressApi,
      signal: addrReq.signal,
      isSessionActive: addrReq.isValid,
      setAddresses,
      setSelectedAddress,
      setAddressesError,
      setAddressesLoading,
    });
  };

  useEffect(() => {
    const controller = getSessionController();
    controller.syncSession(checkoutSessionIdentity, {
      idempotencyTracker: idempotencyTrackerRef.current,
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
    });

    const addrReq = controller.beginAddressRequest();
    loadAddressesData({
      canFetchAccountData,
      addressApi,
      signal: addrReq.signal,
      isSessionActive: addrReq.isValid,
      setAddresses,
      setSelectedAddress,
      setAddressesError,
      setAddressesLoading,
    });
    return () => {
      addrReq.controller?.abort();
    };
  }, [canFetchAccountData, checkoutSessionIdentity]);

  const resolvedCartId =
    cartId || (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null) || null;
  const selectedAddressId = selectedAddress?.id ? String(selectedAddress.id) : null;
  const tacaVoucherId = selectedTacaVoucher?.voucher_id || selectedTacaVoucher?.id || null;
  const freeshipVoucherId = selectedFreeshipVoucher?.voucher_id || selectedFreeshipVoucher?.id || null;
  const previewVoucherKey = [
    ...selectedShopVouchers.map((v) => v?.voucher_id || v?.id),
    tacaVoucherId,
    freeshipVoucherId,
  ]
    .filter(Boolean)
    .map(String)
    .join('|');
  const previewVoucherIds = useMemo(
    () => (previewVoucherKey ? previewVoucherKey.split('|') : []),
    [previewVoucherKey]
  );

  const handleRetryPreview = () => {
    manualPreviewRetryRef.current = true;
    setPreviewRetryNonce((n) => n + 1);
  };

  // Tích hợp POST /checkout/preview khi đủ dữ liệu bắt buộc (cart_id + selected_item_ids + address_id)
  useEffect(() => {
    let previewReq = null;
    const isImmediateRetry = manualPreviewRetryRef.current;
    manualPreviewRetryRef.current = false;

    const hasRequiredPreviewData =
      canFetchAccountData &&
      items.length > 0 &&
      (isMockMode() || (Boolean(resolvedCartId) && Boolean(selectedAddressId)));

    if (!hasRequiredPreviewData) {
      setPreviewLoading(false);
      setPreviewError('');
      setPreviewSummary(null);
      setPreviewWarnings((prev) => (prev.length === 0 ? prev : []));
      setPreviewRawWarnings((prev) => (prev.length === 0 ? prev : []));
      return undefined;
    }

    // Xóa preview cũ ngay khi dependency thay đổi để không hiển thị tổng tiền stale trong thời gian chờ
    setPreviewSummary(null);
    setPreviewWarnings((prev) => (prev.length === 0 ? prev : []));
    setPreviewRawWarnings((prev) => (prev.length === 0 ? prev : []));
    setPreviewError('');
    setPreviewLoading(true);

    const runPreview = () => {
      previewReq = getSessionController().beginPreviewRequest();
      executeCheckoutPreview({
        orderApi,
        cartId: resolvedCartId,
        items,
        addressId: selectedAddressId,
        voucherIds: previewVoucherIds,
        signal: previewReq.signal,
        formatCheckoutWarnings,
        setPreviewSummary,
        setPreviewWarnings,
        setPreviewRawWarnings,
        setPreviewLoading,
        setPreviewError,
        isMockModeFn: isMockMode,
        isMounted: () => isMountedRef.current,
        isSessionActive: previewReq.isValid,
      });
    };

    const timer = setTimeout(runPreview, isImmediateRetry ? 0 : 400);
    return () => {
      clearTimeout(timer);
      previewReq?.controller?.abort();
    };
  }, [
    canFetchAccountData,
    checkoutSessionIdentity,
    resolvedCartId,
    selectedAddressId,
    items,
    previewVoucherIds,
    previewRetryNonce,
  ]);

  const handlePlaceOrder = () => {
    if (items.length === 0) {
      toast.warning('Không có sản phẩm nào để thanh toán!');
      navigate('/cart');
      return;
    }
    if (!idempotencyTrackerRef.current) {
      idempotencyTrackerRef.current = createCheckoutAttemptTracker();
    }
    const controller = getSessionController();
    const expectedSession = checkoutSessionIdentity ? String(checkoutSessionIdentity) : null;
    if (controller.getActiveSessionId() !== expectedSession) {
      controller.syncSession(expectedSession, {
        idempotencyTracker: idempotencyTrackerRef.current,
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
        setPreviewLoading,
        setPreviewError,
        setSelectedShopVoucher,
        setSelectedTacaVoucher,
        setSelectedFreeshipVoucher,
        setOrderNote,
        canFetchAccountData,
      });
    }
    return executeCheckoutSubmit({
      submittingRef,
      items,
      canFetchAccountData,
      sessionId: checkoutSessionIdentity,
      sessionController: controller,
      isMounted: () => isMountedRef.current,
      selectedAddress,
      isMockModeFn: isMockMode,
      cartSyncError,
      cartId,
      retryCartSync,
      refreshCart,
      selectedShopVoucher,
      selectedShopVouchers,
      selectedTacaVoucher,
      selectedFreeshipVoucher,
      paymentMethod: effectivePaymentMethod,
      total: breakdown.grandTotal ?? itemsSubtotal,
      effectiveShippingFee: breakdown.shippingFee ?? null,
      orderNote,
      quoteToken: previewSummary?.quote_token || null,
      quoteExpiresAt: previewSummary?.expires_at || null,
      codDisabled,
      idempotencyTracker: idempotencyTrackerRef.current,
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
    });
  };

  const handleCheckCheckoutStatus = async ({ silent = false, signal } = {}) => {
    const groupId = pendingPaymentNotice?.checkoutGroupId;
    if (!groupId || checkingCheckoutStatus) return 'SKIPPED';
    setCheckingCheckoutStatus(true);
    try {
      const statusData = await orderApi.getCheckoutStatus(groupId, { signal });
      if (!isMountedRef.current || signal?.aborted) return 'ABORTED';
      const checkoutStatus = String(statusData?.status || '').toUpperCase();
      const nextAction = statusData?.payment_next_action || {};

      if (checkoutStatus === 'FAILED' || checkoutStatus === 'COMPENSATED') {
        setPendingPaymentNotice(null);
        setPendingPayment(null);
        setIsVnpayModalOpen(false);
        const failMsg =
          'Đơn hàng đã tự động hủy do sản phẩm hết hàng hoặc lỗi khởi tạo thanh toán. Vui lòng kiểm tra lại giỏ hàng và đặt lại đơn mới.';
        setCheckoutError(failMsg);
        toast.error(failMsg);
        return 'TERMINAL';
      }

      if (nextAction?.type === 'VNPAY_QR' && nextAction?.payment_id) {
        const polledOrders = Array.isArray(statusData?.orders) && statusData.orders.length > 0
          ? statusData.orders.map((o) => ({
              orderId: o?.order_id || o?.id || null,
              orderNumber: o?.order_number || o?.orderNumber || o?.order_id || '',
              shopId: o?.shop_id || null,
              status: o?.status || null,
            }))
          : pendingPaymentNotice?.orders || [];
        setPendingPaymentNotice(null);
        setCheckoutPollTimedOut(false);
        setPendingPayment({
          paymentId: nextAction.payment_id,
          checkoutGroupId: groupId,
          orderId: pendingPaymentNotice?.orderId || polledOrders[0]?.orderId || null,
          orderNumber: pendingPaymentNotice?.orderNumber || polledOrders[0]?.orderNumber || '',
          orders: polledOrders,
          amount: Number(nextAction?.amount) > 0 ? Number(nextAction.amount) : null,
          expiresAt:
            nextAction?.expires_at ||
            statusData?.reservation_expires_at ||
            pendingPaymentNotice?.expiresAt ||
            null,
          qrPayload: nextAction?.qr_payload || '',
          paymentUrl: nextAction?.payment_url || '',
        });
        setIsVnpayModalOpen(true);
        return 'TERMINAL';
      } else if (checkoutStatus === 'ORDERS_CREATED' && nextAction?.type === 'NONE') {
        const createdOrders = pendingPaymentNotice?.orders || statusData?.orders || [];
        setPendingPaymentNotice(null);
        setCheckoutPollTimedOut(false);
        clearCheckoutGroupRecovery();
        toast.success(
          createdOrders.length > 1
            ? `${createdOrders.length} đơn hàng con đã được khởi tạo thành công.`
            : 'Đơn hàng đã được khởi tạo thành công.'
        );
        const createdOrderId = pendingPaymentNotice?.orderId || statusData?.orders?.[0]?.order_id;
        navigate(createdOrders.length > 1 ? '/account/orders' : createdOrderId ? `/account/orders/${createdOrderId}` : '/account/orders');
        return 'TERMINAL';
      } else if (
        checkoutStatus === 'PENDING' ||
        checkoutStatus === 'RECONCILING' ||
        checkoutStatus === 'INITIATED' ||
        checkoutStatus === 'RESERVED'
      ) {
        if (!silent) {
          toast.info('Hệ thống đang giữ hàng và khởi tạo phiên thanh toán. Vui lòng kiểm tra lại sau ít giây.');
        }
        return 'PENDING';
      } else {
        if (!silent) {
          toast.info('Giao dịch VNPAY vẫn đang được khởi tạo. Vui lòng thử lại sau ít phút.');
        }
        return 'PENDING';
      }
    } catch (err) {
      if (!isCancellation(err) && !signal?.aborted && !silent) {
        toast.error(getSafeErrorMessage(err, 'Không thể kiểm tra trạng thái thanh toán lúc này.'));
      }
      return 'ERROR';
    } finally {
      if (isMountedRef.current) {
        setCheckingCheckoutStatus(false);
      }
    }
  };

  const checkCheckoutStatusRef = useRef(handleCheckCheckoutStatus);
  useEffect(() => {
    checkCheckoutStatusRef.current = handleCheckCheckoutStatus;
  });

  // Tự động kiểm tra lại trạng thái tối đa 5 lần (mỗi 4 giây) khi đang chờ RETRY_LATER
  useEffect(() => {
    const groupId = pendingPaymentNotice?.checkoutGroupId;
    if (!groupId || isMockMode()) return undefined;
    let cancelled = false;
    let attempts = 0;
    let timerId = null;
    const controller = new AbortController();

    const schedulePoll = () => {
      if (cancelled) return;
      if (attempts >= 5) {
        setCheckoutPollTimedOut(true);
        return;
      }
      timerId = setTimeout(async () => {
        if (cancelled) return;
        attempts += 1;
        const outcome = await checkCheckoutStatusRef.current?.({
          silent: true,
          signal: controller.signal,
        });
        if (!cancelled && outcome === 'PENDING') {
          if (attempts < 5) {
            schedulePoll();
          } else {
            setCheckoutPollTimedOut(true);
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
  }, [pendingPaymentNotice?.checkoutGroupId]);

  const handlePaymentSuccess = async ({ paymentId, orderId }) => {
    const controller = getSessionController();
    const capturedEpoch = controller.getSessionEpoch();
    const capturedSessionId = controller.getActiveSessionId();
    const isStillSameSession = () =>
      isMountedRef.current && controller.isSessionActive(capturedEpoch, capturedSessionId);

    try {
      if (orderId && paymentId) {
        await orderApi.markOrderPaid(orderId, paymentId);
      }
      if (!isStillSameSession()) return;
      clearCheckoutGroupRecovery();
      if (typeof refreshCart === 'function') {
        refreshCart();
      }
      setIsVnpayModalOpen(false);
      navigate('/account/orders');
    } catch (err) {
      if (!isStillSameSession()) return;
      clearCheckoutGroupRecovery();
      if (typeof refreshCart === 'function') {
        refreshCart();
      }
      if (!isCancellation(err)) {
        toast.warning(getSafeErrorMessage(err, 'Không thể đồng bộ trạng thái thanh toán lúc này. Vui lòng kiểm tra trong Đơn mua.'));
      }
      setIsVnpayModalOpen(false);
      navigate('/account/orders');
    }
  };

  // Thông tin địa chỉ hiển thị (không hardcode dữ liệu giả khi chưa có selectedAddress)
  const recipientName = selectedAddress
    ? selectedAddress.recipient || selectedAddress.recipient_name || selectedAddress.name || user?.full_name || 'Người nhận hàng'
    : '';
  const rawRecipientPhone = selectedAddress ? (selectedAddress.phone || '') : '';
  const recipientPhone = rawRecipientPhone ? formatPhoneDisplay(rawRecipientPhone) : '';
  const recipientFullAddress = selectedAddress
    ? [
        selectedAddress.line1 || selectedAddress.detail_address || selectedAddress.address,
        selectedAddress.line2,
        selectedAddress.ward || selectedAddress.ward_name,
        selectedAddress.district || selectedAddress.district_name,
        selectedAddress.province || selectedAddress.province_name
      ].filter(Boolean).join(', ')
    : '';

  return (
    <div className="pb-4 sm:pb-8 lg:pb-12">
      {/* Breadcrumb */}
      <div className="py-1 sm:py-2 text-[13px] text-taca-text-muted">
        <Link to="/" className="hover:text-taca-primary text-inherit no-underline">Trang chủ</Link>
        <span className="mx-2">/</span>
        <Link to="/cart" className="hover:text-taca-primary text-inherit no-underline">Giỏ hàng</Link>
        <span className="mx-2">/</span>
        <span className="text-taca-text-main font-semibold">Thanh toán</span>
      </div>

      <div className="mt-3 sm:mt-4">
        <h1 className="text-2xl font-bold text-taca-text-main mb-6">Thanh toán</h1>

        {!canFetchAccountData && (
          <div className="mb-6">
            <AlertBanner
              variant="warning"
              title="Cần đăng nhập để đặt hàng"
              message="Vui lòng đăng nhập tài khoản Taca để chọn địa chỉ giao hàng và hoàn tất thanh toán."
              action={(
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={openAuthModal}
                >
                  <LogIn className="w-4 h-4 mr-1.5" />
                  Đăng nhập
                </Button>
              )}
            />
          </div>
        )}

        {pendingPayment?.paymentId && !isVnpayModalOpen && (
          <div className="mb-6">
            <AlertBanner
              variant="info"
              title={
                pendingPayment.orderNumber
                  ? `Đơn hàng #${pendingPayment.orderNumber} đang chờ thanh toán VNPAY`
                  : 'Đơn hàng đang chờ thanh toán VNPAY'
              }
              message="Đơn hàng đã được tạo. Bạn có thể mở lại mã QR VNPAY để hoàn tất thanh toán hoặc kiểm tra trong Chi tiết đơn hàng."
              action={(
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => setIsVnpayModalOpen(true)}
                  >
                    Mở lại mã QR VNPAY
                  </Button>
                  {pendingPayment.orderId && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => navigate(`/account/orders/${pendingPayment.orderId}`)}
                    >
                      Xem chi tiết đơn hàng
                    </Button>
                  )}
                </div>
              )}
            />
          </div>
        )}

        {pendingPaymentNotice && (
          <div className="mb-6">
            <AlertBanner
              variant="info"
              title={
                Array.isArray(pendingPaymentNotice.orders) && pendingPaymentNotice.orders.length > 1
                  ? `${pendingPaymentNotice.orders.length} đơn hàng con đang chờ thanh toán`
                  : pendingPaymentNotice.orderNumber
                    ? `Đơn hàng #${pendingPaymentNotice.orderNumber} đang chờ thanh toán`
                    : 'Đơn hàng đang chờ thanh toán'
              }
              message={
                checkoutPollTimedOut
                  ? `${pendingPaymentNotice.message || ''} Hệ thống đã tạm dừng tự kiểm tra sau 5 lần — vui lòng bấm "Kiểm tra trạng thái thanh toán" hoặc xem trong Đơn hàng của tôi.`.trim()
                  : pendingPaymentNotice.message
              }
              action={(
                <div className="flex flex-wrap gap-2">
                  {pendingPaymentNotice.checkoutGroupId && (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      disabled={checkingCheckoutStatus}
                      onClick={() => handleCheckCheckoutStatus()}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${checkingCheckoutStatus ? 'animate-spin' : ''}`} />
                      {checkingCheckoutStatus ? 'Đang kiểm tra...' : 'Kiểm tra trạng thái thanh toán'}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant={pendingPaymentNotice.checkoutGroupId ? 'outline' : 'primary'}
                    size="sm"
                    onClick={() =>
                      navigate(
                        pendingPaymentNotice.orderId
                          ? `/account/orders/${pendingPaymentNotice.orderId}`
                          : '/account/orders'
                      )
                    }
                  >
                    Xem chi tiết đơn hàng
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => navigate('/account/orders')}
                  >
                    Danh sách đơn mua
                  </Button>
                </div>
              )}
            />
          </div>
        )}

        {canFetchAccountData && cartSyncError && (
          <div className="mb-6">
            <AlertBanner
              variant="error"
              title="Chưa thể đồng bộ sản phẩm Mua ngay"
              message={cartSyncError}
              action={(
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => retryCartSync?.()}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Thử đồng bộ lại
                </Button>
              )}
            />
          </div>
        )}

        {previewWarnings.length > 0 && (
          <div className="mb-6">
            <AlertBanner
              variant="warning"
              title="Lưu ý cập nhật từ giỏ hàng"
              message={previewWarnings.join(' ')}
              action={missingQuoteToken && !previewLoading && !previewError ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRetryPreview}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Cập nhật báo giá
                </Button>
              ) : undefined}
            />
          </div>
        )}

        {isMissingOrInvalidIntent && !pendingPayment?.paymentId && !pendingPaymentNotice && (
          <div className="mb-6">
            <AlertBanner
              variant="warning"
              title="Không có sản phẩm nào được chọn để thanh toán"
              message="Phiên chọn sản phẩm thanh toán không tồn tại hoặc đã hết hạn. Vui lòng quay lại giỏ hàng để chọn sản phẩm hoặc chọn Mua ngay từ trang sản phẩm."
              action={(
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => navigate('/cart')}
                  >
                    Quay lại giỏ hàng
                  </Button>
                  <button
                    type="button"
                    onClick={() => navigate('/')}
                    className="text-[13px] font-semibold text-taca-primary hover:underline bg-transparent border-0 p-0 cursor-pointer"
                  >
                    Tiếp tục mua sắm
                  </button>
                </div>
              )}
            />
          </div>
        )}

        {previewError && !previewLoading && (
          <div className="mb-6">
            <AlertBanner
              variant="warning"
              title="Không thể tạm tính chi tiết đơn hàng"
              message={previewError}
              action={(
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRetryPreview}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Thử lại
                </Button>
              )}
            />
          </div>
        )}

        {(isQuoteExpired || (missingQuoteToken && !hasBlockingWarnings)) && !previewLoading && !previewError && (
          <div className="mb-6">
            <AlertBanner
              variant="warning"
              title={isQuoteExpired ? 'Báo giá đơn hàng đã hết hạn' : 'Chưa có báo giá hợp lệ'}
              message={
                isQuoteExpired
                  ? 'Báo giá tạm tính đã quá thời hạn hiệu lực. Vui lòng cập nhật báo giá mới trước khi đặt hàng.'
                  : 'Chưa nhận được mã báo giá hợp lệ từ máy chủ. Vui lòng cập nhật báo giá trước khi đặt hàng.'
              }
              action={(
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={handleRetryPreview}
                >
                  <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                  Cập nhật báo giá
                </Button>
              )}
            />
          </div>
        )}

        {checkoutError && (
          <div className="mb-6 p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 animate-in fade-in">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h4 className="text-[13px] font-bold text-amber-900 uppercase">Thông báo đặt hàng</h4>
              <p className="text-[12px] text-amber-800 mt-0.5">{checkoutError}</p>
            </div>
          </div>
        )}
        
        <div className="flex flex-col lg:flex-row gap-6 items-start">
          {/* Left Column */}
          <div className="flex-1 space-y-6 w-full">
            
            {/* 1. Địa chỉ nhận hàng */}
            <div className="bg-white rounded-lg p-4 sm:p-6 shadow-sm border border-taca-border">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase">1. ĐỊA CHỈ NHẬN HÀNG</h2>
                {canFetchAccountData && (
                  <button
                    type="button"
                    onClick={() => setIsAddressModalOpen(true)}
                    className="bg-white border border-taca-border rounded-lg px-4 py-1.5 text-[12px] font-bold text-taca-primary hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    {selectedAddress ? 'Thay đổi' : 'Chọn / Thêm địa chỉ'}
                  </button>
                )}
              </div>

              {!canFetchAccountData ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-[13px] text-slate-600">
                    Đăng nhập để tải các địa chỉ giao hàng đã lưu hoặc thêm địa chỉ mới.
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={openAuthModal}>
                    Đăng nhập ngay
                  </Button>
                </div>
              ) : addressesLoading ? (
                <div className="animate-pulse space-y-2.5 py-1" data-testid="checkout-address-loading">
                  <div className="h-4 w-48 bg-slate-200 rounded" />
                  <div className="h-3.5 w-full max-w-md bg-slate-200 rounded" />
                </div>
              ) : addressesError ? (
                <AlertBanner
                  variant="error"
                  title="Không thể tải địa chỉ giao hàng"
                  message={addressesError}
                  action={(
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => fetchAddresses()}
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                      Thử lại
                    </Button>
                  )}
                />
              ) : !selectedAddress ? (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-[13px] font-semibold text-slate-800 m-0">
                        Chưa có địa chỉ giao hàng
                      </p>
                      <p className="text-[12px] text-slate-500 mt-0.5 mb-0">
                        Vui lòng thêm địa chỉ nhận hàng để tiếp tục đặt hàng.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => setIsAddressModalOpen(true)}
                  >
                    <Plus className="w-3.5 h-3.5 mr-1" />
                    Thêm địa chỉ
                  </Button>
                </div>
              ) : (
                <div className="mt-2 text-[13px] min-w-0">
                  <p className="font-bold text-taca-text-main break-words">
                    {recipientName}
                    {recipientPhone && (
                      <>
                        {' • '}
                        <span className="font-bold text-taca-text-main break-all">{recipientPhone}</span>
                      </>
                    )}
                  </p>
                  <p className="font-medium text-taca-text-muted mt-1 leading-relaxed break-words">
                    {recipientFullAddress || 'Chưa cập nhật chi tiết địa chỉ'}
                  </p>
                </div>
              )}
            </div>

            <CheckoutItemsSection
              items={items}
              previewLoading={previewLoading}
              previewError={previewError}
              breakdown={breakdown}
              itemWarningsById={itemWarningsById}
              formatCurrency={formatCurrency}
            />

            <CheckoutPaymentSection
              paymentMethod={effectivePaymentMethod}
              setPaymentMethod={setPaymentMethod}
              orderNote={orderNote}
              setOrderNote={setOrderNote}
              codDisabled={codDisabled}
              codDisabledReason={codDisabledReason}
            />
          </div>

          <CheckoutSummarySidebar
            items={items}
            breakdown={breakdown}
            previewLoading={previewLoading}
            previewError={previewError}
            canFetchAccountData={canFetchAccountData}
            selectedAddressId={selectedAddressId}
            selectedShopVouchers={selectedShopVouchers}
            selectedTacaVoucher={selectedTacaVoucher}
            selectedFreeshipVoucher={selectedFreeshipVoucher}
            isSubmitting={isSubmitting}
            pendingPaymentNotice={pendingPaymentNotice}
            pendingPayment={pendingPayment}
            quoteExpired={isQuoteExpired}
            missingQuoteToken={missingQuoteToken}
            onOpenVoucherModal={() => setIsVoucherModalOpen(true)}
            onPlaceOrder={handlePlaceOrder}
            formatCurrency={formatCurrency}
          />
        </div>
      </div>

      {/* Modal chọn địa chỉ nhận hàng đã lưu */}
      <DeliveryAddressModal 
        isOpen={isAddressModalOpen} 
        onClose={() => setIsAddressModalOpen(false)} 
        addresses={addresses}
        selectedAddress={selectedAddress}
        onSelectAddress={(addr) => {
          setSelectedAddress(addr);
          setIsAddressModalOpen(false);
        }}
        onAddressCreated={(newAddr) => {
          fetchAddresses();
          if (newAddr) setSelectedAddress(newAddr);
        }}
      />


      {/* Modal chọn voucher (hỗ trợ 3 slots: Shop mỗi shop 1, Sàn, Freeship) */}
      <ApplyVoucherModal 
        isOpen={isVoucherModalOpen} 
        onClose={() => setIsVoucherModalOpen(false)}
        selectedShopVoucher={selectedShopVoucher}
        selectedShopVouchers={selectedShopVouchers}
        selectedTacaVoucher={selectedTacaVoucher}
        selectedFreeshipVoucher={selectedFreeshipVoucher}
        subtotal={breakdown.subtotal}
        shippingFee={breakdown.shippingFee ?? 0}
        cartId={resolvedCartId}
        itemIds={selectedItemIdsList}
        shopSubtotals={shopSubtotals}
        onApplyVouchers={({ shopVoucher, shopVouchers, tacaVoucher, freeshipVoucher }) => {
          const nextShops = Array.isArray(shopVouchers)
            ? shopVouchers
            : shopVoucher
              ? [shopVoucher]
              : [];
          setSelectedShopVouchers(nextShops);
          setSelectedTacaVoucher(tacaVoucher);
          setSelectedFreeshipVoucher(freeshipVoucher);
        }}
      />

      {/* Modal mã QR VNPAY (chỉ mở khi có paymentId thật) */}
      {pendingPayment?.paymentId && (
        <VnpayQrModal
          isOpen={isVnpayModalOpen}
          onClose={() => setIsVnpayModalOpen(false)}
          paymentId={pendingPayment.paymentId}
          orderId={pendingPayment.orderId}
          orders={pendingPayment.orders || []}
          expiresAt={pendingPayment.expiresAt}
          qrPayload={pendingPayment.qrPayload}
          paymentUrl={pendingPayment.paymentUrl}
          amount={pendingPayment.amount ?? null}
          onPaymentSuccess={handlePaymentSuccess}
        />
      )}
    </div>
  );
}
