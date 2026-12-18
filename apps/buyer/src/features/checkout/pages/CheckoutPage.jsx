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
import { Check, AlertTriangle, LogIn, MapPin, Package, Plus, RefreshCw } from 'lucide-react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { formatCheckoutWarnings } from '../utils/checkoutWarning';
import { createCheckoutAttemptTracker } from '../utils/checkoutIdempotency';
import {
  parseCheckoutIntentRaw,
  readCheckoutIntentRaw,
  resolveCheckoutItemsFromIntent,
} from '../utils/checkoutIntent';
import {
  createCheckoutSessionController,
  executeCheckoutPreview,
  executeCheckoutSubmit,
  loadAddressesData,
  resolveCheckoutBreakdown,
} from '../utils/checkoutSubmission';

function CheckoutItemThumb({ src, alt }) {
  const [failedSrc, setFailedSrc] = useState(null);
  const showImage = Boolean(src) && failedSrc !== src;
  return (
    <div className="w-20 h-20 bg-slate-50 rounded-lg flex-shrink-0 overflow-hidden border border-taca-border flex items-center justify-center">
      {showImage ? (
        <img
          src={src}
          alt={alt}
          width={80}
          height={80}
          loading="lazy"
          decoding="async"
          onError={() => setFailedSrc(src)}
          className="w-full h-full object-cover"
        />
      ) : (
        <Package className="w-7 h-7 text-slate-300" aria-hidden="true" />
      )}
    </div>
  );
}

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
  const [checkoutError, setCheckoutError] = useState('');
  const [previewWarnings, setPreviewWarnings] = useState([]);
  const [previewSummary, setPreviewSummary] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewRetryNonce, setPreviewRetryNonce] = useState(0);
  const manualPreviewRetryRef = useRef(false);

  const breakdown = useMemo(
    () =>
      resolveCheckoutBreakdown({
        items,
        previewSummary,
        previewLoading,
        previewError,
      }),
    [items, previewSummary, previewLoading, previewError]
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
      return undefined;
    }

    // Xóa preview cũ ngay khi dependency thay đổi để không hiển thị tổng tiền stale trong thời gian chờ
    setPreviewSummary(null);
    setPreviewWarnings((prev) => (prev.length === 0 ? prev : []));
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
      paymentMethod,
      total: breakdown.grandTotal ?? itemsSubtotal,
      effectiveShippingFee: breakdown.shippingFee ?? 0,
      orderNote,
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
      if (typeof refreshCart === 'function') {
        refreshCart();
      }
      setIsVnpayModalOpen(false);
      navigate('/account/orders');
    } catch (err) {
      if (!isStillSameSession()) return;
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
                pendingPaymentNotice.orderNumber
                  ? `Đơn hàng #${pendingPaymentNotice.orderNumber} đang chờ thanh toán`
                  : 'Đơn hàng đang chờ thanh toán'
              }
              message={pendingPaymentNotice.message}
              action={(
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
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
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={() => navigate('/cart')}
                  >
                    Quay lại giỏ hàng
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => navigate('/')}
                  >
                    Chọn sản phẩm lại
                  </Button>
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

            {/* 2. Sản phẩm & Vận chuyển */}
            <div className="bg-white rounded-lg p-4 sm:p-6 shadow-sm border border-taca-border">
              <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase mb-6">2. SẢN PHẨM & VẬN CHUYỂN</h2>
              
              <div className="space-y-6">
                {items.length === 0 ? (
                  <p className="text-sm text-taca-text-muted">Chưa có sản phẩm nào được chọn.</p>
                ) : (
                  items.map(item => (
                    <div key={item.id} className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100 last:border-0 last:pb-0">
                      <div className="flex items-start min-w-0">
                        <CheckoutItemThumb src={item.image} alt={item.name} />
                        <div className="ml-3 sm:ml-4 flex flex-col pt-1 min-w-0">
                          <h3 className="text-[13px] font-bold text-taca-text-main line-clamp-2 leading-snug break-words">{item.name}</h3>
                          <p className="text-[11px] font-medium text-taca-text-muted mt-1 break-words">{item.variant} - SL: {item.quantity}</p>
                        </div>
                      </div>
                      <div className="text-[13px] font-extrabold text-taca-sale sm:pt-1 flex-shrink-0 sm:ml-4 text-right">
                        {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(item.price * item.quantity)}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="mt-6 pt-4 border-t border-taca-border">
                <p className="text-[12px] font-bold text-slate-600 flex items-center gap-1.5">
                  {previewLoading ? (
                    <span>Đang tính phí vận chuyển từ hệ thống...</span>
                  ) : previewError ? (
                    <span className="text-amber-700">Chưa thể xác định phí vận chuyển. Vui lòng thử tạm tính lại.</span>
                  ) : !breakdown.hasValidPreview ? (
                    <span>Phí vận chuyển tiêu chuẩn sẽ được tính sau khi chọn địa chỉ nhận hàng.</span>
                  ) : breakdown.shippingFee === 0 ? (
                    <span className="text-emerald-600 flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5" />
                      <span>Miễn phí vận chuyển tiêu chuẩn</span>
                    </span>
                  ) : breakdown.shippingFee !== null ? (
                    <span className="text-emerald-700">
                      Phí vận chuyển dự kiến: {formatCurrency(breakdown.shippingFee)}
                    </span>
                  ) : (
                    <span>Phí vận chuyển sẽ được xác nhận theo đơn vị vận chuyển.</span>
                  )}
                </p>
              </div>
            </div>

            {/* 3. Phương thức thanh toán - Đã XÓA Thẻ quốc tế theo yêu cầu */}
            <div className="bg-white rounded-lg p-6 shadow-sm border border-taca-border">
              <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase mb-4">3. PHƯƠNG THỨC THANH TOÁN</h2>
              <div className="flex flex-wrap gap-4">
                {['COD', 'VNPAY QR'].map(method => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => setPaymentMethod(method)}
                    className={`px-5 py-2.5 border rounded-lg flex items-center transition-colors cursor-pointer ${
                      paymentMethod === method 
                        ? 'border-taca-primary bg-indigo-50/50 text-taca-primary font-bold' 
                        : 'border-taca-border bg-white text-taca-text-muted hover:bg-slate-50'
                    }`}
                  >
                    <span className={`w-3.5 h-3.5 rounded-full mr-2.5 flex items-center justify-center border ${
                      paymentMethod === method ? 'border-taca-primary' : 'border-slate-300'
                    }`}>
                      {paymentMethod === method && <span className="w-2 h-2 bg-taca-primary rounded-full"></span>}
                    </span>
                    <span className="text-[13px] font-medium">{method}</span>
                  </button>
                ))}
              </div>

              {isMockMode() && (
                <div className="mt-6">
                  <label htmlFor="order-notes" className="text-[12px] font-bold text-taca-text-main block mb-2">Lời nhắn cho người bán</label>
                  <textarea 
                    id="order-notes"
                    value={orderNote}
                    onChange={(e) => setOrderNote(e.target.value)}
                    placeholder="Nhập ghi chú giao hàng hoặc dặn dò shop..."
                    className="w-full border border-taca-border bg-white rounded-lg p-3 text-[12px] font-medium text-taca-text-main focus:outline-none focus:ring-1 focus:ring-taca-primary focus:border-taca-primary resize-none"
                    rows="3"
                  ></textarea>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Order Summary */}
          <div className="w-full lg:w-[380px] bg-white rounded-lg p-6 shadow-sm border border-taca-border flex flex-col flex-shrink-0">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase">ĐƠN HÀNG CỦA BẠN</h2>
              <button 
                type="button"
                onClick={() => setIsVoucherModalOpen(true)}
                className="text-taca-primary border border-taca-border rounded-lg px-3 py-1 text-[11px] font-bold hover:bg-indigo-50 transition-colors cursor-pointer bg-transparent"
              >
                {(selectedShopVouchers.length > 0 || selectedTacaVoucher || selectedFreeshipVoucher) ? 'Đổi voucher' : 'Chọn voucher'}
              </button>
            </div>
            
            <div className="space-y-3 mb-6 text-[13px]">
              <div className="flex justify-between">
                <span className="text-taca-text-muted">Tạm tính ({items.length} món)</span>
                <span className="font-bold text-taca-text-main">
                  {formatCurrency(breakdown.subtotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-taca-text-muted">Phí vận chuyển</span>
                <span className="font-bold text-taca-text-main">
                  {previewLoading ? (
                    <span className="text-slate-500 font-medium">Đang tính...</span>
                  ) : !breakdown.hasValidPreview || breakdown.shippingFee === null ? (
                    <span className="text-slate-500 font-medium">Chưa xác định</span>
                  ) : breakdown.shippingFee === 0 ? (
                    <span className="text-emerald-600">Miễn phí</span>
                  ) : (
                    formatCurrency(breakdown.shippingFee)
                  )}
                </span>
              </div>
              {breakdown.hasValidPreview && breakdown.discount !== null && (
                <div className={`flex justify-between ${breakdown.discount > 0 ? 'text-emerald-600' : 'text-taca-text-muted'}`}>
                  <span>Giảm giá voucher</span>
                  <span className="font-bold">
                    {breakdown.discount > 0
                      ? `- ${formatCurrency(breakdown.discount)}`
                      : formatCurrency(0)}
                  </span>
                </div>
              )}
              {!breakdown.hasValidPreview && (selectedShopVouchers.length > 0 || selectedTacaVoucher || selectedFreeshipVoucher) && (
                <div className="flex justify-between text-taca-text-muted">
                  <span>Voucher đã chọn</span>
                  <span className="font-medium text-slate-500">Chờ tạm tính</span>
                </div>
              )}
              {breakdown.hasValidPreview && breakdown.tax !== null && breakdown.tax > 0 && (
                <div className="flex justify-between text-taca-text-muted">
                  <span>Thuế VAT (đã bao gồm)</span>
                  <span className="font-medium text-taca-text-main">
                    {formatCurrency(breakdown.tax)}
                  </span>
                </div>
              )}
            </div>

            <div className="border-t border-taca-border pt-4 mb-6">
              <div className="flex justify-between items-center">
                <span className="text-[14px] font-extrabold text-taca-text-main">Tổng thanh toán</span>
                <span className="text-[20px] font-extrabold text-taca-sale">
                  {previewLoading ? (
                    <span className="text-[15px] font-bold text-slate-500">Đang tạm tính...</span>
                  ) : breakdown.hasValidPreview ? (
                    formatCurrency(breakdown.grandTotal)
                  ) : (
                    <span className="text-[15px] font-bold text-slate-600">Chưa tạm tính</span>
                  )}
                </span>
              </div>
              {!previewLoading && !breakdown.hasValidPreview && (
                <p className="text-[11px] text-slate-500 mt-1.5 mb-0">
                  {previewError
                    ? 'Không thể tải tạm tính từ máy chủ. Nhấn "Thử lại" hoặc kiểm tra lại trước khi đặt hàng.'
                    : !canFetchAccountData
                      ? 'Vui lòng đăng nhập để hệ thống tạm tính phí vận chuyển và ưu đãi.'
                      : !selectedAddressId
                        ? 'Vui lòng chọn địa chỉ nhận hàng để tạm tính chi tiết.'
                        : 'Đang chờ đồng bộ giỏ hàng để tạm tính.'}
                </p>
              )}
            </div>

            <Button 
              variant="primary"
              onClick={handlePlaceOrder}
              disabled={items.length === 0 || isSubmitting || Boolean(pendingPaymentNotice) || Boolean(pendingPayment?.paymentId)}
              className="w-full h-12 text-[14px] font-bold rounded-[8px] uppercase tracking-wider"
            >
              {isSubmitting ? 'Đang xử lý...' : !canFetchAccountData ? 'Đăng nhập để đặt hàng' : 'Đặt hàng ngay'}
            </Button>
            
            <p className="text-[11px] font-medium text-taca-text-muted text-center mt-4">
              Bằng việc đặt hàng, bạn đồng ý với Điều khoản Taca và Chính sách bảo vệ người mua.
            </p>
          </div>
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
          expiresAt={pendingPayment.expiresAt}
          qrPayload={pendingPayment.qrPayload}
          paymentUrl={pendingPayment.paymentUrl}
          amount={pendingPayment.amount ?? breakdown.grandTotal ?? itemsSubtotal}
          onPaymentSuccess={handlePaymentSuccess}
        />
      )}
    </div>
  );
}
