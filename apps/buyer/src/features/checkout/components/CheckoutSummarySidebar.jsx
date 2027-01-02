import { Button } from '@taca/ui-components';
import { isMockMode } from '../../../../../../shared/utils/api-client';

export default function CheckoutSummarySidebar({
  items,
  breakdown,
  previewLoading,
  previewError,
  canFetchAccountData,
  selectedAddressId,
  selectedShopVouchers,
  selectedTacaVoucher,
  selectedFreeshipVoucher,
  isSubmitting,
  pendingPaymentNotice,
  pendingPayment,
  quoteExpired = false,
  missingQuoteToken = false,
  onOpenVoucherModal,
  onPlaceOrder,
  formatCurrency,
}) {
  const liveMode = !isMockMode();
  const isPreviewBlocked = liveMode && (previewLoading || Boolean(previewError));

  return (
          <div className="w-full lg:w-[380px] bg-white rounded-lg p-6 shadow-sm border border-taca-border flex flex-col flex-shrink-0">
            <div className="flex justify-between items-center mb-6">
              <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase">ĐƠN HÀNG CỦA BẠN</h2>
              <button 
                type="button"
                onClick={onOpenVoucherModal}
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
                <span className="text-taca-text-muted">
                  {breakdown.hasValidPreview && breakdown.freeshipDiscount > 0 ? 'Phí vận chuyển (gốc)' : 'Phí vận chuyển'}
                </span>
                <span className="font-bold text-taca-text-main">
                  {previewLoading ? (
                    <span className="text-slate-500 font-medium">Đang tính...</span>
                  ) : !breakdown.hasValidPreview || !breakdown.hasValidShippingQuote || (breakdown.netShippingFee ?? breakdown.shippingFee) === null ? (
                    <span className="text-slate-500 font-medium">Chưa xác định</span>
                  ) : breakdown.freeshipDiscount > 0 ? (
                    formatCurrency(breakdown.shippingFee)
                  ) : (breakdown.netShippingFee ?? breakdown.shippingFee) === 0 ? (
                    <span className="text-emerald-600">Miễn phí</span>
                  ) : (
                    formatCurrency(breakdown.netShippingFee ?? breakdown.shippingFee)
                  )}
                </span>
              </div>
              {breakdown.hasValidPreview && (breakdown.shopDiscount > 0 || breakdown.platformDiscount > 0 || breakdown.freeshipDiscount > 0) ? (
                <>
                  {breakdown.shopDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Giảm giá cửa hàng</span>
                      <span className="font-bold">- {formatCurrency(breakdown.shopDiscount)}</span>
                    </div>
                  )}
                  {breakdown.platformDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Voucher Taca toàn sàn</span>
                      <span className="font-bold">- {formatCurrency(breakdown.platformDiscount)}</span>
                    </div>
                  )}
                  {breakdown.freeshipDiscount > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Hỗ trợ phí vận chuyển</span>
                      <span className="font-bold">- {formatCurrency(breakdown.freeshipDiscount)}</span>
                    </div>
                  )}
                </>
              ) : breakdown.hasValidPreview && breakdown.discount !== null && (
                <div className={`flex justify-between ${breakdown.discount > 0 ? 'text-emerald-600' : 'text-taca-text-muted'}`}>
                  <span>Giảm giá voucher</span>
                  <span className="font-bold">
                    {breakdown.discount > 0
                      ? `- ${formatCurrency(breakdown.discount)}`
                      : formatCurrency(0)}
                  </span>
                </div>
              )}
              {(selectedShopVouchers.length > 0 || selectedTacaVoucher || selectedFreeshipVoucher) && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {[
                    ...selectedShopVouchers.map((v) => ({ key: `shop-${v?.voucher_id || v?.code}`, label: v?.code, cls: 'bg-rose-50 text-rose-700 border-rose-200' })),
                    ...(selectedTacaVoucher ? [{ key: `plat-${selectedTacaVoucher.voucher_id || selectedTacaVoucher.code}`, label: selectedTacaVoucher.code, cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' }] : []),
                    ...(selectedFreeshipVoucher ? [{ key: `ship-${selectedFreeshipVoucher.voucher_id || selectedFreeshipVoucher.code}`, label: selectedFreeshipVoucher.code, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }] : []),
                  ].filter((chip) => chip.label).map((chip) => (
                    <span
                      key={chip.key}
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono font-bold ${chip.cls}`}
                    >
                      {chip.label}
                    </span>
                  ))}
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
                  ) : breakdown.hasValidPreview && breakdown.grandTotal !== null ? (
                    formatCurrency(breakdown.grandTotal)
                  ) : (
                    <span className="text-[15px] font-bold text-slate-600">Chưa xác định</span>
                  )}
                </span>
              </div>
              {!previewLoading && !breakdown.hasValidPreview && (
                <p className="text-[11px] text-slate-500 mt-1.5 mb-0">
                  {previewError
                    ? 'Không thể tải tạm tính từ máy chủ. Nhấn "Thử lại" hoặc kiểm tra lại trước khi đặt hàng.'
                    : breakdown.isBlocked || missingQuoteToken
                      ? 'Đơn hàng chưa thể xác nhận tổng thanh toán do có cảnh báo sản phẩm hoặc vận chuyển. Vui lòng kiểm tra thông báo phía trên.'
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
              onClick={onPlaceOrder}
              disabled={
                items.length === 0 ||
                isSubmitting ||
                Boolean(pendingPaymentNotice) ||
                Boolean(pendingPayment?.paymentId) ||
                isPreviewBlocked ||
                quoteExpired ||
                missingQuoteToken
              }
              className="w-full h-12 text-[14px] font-bold rounded-[8px] uppercase tracking-wider"
            >
              {isSubmitting
                ? 'Đang xử lý...'
                : !canFetchAccountData
                  ? 'Đăng nhập để đặt hàng'
                  : liveMode && previewLoading
                    ? 'Đang tạm tính...'
                    : quoteExpired
                      ? 'Báo giá đã hết hạn'
                      : 'Đặt hàng ngay'}
            </Button>
            
            <p className="text-[11px] font-medium text-taca-text-muted text-center mt-4">
              Bằng việc đặt hàng, bạn đồng ý với Điều khoản Taca và Chính sách bảo vệ người mua.
            </p>
          </div>
  );
}
