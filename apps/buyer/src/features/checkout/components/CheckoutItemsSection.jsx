import { useState } from 'react';
import { Check, Package, Store, Truck } from 'lucide-react';
import { resolveCartLineItemId } from '../utils/checkoutSubmission';
import {
  getCarrierDisplayName,
  groupCheckoutItemsBySubOrder,
} from '../../../../../../shared/utils/shipment';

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

export default function CheckoutItemsSection({
  items,
  previewLoading,
  previewError,
  breakdown,
  itemWarningsById,
  formatCurrency,
}) {
  const subOrders = groupCheckoutItemsBySubOrder(items, breakdown?.shops);
  const hasMultipleSubOrders = subOrders.length > 1;
  const anySubOrderHasServerShipping =
    breakdown?.hasValidPreview && subOrders.some((group) => group.hasServerShippingFee);

  return (
    <div className="bg-white rounded-lg p-4 sm:p-6 shadow-sm border border-taca-border">
      <div className="flex items-center justify-between gap-2 mb-6 flex-wrap">
        <h2 className="text-[14px] font-extrabold text-taca-text-main uppercase m-0">
          2. SẢN PHẨM & VẬN CHUYỂN
        </h2>
        {hasMultipleSubOrders && (
          <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
            {subOrders.length} đơn hàng con
          </span>
        )}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-taca-text-muted">Chưa có sản phẩm nào được chọn.</p>
      ) : (
        <div className="space-y-4">
          {subOrders.map((group, idx) => (
            <div
              key={group.key}
              className="rounded-xl border border-slate-200 overflow-hidden bg-white"
            >
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 text-[12px] font-bold text-slate-800 min-w-0">
                  <Store className="w-3.5 h-3.5 text-taca-primary shrink-0" aria-hidden="true" />
                  <span className="truncate">{group.shopName}</span>
                </div>
                {hasMultipleSubOrders && (
                  <span className="text-[11px] font-semibold text-slate-500 shrink-0">
                    Đơn {idx + 1}/{subOrders.length}
                  </span>
                )}
              </div>

              <div className="p-4 space-y-4">
                {group.items.map((item) => {
                  const lineItemId = resolveCartLineItemId(item);
                  const lineWarnings =
                    lineItemId && itemWarningsById instanceof Map
                      ? itemWarningsById.get(lineItemId) || []
                      : [];
                  const hasLineError = lineWarnings.some((w) => w.severity === 'error');
                  return (
                  <div
                    key={item.id}
                    className={`flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 pb-4 border-b border-slate-100 last:border-0 last:pb-0 ${
                      hasLineError ? 'opacity-80' : ''
                    }`}
                  >
                    <div className="flex items-start min-w-0">
                      <CheckoutItemThumb src={item.image} alt={item.name} />
                      <div className="ml-3 sm:ml-4 flex flex-col pt-1 min-w-0">
                        <h3 className="text-[13px] font-bold text-taca-text-main line-clamp-2 leading-snug break-words">
                          {item.name}
                        </h3>
                        <p className="text-[11px] font-medium text-taca-text-muted mt-1 break-words">
                          {item.variant} - SL: {item.quantity}
                        </p>
                        {lineWarnings.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {lineWarnings.map((warning) => (
                              <span
                                key={`${lineItemId}-${warning.code}`}
                                className={`inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold ${
                                  warning.severity === 'error'
                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border-amber-200'
                                }`}
                              >
                                {warning.label}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-[13px] font-extrabold text-taca-sale sm:pt-1 flex-shrink-0 sm:ml-4 text-right tabular-nums whitespace-nowrap">
                      {formatCurrency(item.price * item.quantity)}
                    </div>
                  </div>
                  );
                })}
              </div>

              <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-100 space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between gap-2 text-slate-600">
                  <span>Tiền hàng ({group.items.length} món)</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatCurrency(group.subtotal)}
                  </span>
                </div>

                {group.hasServerShippingFee && breakdown?.hasValidPreview ? (
                  <div className="flex items-center justify-between gap-2 text-slate-600">
                    <span className="flex items-center gap-1.5 flex-wrap">
                      <Truck className="w-3.5 h-3.5 text-emerald-600 shrink-0" aria-hidden="true" />
                      <span>
                        Phí vận chuyển
                        {group.carrier ? ` (${getCarrierDisplayName(group.carrier)})` : ''}
                        {group.estimate?.min_days != null && group.estimate?.max_days != null
                          ? ` · Dự kiến ${group.estimate.min_days}–${group.estimate.max_days} ngày`
                          : ''}
                      </span>
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${
                        (group.netShippingFee ?? group.shippingFee) === 0 ? 'text-emerald-600' : 'text-slate-900'
                      }`}
                    >
                      {(group.netShippingFee ?? group.shippingFee) === 0
                        ? 'Miễn phí'
                        : formatCurrency(group.netShippingFee ?? group.shippingFee)}
                      {group.freeshipDiscount > 0 && group.shippingFee > 0 && (
                        <span className="text-slate-400 font-normal line-through ml-1.5">
                          {formatCurrency(group.shippingFee)}
                        </span>
                      )}
                    </span>
                  </div>
                ) : hasMultipleSubOrders && breakdown?.hasValidPreview ? (
                  <div className="flex items-center justify-between gap-2 text-slate-500">
                    <span className="flex items-center gap-1.5">
                      <Truck className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                      <span>Phí vận chuyển</span>
                    </span>
                    <span className="italic">Chưa tách riêng từ máy chủ</span>
                  </div>
                ) : null}

                {breakdown?.hasValidPreview && group.freeshipDiscount !== null && group.freeshipDiscount > 0 && (
                  <div className="flex items-center justify-between gap-2 text-emerald-600">
                    <span>Hỗ trợ phí vận chuyển (gốc {formatCurrency(group.shippingFee ?? 0)})</span>
                    <span className="font-semibold tabular-nums">
                      - {formatCurrency(group.freeshipDiscount)}
                    </span>
                  </div>
                )}

                {breakdown?.hasValidPreview && group.shopDiscount !== null && group.shopDiscount > 0 && (
                  <div className="flex items-center justify-between gap-2 text-emerald-600">
                    <span>Giảm giá cửa hàng</span>
                    <span className="font-semibold tabular-nums">
                      - {formatCurrency(group.shopDiscount)}
                    </span>
                  </div>
                )}

                {breakdown?.hasValidPreview && group.platformDiscount !== null && group.platformDiscount > 0 && (
                  <div className="flex items-center justify-between gap-2 text-emerald-600">
                    <span>Voucher toàn sàn phân bổ</span>
                    <span className="font-semibold tabular-nums">
                      - {formatCurrency(group.platformDiscount)}
                    </span>
                  </div>
                )}

                {breakdown?.hasValidPreview && group.grandTotal !== null && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/80 text-[13px]">
                    <span className="font-bold text-slate-800">Tổng đơn con</span>
                    <span className="font-extrabold text-taca-sale tabular-nums">
                      {formatCurrency(group.grandTotal)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-5 pt-4 border-t border-taca-border">
        <p className="text-[12px] font-bold text-slate-600 flex items-center gap-1.5 m-0">
          {previewLoading ? (
            <span>Đang tính phí vận chuyển từ hệ thống...</span>
          ) : previewError ? (
            <span className="text-amber-700">Chưa thể xác định phí vận chuyển. Vui lòng thử tạm tính lại.</span>
          ) : !breakdown.hasValidPreview || !breakdown.hasValidShippingQuote ? (
            <span className="text-slate-500">
              {breakdown.isBlocked
                ? 'Chưa thể xác định phí vận chuyển do đơn hàng có sản phẩm hoặc thông tin chưa hợp lệ.'
                : 'Phí vận chuyển tiêu chuẩn sẽ được tính sau khi chọn địa chỉ nhận hàng.'}
            </span>
          ) : (breakdown.netShippingFee ?? breakdown.shippingFee) === 0 ? (
            <span className="text-emerald-600 flex items-center gap-1.5">
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Miễn phí vận chuyển tiêu chuẩn</span>
            </span>
          ) : (breakdown.netShippingFee ?? breakdown.shippingFee) !== null ? (
            <span className="text-emerald-700">
              {anySubOrderHasServerShipping && hasMultipleSubOrders
                ? `Tổng phí vận chuyển dự kiến (${subOrders.length} đơn con): ${formatCurrency(breakdown.netShippingFee ?? breakdown.shippingFee)}`
                : `Phí vận chuyển dự kiến: ${formatCurrency(breakdown.netShippingFee ?? breakdown.shippingFee)}`}
            </span>
          ) : (
            <span>Phí vận chuyển sẽ được xác nhận theo đơn vị vận chuyển.</span>
          )}
        </p>
      </div>
    </div>
  );
}
