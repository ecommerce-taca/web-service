import { useState, useEffect, useRef } from 'react';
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
import { Check, AlertTriangle, LogIn, MapPin, Plus, RefreshCw } from 'lucide-react';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { formatCheckoutWarnings } from '../utils/checkoutWarning';
import { createCheckoutAttemptTracker } from '../utils/checkoutIdempotency';
import {
  createCheckoutSessionController,
  executeCheckoutPreview,
  executeCheckoutSubmit,
  loadAddressesData,
} from '../utils/checkoutSubmission';

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user, isAuthenticated, openAuthModal } = useAuth();
  const { cartId, selectedItems, refreshCart, cartSyncError, retryCartSync } = useCart();

  const canFetchAccountData = isAuthenticated || isMockMode();
  const checkoutSessionIdentity = canFetchAccountData
    ? String(user?.id || user?.user_id || user?.email || 'authenticated')
    : null;

  // Danh sách sản phẩm thanh toán: chỉ lấy các sản phẩm được chọn và còn khả dụng
  const items = selectedItems.filter((item) => item.available !== false);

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

  // Tính tiền cơ bản
  const subtotal = items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const shippingFee = subtotal >= 5000000 || subtotal === 0 ? 0 : 30000;

  // Quản lý voucher linh hoạt theo chuẩn 3-slot: SHOP, PLATFORM, FREESHIP
  // Chỉ tự chọn voucher mẫu khi đang ở chế độ Mock (tránh gửi voucher giả lên BE gây 400 CHECKOUT_VOUCHER_INVALID)
  const [selectedShopVoucher, setSelectedShopVoucher] = useState(() => {
    if (isMockMode() && subtotal >= 10000000) {
      return {
        id: 'SHOP_DISCOUNT_APPLE300K',
        code: 'APPLE300K',
        title: 'Giảm 300.000 ₫',
        discount_amount: 300000,
        provider: 'SHOP'
      };
    }
    return null;
  });

  const [selectedTacaVoucher, setSelectedTacaVoucher] = useState(() => {
    if (isMockMode() && subtotal >= 5000000) {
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
    if (isMockMode() && subtotal >= 150000 && shippingFee > 0) {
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

  // Giảm giá tính động dựa trên voucher đang được chọn thực tế (tối đa 3 slots)
  const shopDiscount = selectedShopVoucher ? (selectedShopVoucher.discount_amount || 0) : 0;
  const tacaDiscount = selectedTacaVoucher ? (selectedTacaVoucher.discount_amount || 0) : 0;
  const freeshipDiscount = selectedFreeshipVoucher
    ? Math.min(shippingFee, selectedFreeshipVoucher.discount_amount || 0)
    : 0;
  const effectiveShippingFee = Math.max(0, shippingFee - freeshipDiscount);
  const total = Math.max(0, subtotal + effectiveShippingFee - shopDiscount - tacaDiscount);

  const [pendingPayment, setPendingPayment] = useState(null);
  const [pendingPaymentNotice, setPendingPaymentNotice] = useState(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [previewWarnings, setPreviewWarnings] = useState([]);
  const [previewSummary, setPreviewSummary] = useState(null);
  const [prevSessionIdentity, setPrevSessionIdentity] = useState(checkoutSessionIdentity);

  // Xóa ngay UI state của tài khoản cũ trong cùng frame render khi đổi session (tránh flash địa chỉ/QR của A cho B)
  if (prevSessionIdentity !== checkoutSessionIdentity) {
    setPrevSessionIdentity(checkoutSessionIdentity);
    setAddresses([]);
    setSelectedAddress(null);
    setAddressesError('');
    setAddressesLoading(Boolean(canFetchAccountData));
    setPendingPayment(null);
    setPendingPaymentNotice(null);
    setIsVnpayModalOpen(false);
    setCheckoutError('');
    setPreviewSummary(null);
    setPreviewWarnings([]);
    setIsSubmitting(false);
    setIsAddressModalOpen(false);
    setIsVoucherModalOpen(false);
    setSelectedShopVoucher(null);
    setSelectedTacaVoucher(null);
    setSelectedFreeshipVoucher(null);
    setOrderNote('');
  }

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

  // Tích hợp POST /checkout/preview để backend thẩm định giá và cảnh báo tồn kho trước khi submit (P2)
  useEffect(() => {
    let previewReq = null;
    const runPreview = () => {
      if (items.length === 0 || !canFetchAccountData) {
        setPreviewSummary(null);
        setPreviewWarnings([]);
        return;
      }
      previewReq = getSessionController().beginPreviewRequest();
      const voucherIds = [
        selectedShopVoucher?.voucher_id || selectedShopVoucher?.id,
        selectedTacaVoucher?.voucher_id || selectedTacaVoucher?.id,
        selectedFreeshipVoucher?.voucher_id || selectedFreeshipVoucher?.id,
      ].filter(Boolean);
      executeCheckoutPreview({
        orderApi,
        cartId,
        items,
        addressId: selectedAddress?.id,
        voucherIds,
        signal: previewReq.signal,
        formatCheckoutWarnings,
        setPreviewSummary,
        setPreviewWarnings,
        isMounted: () => isMountedRef.current,
        isSessionActive: previewReq.isValid,
      });
    };

    const timer = setTimeout(runPreview, 400);
    return () => {
      clearTimeout(timer);
      previewReq?.controller?.abort();
    };
  }, [canFetchAccountData, checkoutSessionIdentity, cartId, items, selectedAddress, selectedShopVoucher, selectedTacaVoucher, selectedFreeshipVoucher, subtotal, shippingFee, shopDiscount, tacaDiscount, freeshipDiscount, total]);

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
      selectedTacaVoucher,
      selectedFreeshipVoucher,
      paymentMethod,
      total,
      effectiveShippingFee,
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
      setIsVnpayModalOpen(false);
      navigate('/account/orders');
    } catch (err) {
      if (!isStillSameSession()) return;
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
                <div className="mt-2 text-[13px]">
                  <p className="font-bold text-taca-text-main">
                    {recipientName}
                    {recipientPhone && (
                      <>
                        {' • '}
                        <span className="font-bold text-taca-text-main">{recipientPhone}</span>
                      </>
                    )}
                  </p>
                  <p className="font-medium text-taca-text-muted mt-1 leading-relaxed">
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
                        <div className="w-20 h-20 bg-slate-50 rounded-lg flex-shrink-0 overflow-hidden border border-taca-border">
                          <img src={item.image} alt={item.name} className="w-full h-full object-cover" />
                        </div>
                        <div className="ml-3 sm:ml-4 flex flex-col pt-1 min-w-0">
                          <h3 className="text-[13px] font-bold text-taca-text-main line-clamp-2 leading-snug">{item.name}</h3>
                          <p className="text-[11px] font-medium text-taca-text-muted mt-1">{item.variant} - SL: {item.quantity}</p>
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
                <p className="text-[12px] font-bold text-emerald-600 flex items-center gap-1.5">
                  {shippingFee === 0 ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>Miễn phí vận chuyển tiêu chuẩn toàn quốc</span>
                    </>
                  ) : (
                    'Phí vận chuyển tiêu chuẩn: 30.000 ₫'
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
                {(selectedShopVoucher || selectedTacaVoucher || selectedFreeshipVoucher) ? 'Đổi voucher' : 'Chọn voucher'}
              </button>
            </div>
            
            <div className="space-y-3 mb-6 text-[13px]">
              <div className="flex justify-between">
                <span className="text-taca-text-muted">Tạm tính ({items.length} món)</span>
                <span className="font-bold text-taca-text-main">
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(subtotal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-taca-text-muted">Phí vận chuyển</span>
                <span className="font-bold text-taca-text-main">
                  {shippingFee === 0 ? (
                    'Miễn phí'
                  ) : freeshipDiscount > 0 ? (
                    <span>
                      <span className="line-through text-slate-400 mr-1.5">{new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(shippingFee)}</span>
                      <span className="text-emerald-600">{effectiveShippingFee === 0 ? 'Miễn phí' : new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(effectiveShippingFee)}</span>
                    </span>
                  ) : (
                    new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(shippingFee)
                  )}
                </span>
              </div>
              {shopDiscount > 0 && selectedShopVoucher && (
                <div className="flex justify-between text-taca-sale">
                  <span>Shop • {selectedShopVoucher.code}</span>
                  <span className="font-bold">- {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(shopDiscount)}</span>
                </div>
              )}
              {tacaDiscount > 0 && selectedTacaVoucher && (
                <div className="flex justify-between text-taca-primary">
                  <span>Taca • {selectedTacaVoucher.code}</span>
                  <span className="font-bold">- {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(tacaDiscount)}</span>
                </div>
              )}
              {freeshipDiscount > 0 && selectedFreeshipVoucher && (
                <div className="flex justify-between text-emerald-600">
                  <span>Freeship • {selectedFreeshipVoucher.code}</span>
                  <span className="font-bold">- {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(freeshipDiscount)}</span>
                </div>
              )}
            </div>

            <div className="border-t border-taca-border pt-4 mb-6">
              <div className="flex justify-between items-center">
                <span className="text-[14px] font-extrabold text-taca-text-main">Tổng thanh toán</span>
                <span className="text-[20px] font-extrabold text-taca-sale">
                  {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(
                    previewSummary?.total ?? previewSummary?.grand_total ?? total
                  )}
                </span>
              </div>
            </div>

            <Button 
              variant="primary"
              onClick={handlePlaceOrder}
              disabled={items.length === 0 || isSubmitting || Boolean(pendingPaymentNotice)}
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


      {/* Modal chọn voucher (hỗ trợ 3 slots: Shop, Sàn, Freeship) */}
      <ApplyVoucherModal 
        isOpen={isVoucherModalOpen} 
        onClose={() => setIsVoucherModalOpen(false)}
        selectedShopVoucher={selectedShopVoucher}
        selectedTacaVoucher={selectedTacaVoucher}
        selectedFreeshipVoucher={selectedFreeshipVoucher}
        subtotal={subtotal}
        shippingFee={shippingFee}
        onApplyVouchers={({ shopVoucher, tacaVoucher, freeshipVoucher }) => {
          setSelectedShopVoucher(shopVoucher);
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
          amount={pendingPayment.amount || total}
          onPaymentSuccess={handlePaymentSuccess}
        />
      )}
    </div>
  );
}
