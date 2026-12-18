import { useState } from 'react';
import { Check, Package } from 'lucide-react';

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

export default function CheckoutItemsSection({ items, previewLoading, previewError, breakdown, formatCurrency }) {
  return (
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
  );
}
