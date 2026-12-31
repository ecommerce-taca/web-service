import { useState } from 'react';
import PropTypes from 'prop-types';
import { Modal } from '@taca/ui-components';
import {
  X,
  Store,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Barcode,
  CheckCircle2,
  Clock,
  Layers,
  Unlock,
  Ban,
  Loader2,
  Package,
  RefreshCw,
} from 'lucide-react';
import { sanitizeMediaUrl } from '../../../../../../shared/utils/adapters/product.adapter';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  formatVndPrice,
  getStatusToneBadgeClass,
  getStatusToneTextClass,
  normalizeAdminProductDetail,
  resolveKycStatusMeta,
  resolveShopStatusMeta,
  resolveSkuStatusMeta,
} from '../utils/admin-product-moderation.adapter';

export default function ProductDetailModal({
  isOpen,
  onClose,
  product,
  detailLoading = false,
  detailError = null,
  onRetryDetail,
  onBlock,
  onUnblock,
}) {
  const [unblocking, setUnblocking] = useState(false);
  const [unblockReason, setUnblockReason] = useState('');
  const [unblockError, setUnblockError] = useState('');
  const [showUnblockPrompt, setShowUnblockPrompt] = useState(false);
  const [failedCoverUrl, setFailedCoverUrl] = useState(null);

  if (!isOpen || !product) return null;

  const hasDetailError = Boolean(detailError || product._detail_load_error);
  const normalizedProduct =
    product.price_meta && product.shop_status_meta && product.kyc_status_meta
      ? product
      : normalizeAdminProductDetail(product, null, { loadError: hasDetailError });

  const isBlocked = normalizedProduct.status === 'BLOCKED';
  const safeCoverUrl = sanitizeMediaUrl(
    normalizedProduct.cover_media_url || normalizedProduct.cover_media?.url
  );
  const showCover = Boolean(safeCoverUrl) && failedCoverUrl !== safeCoverUrl;

  const shopStatusMeta =
    normalizedProduct.shop_status_meta ||
    resolveShopStatusMeta(normalizedProduct.shop_projection?.status, { loadError: hasDetailError });
  const kycStatusMeta =
    normalizedProduct.kyc_status_meta ||
    resolveKycStatusMeta(normalizedProduct.shop_projection?.kyc_status, { loadError: hasDetailError });

  const handleSafeClose = () => {
    if (unblocking) return;
    onClose();
  };

  const handleConfirmUnblock = async () => {
    if (unblocking || detailLoading || hasDetailError) return;
    try {
      setUnblocking(true);
      setUnblockError('');
      await onUnblock({
        productId: normalizedProduct.product_id,
        version: normalizedProduct.version,
        reason:
          unblockReason.trim() ||
          'Đã xác minh và gỡ bỏ khóa an toàn, chuyển về trạng thái Tạm ẩn',
      });
      setShowUnblockPrompt(false);
      setUnblockReason('');
      onClose();
    } catch (err) {
      if (isCancellation(err)) return;
      setUnblockError(
        getSafeErrorMessage(err, 'Không thể mở khóa sản phẩm lúc này. Vui lòng thử lại.')
      );
    } finally {
      setUnblocking(false);
    }
  };

  const canModerate = !detailLoading && !hasDetailError && normalizedProduct.version !== null;

  return (
    <Modal
      isOpen={isOpen && Boolean(product)}
      onClose={handleSafeClose}
      title="Chi tiết sản phẩm"
      width="max-w-3xl"
      hideHeader
      hideCloseButton
    >
      <div className="-m-4 flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200">
              {normalizedProduct.spu_code || normalizedProduct.product_id || '—'}
            </span>
            <div className="flex items-center gap-2">
              {normalizedProduct.status === 'ACTIVE' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Đang bán
                </span>
              )}
              {normalizedProduct.status === 'BLOCKED' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                  <ShieldAlert className="w-3.5 h-3.5" /> Đã khóa vi phạm
                </span>
              )}
              {normalizedProduct.status === 'INACTIVE' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  <Clock className="w-3.5 h-3.5" /> Tạm ẩn
                </span>
              )}
              {normalizedProduct.status === 'DRAFT' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                  Bản nháp
                </span>
              )}
              {normalizedProduct.status === 'ARCHIVED' && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                  Đã lưu trữ
                </span>
              )}
              {!['ACTIVE', 'BLOCKED', 'INACTIVE', 'DRAFT', 'ARCHIVED'].includes(
                normalizedProduct.status
              ) && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                  {normalizedProduct.status ? `Không xác định (${normalizedProduct.status})` : 'Chưa có dữ liệu'}
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={handleSafeClose}
            disabled={unblocking}
            aria-label="Đóng chi tiết sản phẩm"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {detailLoading && (
            <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-medium flex items-center gap-2">
              <Loader2 className="w-4 h-4 animate-spin shrink-0 text-blue-600" />
              <span>Đang tải đầy đủ chi tiết sản phẩm từ máy chủ...</span>
            </div>
          )}

          {/* Detail fetch error banner */}
          {hasDetailError && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Không thể tải đầy đủ chi tiết sản phẩm từ máy chủ.</div>
                  <div className="text-amber-800 mt-0.5">
                    {detailError || 'Đang hiển thị thông tin cơ bản từ danh sách. Các thao tác kiểm duyệt tạm khóa để tránh thao tác trên dữ liệu chưa xác nhận.'}
                  </div>
                </div>
              </div>
              {onRetryDetail && (
                <button
                  type="button"
                  onClick={onRetryDetail}
                  disabled={detailLoading}
                  className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${detailLoading ? 'animate-spin' : ''}`} />
                  Thử tải lại
                </button>
              )}
            </div>
          )}

          {/* Block Reason Banner */}
          {isBlocked && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 space-y-1">
              <div className="flex items-center gap-2 font-bold text-xs uppercase tracking-wider text-rose-700">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                Lý do khóa kiểm duyệt (Post-publication block):
              </div>
              {normalizedProduct.block_reason ? (
                <p className="text-sm font-medium">{normalizedProduct.block_reason}</p>
              ) : (
                <p className="text-sm italic text-rose-700/80">
                  Chưa có ghi nhận lý do khóa từ hệ thống.
                </p>
              )}
            </div>
          )}

          {/* Basic Info & Media */}
          <div className="flex flex-col md:flex-row gap-5 items-start">
            {showCover ? (
              <img
                src={safeCoverUrl}
                alt={normalizedProduct.title || 'Ảnh sản phẩm'}
                width={112}
                height={112}
                loading="lazy"
                decoding="async"
                onError={() => setFailedCoverUrl(safeCoverUrl)}
                className="w-28 h-28 object-cover rounded-xl border border-slate-200 shrink-0 shadow-xs bg-slate-50"
              />
            ) : (
              <div className="w-28 h-28 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                <Package className="w-8 h-8" aria-hidden="true" />
              </div>
            )}
            <div className="space-y-2 flex-1">
              <h2 className="text-base font-bold text-slate-900 leading-snug">
                {normalizedProduct.title || 'Chưa có tên sản phẩm'}
              </h2>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600">
                <span className="flex items-center gap-1 text-slate-700 font-medium">
                  <Store className="w-3.5 h-3.5 text-blue-600" />
                  {normalizedProduct.shop_name || 'Chưa có tên gian hàng'}
                </span>
                <span>•</span>
                <span className="flex items-center gap-1">
                  <Layers className="w-3.5 h-3.5 text-slate-400" />
                  {normalizedProduct.category_name || normalizedProduct.category_id || 'Chưa có dữ liệu'}
                </span>
                <span>•</span>
                <span>
                  Version:{' '}
                  <strong className="font-mono">
                    {normalizedProduct.version !== null ? normalizedProduct.version : '—'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-3 pt-1">
                <div className="text-sm font-bold text-[#0A68FF]">
                  {formatVndPrice(normalizedProduct.price_meta?.display_price)}
                </div>
                {normalizedProduct.price_meta?.original_price !== null && (
                  <span className="text-xs text-slate-400 line-through">
                    {formatVndPrice(normalizedProduct.price_meta.original_price)}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Shop Projection & Risk Signals */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-slate-500" />
                Thông tin gian hàng & KYC
              </div>
              <div className="text-xs space-y-1 text-slate-600">
                <div>
                  Mã gian hàng:{' '}
                  <span className="font-mono text-slate-800">
                    {normalizedProduct.shop_id || 'Chưa có dữ liệu'}
                  </span>
                </div>
                <div>
                  Trạng thái gian hàng:{' '}
                  <strong className={getStatusToneTextClass(shopStatusMeta.tone)}>
                    {shopStatusMeta.label}
                  </strong>
                </div>
                <div>
                  Thẩm định KYC:{' '}
                  <strong className={getStatusToneTextClass(kycStatusMeta.tone)}>
                    {kycStatusMeta.label}
                  </strong>
                </div>
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <div className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                Tín hiệu giám sát rủi ro
              </div>
              <div className="flex flex-wrap gap-1.5">
                {normalizedProduct.risk_signals && normalizedProduct.risk_signals.length > 0 ? (
                  normalizedProduct.risk_signals.map((sig, idx) => (
                    <span
                      key={idx}
                      className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-medium bg-amber-100/70 text-amber-900 border border-amber-200"
                    >
                      {sig}
                    </span>
                  ))
                ) : (
                  <span className="text-xs text-slate-500">Không có tín hiệu rủi ro phát hiện.</span>
                )}
              </div>
            </div>
          </div>

          {/* SKU Matrix Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Barcode className="w-4 h-4 text-slate-500" />
                Danh sách biến thể SKU (
                {normalizedProduct.skus !== null ? normalizedProduct.skus.length : '—'})
              </h4>
            </div>

            <div className="border border-slate-200 rounded-xl overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Mã SKU</th>
                    <th className="px-4 py-2.5">Thuộc tính phân loại</th>
                    <th className="px-4 py-2.5 text-right">Giá SKU</th>
                    <th className="px-4 py-2.5 text-right">Tồn kho</th>
                    <th className="px-4 py-2.5 text-center">Trạng thái</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {normalizedProduct.skus === null ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-4 text-center text-slate-400">
                        Chưa có dữ liệu biến thể SKU từ máy chủ.
                      </td>
                    </tr>
                  ) : normalizedProduct.skus.length > 0 ? (
                    normalizedProduct.skus.map((sku, idx) => {
                      const skuStatusMeta = sku.status_meta || resolveSkuStatusMeta(sku.status);
                      return (
                        <tr key={sku.sku_id || sku.seller_sku || idx} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                            {sku.seller_sku || sku.sku_id || '—'}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">
                            {sku.attributes && Object.keys(sku.attributes).length > 0
                              ? Object.entries(sku.attributes)
                                  .map(([k, v]) => `${k}: ${v}`)
                                  .join(' | ')
                              : 'Mặc định'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-medium text-slate-800">
                            {formatVndPrice(sku.price_display)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-medium text-slate-800">
                            {sku.available_qty !== null && sku.available_qty !== undefined
                              ? sku.available_qty
                              : '—'}
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold ${getStatusToneBadgeClass(
                                skuStatusMeta.tone
                              )}`}
                            >
                              {skuStatusMeta.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={5} className="px-4 py-4 text-center text-slate-400">
                        Không có SKU nào.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Audit History Log */}
          {normalizedProduct.audit_summary && normalizedProduct.audit_summary.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-slate-500" />
                Lịch sử kiểm toán
              </h4>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1.5 text-xs text-slate-600">
                {normalizedProduct.audit_summary.map((audit, idx) => {
                  const parsedDate = audit.occurred_at ? new Date(audit.occurred_at) : null;
                  const formattedDate =
                    parsedDate && !Number.isNaN(parsedDate.getTime())
                      ? parsedDate.toLocaleString('vi-VN')
                      : '—';
                  return (
                    <div key={idx} className="flex items-center justify-between py-0.5 gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-800 uppercase px-1.5 py-0.5 rounded bg-slate-200 text-[10px]">
                          {audit.action}
                        </span>
                        <span>
                          bởi <strong className="text-slate-700">{audit.actor || '—'}</strong>
                        </span>
                        {audit.reason && <span className="text-slate-500">({audit.reason})</span>}
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">{formattedDate}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Unblock prompt inside drawer */}
          {showUnblockPrompt && (
            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/80 space-y-3">
              <div className="text-xs font-bold text-blue-900 flex items-center gap-2">
                <Unlock className="w-4 h-4 text-blue-600" />
                Xác nhận mở khóa sản phẩm về trạng thái Tạm ẩn
              </div>
              <p className="text-xs text-blue-800">
                Sau khi mở khóa, sản phẩm sẽ trở về trạng thái <strong>Tạm ẩn</strong> để Người bán tự kiểm tra lại nội dung trước khi mở bán lại.
              </p>
              <input
                type="text"
                value={unblockReason}
                disabled={unblocking}
                onChange={(e) => {
                  setUnblockReason(e.target.value);
                  if (unblockError) setUnblockError('');
                }}
                placeholder="Lý do mở khóa (ví dụ: Shop đã chỉnh sửa bỏ claim y tế)..."
                className="w-full px-3 py-2 text-xs bg-white border border-blue-300 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-blue-500 disabled:opacity-60"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={unblocking}
                  onClick={() => {
                    setShowUnblockPrompt(false);
                    setUnblockError('');
                  }}
                  className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-white rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  onClick={handleConfirmUnblock}
                  disabled={unblocking || !canModerate}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold cursor-pointer flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {unblocking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Unlock className="w-3.5 h-3.5" />}
                  {unblocking ? 'Đang xử lý...' : 'Xác nhận mở khóa'}
                </button>
              </div>
            </div>
          )}
        </div>

        {unblockError && (
          <div
            role="alert"
            className="mx-6 mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{unblockError}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between">
          <div className="text-xs text-slate-500">
            ID: <span className="font-mono">{normalizedProduct.product_id || '—'}</span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleSafeClose}
              disabled={unblocking}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Đóng lại
            </button>

            {isBlocked ? (
              <button
                type="button"
                disabled={!canModerate || unblocking}
                onClick={() => setShowUnblockPrompt(true)}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Unlock className="w-4 h-4" />
                Mở khóa sản phẩm
              </button>
            ) : product?.status !== 'ARCHIVED' && normalizedProduct.status !== 'ARCHIVED' ? (
              <button
                type="button"
                disabled={!canModerate || unblocking}
                onClick={() => {
                  onClose();
                  onBlock(normalizedProduct);
                }}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Ban className="w-4 h-4" />
                Khóa vi phạm
              </button>
            ) : null}
          </div>
        </div>
      </div>
    </Modal>
  );
}

ProductDetailModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  product: PropTypes.shape({
    product_id: PropTypes.string,
    title: PropTypes.string,
    spu_code: PropTypes.string,
    status: PropTypes.string,
    shop_id: PropTypes.string,
    shop_name: PropTypes.string,
    category_id: PropTypes.string,
    category_name: PropTypes.string,
    version: PropTypes.number,
    price_summary: PropTypes.object,
    price_meta: PropTypes.object,
    cover_media: PropTypes.object,
    cover_media_url: PropTypes.string,
    shop_projection: PropTypes.object,
    shop_status_meta: PropTypes.object,
    kyc_status_meta: PropTypes.object,
    risk_signals: PropTypes.array,
    skus: PropTypes.array,
    audit_summary: PropTypes.array,
    block_reason: PropTypes.string,
    _detail_load_error: PropTypes.bool,
  }),
  detailLoading: PropTypes.bool,
  detailError: PropTypes.string,
  onRetryDetail: PropTypes.func,
  onBlock: PropTypes.func.isRequired,
  onUnblock: PropTypes.func.isRequired,
};
