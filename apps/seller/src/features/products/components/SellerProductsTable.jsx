import { Fragment, useEffect, useRef } from 'react';
import { AlertTriangle, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Lock, Package, Plus, Zap } from 'lucide-react';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { quickDemoLogin } from '../../../services/seller-auth.api';
import StatusBadge from '../../../components/common/StatusBadge';
import {
  formatVndPrice,
  getSellerProductId,
  resolveSellerProductMediaUrl,
  resolveSellerProductPrice,
  resolveSellerProductSoldCount,
  resolveSellerProductStatus,
  resolveSellerProductStock,
} from '../utils/seller-product-mapper';

export default function SellerProductsTable({
  loading,
  error,
  isAuthError,
  displayedItems,
  inventoryByProduct,
  brokenImageIds,
  setBrokenImageIds,
  expandedSpuId,
  setExpandedSpuId,
  meta,
  page,
  setPage,
  size,
  setSize,
  selectedIds = [],
  onToggleSelect,
  onToggleSelectAll,
  selectionDisabled = false,
  onOpenLogin,
  onRetry,
  onOpenEdit,
  onTogglePublish,
  onRequestArchive,
  onOpenCreate,
}) {
  const selectAllRef = useRef(null);
  const visibleIds = displayedItems.map((spu) => getSellerProductId(spu)).filter(Boolean);
  const selectedIdSet = new Set(selectedIds);
  const selectedVisibleCount = visibleIds.filter((id) => selectedIdSet.has(id)).length;
  const allSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
  const someSelected = selectedVisibleCount > 0 && !allSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  return (
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3 animate-pulse">
            {[1, 2, 3, 4].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-xl" />
            ))}
          </div>
        ) : error ? (
          <div className="py-12 px-6 text-center space-y-3">
            <div className="flex justify-center">
              {isAuthError ? (
                <Lock className="w-8 h-8 text-slate-400" aria-hidden="true" />
              ) : (
                <AlertTriangle className="w-8 h-8 text-rose-500" aria-hidden="true" />
              )}
            </div>
            <p className="text-rose-600 font-semibold text-[14px] max-w-lg mx-auto">
              {error}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              {isAuthError ? (
                <>
                  <button
                    type="button"
                    onClick={() => onOpenLogin()}
                    className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-xs shadow-sm transition-colors cursor-pointer"
                  >
                    Đăng nhập Người bán
                  </button>
                  {isMockMode() && (
                    <button
                      type="button"
                      onClick={() => {
                        quickDemoLogin();
                        onRetry();
                      }}
                      className="px-4 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-lg font-bold text-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Zap className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                      <span>Đăng nhập nhanh Demo</span>
                    </button>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => onRetry()}
                  className="px-5 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-xs shadow-sm transition-colors cursor-pointer"
                >
                  Thử lại
                </button>
              )}
            </div>
          </div>
        ) : displayedItems.length === 0 ? (
          <div className="py-16 text-center flex flex-col items-center justify-center gap-3">
            <div className="w-14 h-14 rounded-full bg-slate-100 flex items-center justify-center text-slate-400">
              <Package className="w-7 h-7" aria-hidden="true" />
            </div>
            <div className="text-slate-800 font-bold text-[15px]">
              Không tìm thấy sản phẩm nào phù hợp
            </div>
            <div className="text-slate-400 text-[13px] max-w-sm">
              Thử thay đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm để xem kết quả.
            </div>
            <button
              type="button"
              onClick={onOpenCreate}
              className="mt-1 px-4 py-2 bg-[#4F46E5] hover:bg-[#4338CA] text-white rounded-lg font-bold text-xs transition-colors cursor-pointer inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Thêm sản phẩm mới</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[13px]">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px] tracking-wider">
                  <th className="py-3.5 pl-5 pr-2 w-11">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      aria-label="Chọn tất cả sản phẩm trên trang này"
                      checked={allSelected}
                      disabled={selectionDisabled || visibleIds.length === 0}
                      onChange={(e) => onToggleSelectAll?.(e.target.checked, visibleIds)}
                      className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                    />
                  </th>
                  <th className="py-3.5 px-6">SẢN PHẨM / SPU</th>
                  <th className="py-3.5 px-6">BIẾN THỂ SKU</th>
                  <th className="py-3.5 px-6">GIÁ BÁN</th>
                  <th className="py-3.5 px-6">TỒN KHO</th>
                  <th className="py-3.5 px-6">ĐÃ BÁN</th>
                  <th className="py-3.5 px-6">TRẠNG THÁI</th>
                  <th className="py-3.5 px-6 text-right w-[300px] min-w-[300px]">THAO TÁC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayedItems.map((spu) => {
                  const spuId = getSellerProductId(spu);
                  const isSelected = Boolean(spuId && selectedIdSet.has(spuId));
                  const isExpanded = expandedSpuId === spuId;
                  const stockValue = resolveSellerProductStock(spu, inventoryByProduct);
                  const soldValue = resolveSellerProductSoldCount(spu);
                  const isOutOfStock = stockValue !== null && stockValue === 0;
                  const priceInfo = resolveSellerProductPrice(spu);
                  const statusInfo = resolveSellerProductStatus(spu.status, isOutOfStock);
                  const mediaUrl = resolveSellerProductMediaUrl(spu);
                  const showImage = Boolean(mediaUrl) && !brokenImageIds.has(spuId);

                  return (
                    <Fragment key={spuId}>
                      <tr
                        className={`group transition-colors ${
                          isSelected ? 'bg-indigo-50/40 hover:bg-indigo-50/60' : 'hover:bg-slate-50/40'
                        }`}
                      >
                        <td className="py-4 pl-5 pr-2 w-11">
                          <input
                            type="checkbox"
                            aria-label={`Chọn sản phẩm ${spu.title || spu.name || spuId}`}
                            checked={isSelected}
                            disabled={selectionDisabled || !spuId}
                            onChange={(e) => onToggleSelect?.(spuId, e.target.checked)}
                            className="w-4 h-4 rounded border-slate-300 text-[#4F46E5] focus:ring-[#4F46E5] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                          />
                        </td>
                        {/* SPU column */}
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-3">
                            {showImage ? (
                              <img
                                src={mediaUrl}
                                alt={spu.title || spu.name || 'Ảnh sản phẩm'}
                                width={40}
                                height={40}
                                loading="lazy"
                                decoding="async"
                                onError={() => {
                                  setBrokenImageIds((prev) => {
                                    const next = new Set(prev);
                                    next.add(spuId);
                                    return next;
                                  });
                                }}
                                className="w-10 h-10 object-cover rounded-lg border border-slate-200 shrink-0 bg-slate-50"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                                <Package className="w-4 h-4" aria-hidden="true" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 text-[14px]">
                                {spu.title || spu.name}
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                {spu.spu_code || spu.code || spu.slug || '—'}
                              </div>
                              {spu.status === 'BLOCKED' && spu.block_reason && (
                                <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded mt-1 font-medium inline-flex items-center gap-1">
                                  <AlertTriangle className="w-3 h-3 text-rose-600 shrink-0" aria-hidden="true" />
                                  <span>Vi phạm: {spu.block_reason}</span>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Variant summary */}
                        <td className="py-4 px-6 text-[#4F46E5] font-medium text-[12px] whitespace-nowrap">
                          {spu.sku_summary || `${spu.sku_count ?? (spu.skus ? spu.skus.length : 0)} SKU`}
                        </td>

                        {/* Price Range */}
                        <td className="py-4 px-6 font-extrabold text-slate-900 whitespace-nowrap">
                          <div>{priceInfo.display}</div>
                          {priceInfo.hasDiscount && (
                            <div className="text-[11px] font-medium text-slate-400 line-through">
                              {formatVndPrice(priceInfo.basePrice)}
                            </div>
                          )}
                        </td>

                        {/* Stock */}
                        <td className="py-4 px-6 whitespace-nowrap">
                          {stockValue !== null ? (
                            <span className={`font-bold ${isOutOfStock ? 'text-rose-600' : 'text-slate-800'}`}>
                              {stockValue.toLocaleString('vi-VN')}
                            </span>
                          ) : (
                            <span
                              title="Chưa có dữ liệu tồn kho cho sản phẩm này"
                              className="font-medium text-slate-400"
                            >
                              —
                            </span>
                          )}
                        </td>

                        {/* Sold */}
                        <td className="py-4 px-6 text-slate-600 font-medium whitespace-nowrap">
                          {soldValue !== null ? (
                            soldValue.toLocaleString('vi-VN')
                          ) : (
                            <span
                              title="Backend chưa cung cấp thống kê số lượng đã bán theo sản phẩm"
                              className="text-slate-400"
                            >
                              —
                            </span>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-4 px-6 whitespace-nowrap">
                          <StatusBadge
                            status={statusInfo.label}
                            type={statusInfo.type}
                          />
                        </td>

                        {/* Actions */}
                        <td className="py-4 px-6 text-right w-[300px] min-w-[300px]">
                          <div className="flex items-center justify-end gap-1.5 flex-nowrap">
                            {spu.skus && spu.skus.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedSpuId(isExpanded ? null : spuId)}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center gap-1"
                              >
                                <span>{isExpanded ? 'Thu gọn' : 'Xem SKU'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                                )}
                              </button>
                            )}
                            {spu.status !== 'BLOCKED' && spu.status !== 'ARCHIVED' && (
                              <button
                                type="button"
                                onClick={() => onOpenEdit(spu)}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-bold text-[#4F46E5] bg-indigo-50/70 hover:bg-indigo-100/80 border border-indigo-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                              >
                                Chỉnh sửa
                              </button>
                            )}
                            {spu.status === 'BLOCKED' ? (
                              <span
                                title={spu.block_reason || 'Bị khóa bởi quản trị viên'}
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-400 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed inline-flex items-center justify-center"
                              >
                                Bị khóa
                              </span>
                            ) : spu.status === 'DRAFT' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onTogglePublish(spu)}
                                  className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  Đăng bán
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRequestArchive(spu)}
                                  className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-rose-600 bg-rose-50/70 hover:bg-rose-100/80 border border-rose-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  Lưu trữ
                                </button>
                              </>
                            ) : spu.status !== 'ARCHIVED' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onTogglePublish(spu)}
                                  className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  {spu.status === 'ACTIVE' ? 'Tạm ẩn' : 'Mở bán'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onRequestArchive(spu)}
                                  className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-rose-600 bg-rose-50/70 hover:bg-rose-100/80 border border-rose-200 rounded-lg transition-all cursor-pointer inline-flex items-center justify-center"
                                >
                                  Lưu trữ
                                </button>
                              </>
                            ) : (
                              <span
                                title="Sản phẩm đã lưu trữ vĩnh viễn và không thể khôi phục"
                                className="shrink-0 whitespace-nowrap h-7 px-2.5 text-[11px] font-semibold text-slate-400 bg-slate-100 border border-slate-200 rounded-lg cursor-not-allowed inline-flex items-center justify-center"
                              >
                                Đã lưu trữ
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isExpanded && spu.skus && spu.skus.length > 0 && (
                        <tr className="bg-slate-50/60">
                          <td colSpan={8} className="py-3 px-8">
                            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-sm space-y-3">
                              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                                Danh sách biến thể SKU ({spu.skus.length})
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                                {spu.skus.map((sku) => (
                                  <div key={sku.id || sku.sku_code} className="p-3 border border-slate-200 rounded-xl bg-slate-50/70 flex justify-between items-center text-[12px]">
                                    <div>
                                      <div className="font-semibold text-slate-800">{sku.name || sku.sku_code}</div>
                                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">{sku.sku_code}</div>
                                    </div>
                                    <div className="text-right">
                                      <div className="font-bold text-[#4F46E5]">
                                        {Number(
                                          sku.price?.sale_price ?? sku.price?.base_price ?? (typeof sku.price === 'number' ? sku.price : 0)
                                        ).toLocaleString('vi-VN')}{' '}
                                        ₫
                                      </div>
                                      <div className="text-[11px] text-slate-500 mt-0.5">
                                        Kho:{' '}
                                        {typeof sku.stock_display === 'object' && sku.stock_display !== null
                                          ? (sku.stock_display.available_qty_snapshot ?? sku.stock_display.status ?? 0)
                                          : (sku.stock_display ?? 0)}
                                      </div>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>

            {meta.total > 0 && (
              <div className="px-6 py-3.5 border-t border-slate-100 bg-slate-50/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[12px] text-slate-600">
                <div>
                  Hiển thị <strong>{displayedItems.length}</strong> / tổng{' '}
                  <strong>{Number(meta.total).toLocaleString('vi-VN')}</strong> sản phẩm
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={size}
                    aria-label="Số sản phẩm mỗi trang"
                    onChange={(e) => {
                      setSize(Number(e.target.value));
                      setPage(1);
                    }}
                    className="px-2 py-1 border border-slate-200 rounded-lg bg-white text-[12px] font-semibold text-slate-700"
                  >
                    <option value={20}>20 / trang</option>
                    <option value={50}>50 / trang</option>
                    <option value={100}>100 / trang</option>
                  </select>

                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Trang trước"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>

                  <span className="font-semibold px-2">
                    Trang {meta.page || page} / {Math.max(1, meta.total_pages || 1)}
                  </span>

                  <button
                    type="button"
                    disabled={page >= (meta.total_pages || 1)}
                    onClick={() => setPage((p) => p + 1)}
                    aria-label="Trang sau"
                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
  );
}
