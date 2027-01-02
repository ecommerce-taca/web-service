import PropTypes from 'prop-types';
import { RefreshCw, AlertTriangle, Sparkles, Barcode } from 'lucide-react';
import SkuMatrixRow from '../components/SkuMatrixRow';

const BULK_PRICE_PRESETS = ['199.000 ₫', '499.000 ₫', '990.000 ₫', '2.490.000 ₫', '15.990.000 ₫', '29.490.000 ₫'];

/**
 * Step 3: Phân loại hàng & Công cụ cập nhật giá hàng loạt
 */
export default function SkuMatrixStep({
  skus,
  attrLabelMap = {},
  skuPrefix,
  bulkPriceInput,
  setBulkPriceInput,
  onApplyBulkPrice,
  onToggleAllSkus,
  onRegenerateSkus,
  onFormatAllSkuCodes,
  combosCount,
  onUpdateSkuCode,
  onUpdateSkuPrice,
  onUpdateSkuShipping,
  onToggleSku
}) {
  const activeCount = skus.filter(s => s.enabled).length;
  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <span className="text-[12px] font-bold uppercase tracking-wider text-slate-500 block mb-0.5">
            BẢNG GIÁ THEO PHÂN LOẠI HÀNG
          </span>
          <p className="text-[12px] text-slate-500">
            Thiết lập mã SKU, giá bán và khối lượng/kích thước đóng gói ước tính cho từng biến thể. Số liệu bao gồm bao bì dự kiến, dùng để ước tính phí vận chuyển; để trống nghĩa là chưa khai báo (khác với 0g). Tiền tố: <span className="font-mono font-bold text-[#4F46E5]">{skuPrefix || 'SKU'}</span>
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          {onFormatAllSkuCodes && (
            <button
              type="button"
              onClick={onFormatAllSkuCodes}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5 shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />
              <span>Chuẩn hóa mã SKU</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRegenerateSkus}
            className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] border border-indigo-200 rounded-lg font-bold text-xs transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sinh lại bảng ({combosCount} tổ hợp)</span>
          </button>
        </div>
      </div>

      {/* Bulk update toolbar */}
      <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 space-y-2.5 text-[12px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-bold text-slate-800">Áp dụng hàng loạt:</span>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                placeholder="Giá bán chung (₫)"
                value={bulkPriceInput}
                onChange={(e) => {
                  const clean = e.target.value.replace(/\D/g, '');
                  setBulkPriceInput(clean ? Number(clean).toLocaleString('vi-VN') : '');
                }}
                className="w-36 px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white text-xs text-slate-900 focus:outline-none focus:border-[#4F46E5] font-semibold"
              />
              <button
                type="button"
                onClick={onApplyBulkPrice}
                className="px-3 py-1.5 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg font-semibold text-xs transition-colors cursor-pointer shrink-0 shadow-sm"
              >
                Gán giá
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onToggleAllSkus(true)}
              className="px-2.5 py-1 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 rounded-lg font-bold text-[11px] transition-colors cursor-pointer"
            >
              Bật tất cả ({skus.length})
            </button>
            <button
              type="button"
              onClick={() => onToggleAllSkus(false)}
              className="px-2.5 py-1 bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200 rounded-lg font-bold text-[11px] transition-colors cursor-pointer"
            >
              Tắt tất cả
            </button>
          </div>
        </div>

        {/* 1-Click quick presets for bulk price & stock */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-400 font-medium">Giá nhanh:</span>
            {BULK_PRICE_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  const clean = p.replace(/\D/g, '');
                  setBulkPriceInput(Number(clean).toLocaleString('vi-VN'));
                }}
                className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-indigo-50 hover:text-[#4F46E5] text-slate-600 transition-colors cursor-pointer"
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 font-medium">
          <span>Tổng số: <strong className="text-slate-900">{skus.length} phân loại</strong> ({activeCount} đang bán, {skus.length - activeCount} tắt)</span>
          <span>Tồn kho từng phân loại điều chỉnh tại mục Kho hàng</span>
        </div>
      </div>

      {/* Cảnh báo khi tắt toàn bộ SKU */}
      {skus.every(s => !s.enabled) && (
        <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-[12px] text-amber-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>Tất cả biến thể SKU đang bị <strong>TẮT (OFF)</strong> nên giá ngoài danh mục hiển thị 0 ₫. Bấm <strong>Bật tất cả</strong> để kích hoạt!</span>
          </div>
          <button
            type="button"
            onClick={() => onToggleAllSkus(true)}
            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs shadow-xs transition-colors cursor-pointer shrink-0"
          >
            Bật tất cả ngay
          </button>
        </div>
      )}

      <div className="border border-slate-200 rounded-xl overflow-hidden shadow-sm">
        <div className="max-h-[45vh] overflow-y-auto overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] tracking-wider sticky top-0 z-10">
                <th className="py-2.5 px-4 bg-slate-50">PHÂN LOẠI</th>
                    <th className="py-2.5 px-4 bg-slate-50">
                      <span className="inline-flex items-center gap-1 text-slate-700">
                        <Barcode className="w-3.5 h-3.5 text-[#4F46E5]" aria-hidden="true" />
                        <span>MÃ SKU *</span>
                      </span>
                    </th>
                <th className="py-2.5 px-4 bg-slate-50">GIÁ BÁN (₫)</th>
                <th className="py-2.5 px-3 bg-slate-50">
                  <span className="block">Khối lượng &amp; kích thước đóng gói ước tính / 1 đơn vị</span>
                  <span className="block text-[9px] font-normal normal-case tracking-normal text-slate-400">
                    g / D×R×C (mm) · Để trống ≠ 0g
                  </span>
                </th>
                <th className="py-2.5 px-4 bg-slate-50">TỒN KHO</th>
                <th className="py-2.5 px-4 text-center bg-slate-50">HIỂN THỊ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {skus.map((sku) => (
                <SkuMatrixRow
                  key={sku.id}
                  sku={sku}
                  attrLabelMap={attrLabelMap}
                  onUpdateCode={onUpdateSkuCode}
                  onUpdatePrice={onUpdateSkuPrice}
                  onUpdateShipping={onUpdateSkuShipping}
                  onToggle={onToggleSku}
                />
              ))}
            </tbody>
          </table>
        </div>
        <div className="p-3 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500 text-center font-medium">
          Tổng cộng: <strong className="text-slate-900">{skus.length}</strong> biến thể SKU
        </div>
      </div>
    </div>
  );
}

SkuMatrixStep.propTypes = {
  skus: PropTypes.arrayOf(PropTypes.object).isRequired,
  attrLabelMap: PropTypes.objectOf(PropTypes.string),
  skuPrefix: PropTypes.string,
  bulkPriceInput: PropTypes.string.isRequired,
  setBulkPriceInput: PropTypes.func.isRequired,
  onApplyBulkPrice: PropTypes.func.isRequired,
  onToggleAllSkus: PropTypes.func.isRequired,
  onRegenerateSkus: PropTypes.func.isRequired,
  onFormatAllSkuCodes: PropTypes.func,
  combosCount: PropTypes.number.isRequired,
  onUpdateSkuCode: PropTypes.func.isRequired,
  onUpdateSkuPrice: PropTypes.func.isRequired,
  onUpdateSkuShipping: PropTypes.func,
  onToggleSku: PropTypes.func.isRequired,
};

