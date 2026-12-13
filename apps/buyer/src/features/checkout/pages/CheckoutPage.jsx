import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCart } from '../../cart/hooks/useCart';
import { useAuth } from '../../auth/hooks/useAuth';
import { addressApi } from '../../account/services/address.api';
import { orderApi } from '../../account/services/order.api';
import { formatPhoneDisplay } from '../../../../../../shared/utils/phone';
import DeliveryAddressModal from '../components/DeliveryAddressModal';
import ApplyVoucherModal from '../components/ApplyVoucherModal';
import VnpayQrModal from '../components/VnpayQrModal';
import { Button, useToast } from '@taca/ui-components';
import { Check, AlertTriangle } from 'lucide-react';
import { getSafeErrorMessage, isCancellation, normalizeError } from '../../../../../../shared/utils/error-normalizer';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { formatCheckoutWarnings } from '../utils/checkoutWarning';

export default function CheckoutPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user } = useAuth();
  const { cartId, selectedItems, refreshCart } = useCart();

  // Danh sách sản phẩm thanh toán: chỉ lấy các sản phẩm được chọn và còn khả dụng
  const items = selectedItems.filter((item) => item.available !== false);

  const [paymentMethod, setPaymentMethod] = useState('COD');
  const [addresses, setAddresses] = useState([]);
  const [selectedAddress, setSelectedAddress] = useState(null);
  const [orderNote, setOrderNote] = useState('');

  // Modals state
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [isVnpayModalOpen, setIsVnpayModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  // Tải danh sách địa chỉ đã lưu trong account (gọi ngay khi mount)
  const fetchAddresses = async () => {
    try {
      const res = await addressApi.getAddresses();
      const list = res.data?.data || res.data || [];
      setAddresses(list);
      if (list.length > 0) {
        setSelectedAddress(prev => prev || list.find(a => a.is_default) || list[0]);
      }
    } catch (e) {
      console.error('Failed to load saved addresses', e);
    }
  };

  useEffect(() => {
    let isMounted = true;
    addressApi.getAddresses()
      .then((res) => {
        if (!isMounted) return;
        const list = res.data?.data || res.data || [];
        setAddresses(list);
        if (list.length > 0) {
          setSelectedAddress(prev => prev || list.find(a => a.is_default) || list[0]);
        }
      })
      .catch((e) => {
        console.error('Failed to load saved addresses', e);
      });
    return () => {
      isMounted = false;
    };
  }, []);

  // Giảm giá tính động dựa trên voucher đang được chọn thực tế (tối đa 3 slots)
  const shopDiscount = selectedShopVoucher ? (selectedShopVoucher.discount_amount || 0) : 0;
  const tacaDiscount = selectedTacaVoucher ? (selectedTacaVoucher.discount_amount || 0) : 0;
  const freeshipDiscount = selectedFreeshipVoucher 
    ? Math.min(shippingFee, selectedFreeshipVoucher.discount_amount || 0) 
    : 0;
  const effectiveShippingFee = Math.max(0, shippingFee - freeshipDiscount);
  const total = Math.max(0, subtotal + effectiveShippingFee - shopDiscount - tacaDiscount);

  const [pendingPayment, setPendingPayment] = useState(null);
  const [checkoutError, setCheckoutError] = useState('');
  const [previewSummary, setPreviewSummary] = useState(null);

  // Tích hợp POST /checkout/preview để backend thẩm định giá và cảnh báo tồn kho trước khi submit (P2)
  useEffect(() => {
    let isMounted = true;
    const runPreview = async () => {
      if (items.length === 0) {
        setPreviewSummary(null);
        return;
      }
      try {
        const voucherIds = [
          selectedShopVoucher?.voucher_id || selectedShopVoucher?.id,
          selectedTacaVoucher?.voucher_id || selectedTacaVoucher?.id,
          selectedFreeshipVoucher?.voucher_id || selectedFreeshipVoucher?.id,
        ].filter(Boolean);
        const activeCartId = cartId || (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null);
        const res = await orderApi.previewCheckout({
          ...(activeCartId ? { cart_id: activeCartId } : {}),
          selected_item_ids: items.map(i => i.item_id || i.id || i.product_id),
          address_id: selectedAddress?.id,
          voucher_ids: voucherIds,
        });
        if (!isMounted) return;
        const previewData = res?.data?.data || res?.data;
        if (previewData && typeof previewData === 'object') {
          setPreviewSummary(previewData.summary || previewData);
        }
        if (previewData?.warnings && previewData.warnings.length > 0) {
          const warningMsgs = formatCheckoutWarnings(previewData.warnings);
          setCheckoutError(warningMsgs.length > 0 ? warningMsgs.join(' ') : '');
        } else {
          setCheckoutError('');
        }
      } catch (err) {
        console.warn('Checkout preview error', err);
      }
    };

    const timer = setTimeout(runPreview, 400);
    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [cartId, items, selectedAddress, selectedShopVoucher, selectedTacaVoucher, selectedFreeshipVoucher, subtotal, shippingFee, shopDiscount, tacaDiscount, freeshipDiscount, total]);

  const handlePlaceOrder = async () => {
    if (items.length === 0) {
      toast.warning('Không có sản phẩm nào để thanh toán!');
      navigate('/cart');
      return;
    }

    if (!selectedAddress?.id && !isMockMode()) {
      setCheckoutError('Vui lòng chọn hoặc thêm địa chỉ giao hàng trước khi đặt hàng.');
      setIsAddressModalOpen(true);
      return;
    }

    if (isSubmitting) return;

    try {
      setIsSubmitting(true);
      setCheckoutError('');

      const voucherCodes = [selectedShopVoucher?.code, selectedTacaVoucher?.code, selectedFreeshipVoucher?.code].filter(Boolean);
      const voucherIds = [
        selectedShopVoucher?.id || selectedShopVoucher?.voucher_id,
        selectedTacaVoucher?.id || selectedTacaVoucher?.voucher_id,
        selectedFreeshipVoucher?.id || selectedFreeshipVoucher?.voucher_id
      ].filter(Boolean);

      const res = await orderApi.createOrder({
        cart_id: cartId || (typeof window !== 'undefined' ? localStorage.getItem('taca_cart_id') : null) || 'cart-default',
        items,
        total,
        shipping_fee: effectiveShippingFee,
        discount_amount: shopDiscount + tacaDiscount + freeshipDiscount,
        voucher_ids: voucherIds,
        voucher_codes: voucherCodes,
        payment_method: paymentMethod === 'VNPAY QR' ? 'VNPAY' : 'COD',
        shipping_address: selectedAddress,
        address_id: selectedAddress?.id,
        note: orderNote
      });

      const responseData = res?.data?.data || res?.data || {};
      const orders = responseData?.orders || (responseData?.data ? [responseData.data] : []);
      const primaryOrder = orders[0] || {};
      const orderId = primaryOrder?.order_id || primaryOrder?.id || `TACA-${Date.now().toString().slice(-6)}`;
      const nextAction = responseData?.payment_next_action;

      if (paymentMethod === 'VNPAY QR' || nextAction?.type === 'VNPAY_QR') {
        const paymentId = nextAction?.payment_id || primaryOrder?.payment_id || `pay-${Date.now()}`;
        const expiresAt = responseData?.reservation_expires_at || new Date(Date.now() + 15 * 60 * 1000).toISOString();

        setPendingPayment({
          paymentId,
          orderId,
          amount: total,
          expiresAt
        });
        setIsVnpayModalOpen(true);
      } else {
        // COD - Thanh toán khi nhận hàng: đồng bộ lại giỏ hàng từ BE
        if (typeof refreshCart === 'function') {
          refreshCart();
        }
        navigate('/account/orders');
      }
    } catch (e) {
      console.error('Failed to create order', e);
      const normalized = e?.normalizedError || normalizeError(e);
      if (normalized.category === 'cancellation') return;

      const errCode = normalized.code || e?.response?.data?.error?.code || e?.response?.data?.code;

      if (errCode === 'CHECKOUT_VOUCHER_SLOT_CONFLICT' || errCode === 'ORDER_VOUCHER_SLOT_CONFLICT') {
        setCheckoutError('Xung đột loại voucher: Mỗi đơn hàng chỉ được dùng tối đa 1 voucher sàn, 1 voucher shop và 1 mã freeship.');
      } else if (errCode === 'CHECKOUT_VOUCHER_INVALID' || errCode === 'ORDER_VOUCHER_INVALID') {
        setCheckoutError('Mã voucher áp dụng không hợp lệ hoặc đã hết hạn sử dụng.');
      } else if (
        errCode === 'CHECKOUT_STOCK_UNAVAILABLE' ||
        errCode === 'INVENTORY_STOCK_INSUFFICIENT'
      ) {
        setCheckoutError(
          'Một hoặc nhiều sản phẩm trong đơn không còn đủ tồn kho khả dụng. Vui lòng quay lại giỏ hàng để kiểm tra và cập nhật số lượng.'
        );
      } else if (errCode === 'INVENTORY_SKU_DISABLED' || errCode === 'INVENTORY_SKU_NOT_FOUND') {
        setCheckoutError(
          'Phân loại sản phẩm (SKU) hiện đã ngừng kinh doanh hoặc chưa sẵn sàng bán. Vui lòng bỏ chọn sản phẩm này trong giỏ hàng.'
        );
      } else if (e?.response?.status === 409) {
        setCheckoutError('Giá sản phẩm hoặc tồn kho đã thay đổi trong giỏ hàng. Vui lòng kiểm tra lại đơn hàng.');
      } else {
        setCheckoutError(normalized.userMessage || 'Không thể tạo đơn hàng, vui lòng thử lại sau giây lát.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePaymentSuccess = async ({ paymentId, orderId }) => {
    try {
      if (orderId && paymentId) {
        await orderApi.markOrderPaid(orderId, paymentId);
      }
      setIsVnpayModalOpen(false);
      navigate('/account/orders');
    } catch (err) {
      if (!isCancellation(err)) {
        toast.warning(getSafeErrorMessage(err, 'Không thể đồng bộ trạng thái thanh toán lúc này. Vui lòng kiểm tra trong Đơn mua.'));
      }
      setIsVnpayModalOpen(false);
      navigate('/account/orders');
    }
  };

  // Thông tin địa chỉ hiển thị
  const recipientName = selectedAddress?.recipient || selectedAddress?.recipient_name || selectedAddress?.name || user?.full_name || 'Khách hàng';
  const recipientPhone = formatPhoneDisplay(selectedAddress?.phone || user?.phone || '0909123456');
  const recipientFullAddress = selectedAddress
    ? [
        selectedAddress.line1 || selectedAddress.detail_address || selectedAddress.address,
        selectedAddress.line2,
        selectedAddress.ward || selectedAddress.ward_name,
        selectedAddress.province || selectedAddress.province_name
      ].filter(Boolean).join(', ')
    : '28 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh';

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
                <button 
                  type="button"
                  onClick={() => setIsAddressModalOpen(true)}
                  className="bg-white border border-taca-border rounded-lg px-4 py-1.5 text-[12px] font-bold text-taca-primary hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Thay đổi
                </button>
              </div>

              <div className="mt-2 text-[13px]">
                <p className="font-bold text-taca-text-main">
                  {recipientName} • <span className="font-bold text-taca-text-main">{recipientPhone}</span>
                </p>
                <p className="font-medium text-taca-text-muted mt-1 leading-relaxed">
                  {recipientFullAddress}
                </p>
              </div>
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
              disabled={items.length === 0 || isSubmitting}
              className="w-full h-12 text-[14px] font-bold rounded-[8px] uppercase tracking-wider"
            >
              {isSubmitting ? 'Đang xử lý...' : 'Đặt hàng ngay'}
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

      {/* Modal mã QR VNPAY */}
      <VnpayQrModal 
        isOpen={isVnpayModalOpen} 
        onClose={() => setIsVnpayModalOpen(false)} 
        paymentId={pendingPayment?.paymentId}
        orderId={pendingPayment?.orderId}
        expiresAt={pendingPayment?.expiresAt}
        amount={pendingPayment?.amount || total}
        onPaymentSuccess={handlePaymentSuccess}
      />
    </div>
  );
}
