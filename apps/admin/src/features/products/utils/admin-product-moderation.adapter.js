import {
  extractProductCoverUrl,
  sanitizeMediaUrl,
} from '../../../../../../shared/utils/adapters/product.adapter';
import { KYC_STATUS_META } from '../../../../../../shared/utils/status-registry';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const SHOP_STATUS_META = Object.freeze({
  ACTIVE: { label: 'Đang hoạt động', tone: 'success' },
  SUSPENDED: { label: 'Tạm ngưng', tone: 'danger' },
  INACTIVE: { label: 'Ngừng hoạt động', tone: 'warning' },
  PENDING: { label: 'Chờ kích hoạt', tone: 'warning' },
  DELETED: { label: 'Đã xóa', tone: 'danger' },
});

const SKU_STATUS_META = Object.freeze({
  ACTIVE: { label: 'Đang bán', tone: 'success' },
  INACTIVE: { label: 'Tạm ẩn', tone: 'warning' },
  ARCHIVED: { label: 'Đã lưu trữ', tone: 'neutral' },
});

const toPositiveNumber = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num > 0 ? num : null;
};

const toNonNegativeInt = (val) => {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : null;
};

const toValidVersion = (val) => {
  if (val === null || val === undefined || typeof val === 'boolean') return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const num = Number(val);
  return Number.isInteger(num) && num >= 1 ? num : null;
};

const toTrimmedStringOrNull = (val) => {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export function resolveAdminPriceSummary(rawPriceSummary) {
  if (!rawPriceSummary || typeof rawPriceSummary !== 'object') {
    return {
      sale_price: null,
      base_price: null,
      display_price: null,
      original_price: null,
      currency: 'VND',
    };
  }
  const salePrice = toPositiveNumber(rawPriceSummary.sale_price);
  const basePrice = toPositiveNumber(rawPriceSummary.base_price);
  const displayPrice = salePrice ?? basePrice ?? null;
  const originalPrice =
    basePrice !== null && salePrice !== null && basePrice > salePrice ? basePrice : null;

  return {
    sale_price: salePrice,
    base_price: basePrice,
    display_price: displayPrice,
    original_price: originalPrice,
    currency: toTrimmedStringOrNull(rawPriceSummary.currency) || 'VND',
  };
}

export function resolveShopStatusMeta(status, { loadError = false } = {}) {
  if (loadError) {
    return {
      code: null,
      label: 'Không thể tải dữ liệu',
      tone: 'warning',
      verified: false,
    };
  }

  const raw = toTrimmedStringOrNull(status);
  if (!raw) {
    return {
      code: null,
      label: 'Chưa có dữ liệu',
      tone: 'neutral',
      verified: false,
    };
  }

  const code = raw.toUpperCase();
  const known = SHOP_STATUS_META[code];
  if (known) {
    return {
      code,
      label: known.label,
      tone: known.tone,
      verified: true,
    };
  }

  return {
    code,
    label: `Không xác định (${raw})`,
    tone: 'neutral',
    verified: false,
  };
}

export function resolveKycStatusMeta(status, { loadError = false } = {}) {
  if (loadError) {
    return {
      code: null,
      label: 'Không thể tải dữ liệu',
      tone: 'warning',
      verified: false,
    };
  }

  const raw = toTrimmedStringOrNull(status);
  if (!raw) {
    return {
      code: null,
      label: 'Chưa có dữ liệu',
      tone: 'neutral',
      verified: false,
    };
  }

  const code = raw.toUpperCase();
  const known = KYC_STATUS_META[code];
  if (known) {
    return {
      code,
      label: known.label,
      tone: known.tone,
      verified: true,
    };
  }

  return {
    code,
    label: `Không xác định (${raw})`,
    tone: 'neutral',
    verified: false,
  };
}

export function resolveSkuStatusMeta(status) {
  const raw = toTrimmedStringOrNull(status);
  if (!raw) {
    return { code: null, label: 'Chưa có dữ liệu', tone: 'neutral' };
  }
  const code = raw.toUpperCase();
  const known = SKU_STATUS_META[code];
  if (known) {
    return { code, label: known.label, tone: known.tone };
  }
  return { code, label: `Không xác định (${raw})`, tone: 'neutral' };
}

export function getStatusToneTextClass(tone) {
  switch (tone) {
    case 'success':
      return 'text-emerald-700';
    case 'danger':
      return 'text-rose-700';
    case 'warning':
      return 'text-amber-700';
    default:
      return 'text-slate-600';
  }
}

export function getStatusToneBadgeClass(tone) {
  switch (tone) {
    case 'success':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
    case 'danger':
      return 'bg-rose-50 text-rose-700 border border-rose-200';
    case 'warning':
      return 'bg-amber-50 text-amber-700 border border-amber-200';
    default:
      return 'bg-slate-100 text-slate-600 border border-slate-200';
  }
}

export function formatVndPrice(amount) {
  const num = toPositiveNumber(amount);
  return num !== null ? `${num.toLocaleString('vi-VN')} ₫` : '—';
}

export function normalizeAdminProductSku(rawSku) {
  if (!rawSku || typeof rawSku !== 'object') return null;
  const priceOverride = toPositiveNumber(rawSku.price_override);
  const priceFromObj =
    rawSku.price && typeof rawSku.price === 'object'
      ? (toPositiveNumber(rawSku.price.sale_price) ?? toPositiveNumber(rawSku.price.base_price))
      : toPositiveNumber(rawSku.price);
  const availableQty = toNonNegativeInt(rawSku.stock_display?.available_qty_snapshot);
  const attrs =
    rawSku.attributes && typeof rawSku.attributes === 'object' && !Array.isArray(rawSku.attributes)
      ? rawSku.attributes
      : null;

  return {
    ...rawSku,
    sku_id: toTrimmedStringOrNull(rawSku.sku_id) || toTrimmedStringOrNull(rawSku.id),
    seller_sku: toTrimmedStringOrNull(rawSku.seller_sku) || toTrimmedStringOrNull(rawSku.sku_code),
    attributes: attrs,
    price_override: priceOverride,
    price_display: priceOverride ?? priceFromObj ?? null,
    available_qty: availableQty,
    stock_status: toTrimmedStringOrNull(rawSku.stock_display?.status),
    status: toTrimmedStringOrNull(rawSku.status),
    status_meta: resolveSkuStatusMeta(rawSku.status),
  };
}

export function normalizeAdminMediaList(raw) {
  if (!raw || typeof raw !== 'object') return [];
  const rawMedia = Array.isArray(raw.media) ? raw.media : [];
  return rawMedia
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      const safeUrl = sanitizeMediaUrl(m.url || m.public_url);
      if (!safeUrl) return null;
      return {
        ...m,
        media_id: toTrimmedStringOrNull(m.media_id) || toTrimmedStringOrNull(m.id),
        url: safeUrl,
        is_cover: Boolean(m.is_cover),
      };
    })
    .filter(Boolean);
}

/**
 * Adapter riêng cho GET /admin/catalog/products (list item).
 * Không tự tạo dữ liệu giả, không làm mất field thực tế từ BE.
 */
export function normalizeAdminProductListItem(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const productId = toTrimmedStringOrNull(raw.product_id) || toTrimmedStringOrNull(raw.id);
  const spuCode = toTrimmedStringOrNull(raw.spu_code) || toTrimmedStringOrNull(raw.product_code);
  const shopId = toTrimmedStringOrNull(raw.shop_id) || toTrimmedStringOrNull(raw.shop_projection?.shop_id);
  const shopName =
    toTrimmedStringOrNull(raw.shop_name) || toTrimmedStringOrNull(raw.shop_projection?.name);
  const categoryId =
    toTrimmedStringOrNull(raw.category_id) || toTrimmedStringOrNull(raw.primary_category_id);
  const priceMeta = resolveAdminPriceSummary(raw.price_summary);
  const coverUrl = extractProductCoverUrl(raw) || null;
  const skuCount =
    raw.sku_count !== undefined && raw.sku_count !== null
      ? toNonNegativeInt(raw.sku_count)
      : (Array.isArray(raw.skus) ? raw.skus.length : null);
  const version = toValidVersion(raw.version);

  return {
    ...raw,
    product_id: productId,
    spu_code: spuCode,
    title: toTrimmedStringOrNull(raw.title) || toTrimmedStringOrNull(raw.name) || '',
    shop_id: shopId,
    shop_name: shopName,
    category_id: categoryId,
    category_name: toTrimmedStringOrNull(raw.category_name),
    cover_media_url: coverUrl,
    price_summary: raw.price_summary || null,
    price_meta: priceMeta,
    sku_count: skuCount,
    status: toTrimmedStringOrNull(raw.status)?.toUpperCase() || null,
    version,
    risk_level: toTrimmedStringOrNull(raw.risk_level)?.toUpperCase() || null,
    risk_signals: Array.isArray(raw.risk_signals) ? raw.risk_signals : [],
    updated_at: raw.updated_at || null,
    created_at: raw.created_at || null,
  };
}

/**
 * Adapter riêng cho GET /admin/catalog/products/:productId (detail view).
 * Giữ tách biệt với list item để không làm mất media/skus/audit_summary/block_reason.
 * Khi loadError=true (detail API lỗi), tuyệt đối không suy đoán shop/KYC hay block_reason.
 */
export function normalizeAdminProductDetail(
  rawDetail,
  fallbackListItem = null,
  { loadError = false } = {}
) {
  const hasDetail = Boolean(rawDetail && typeof rawDetail === 'object' && !Array.isArray(rawDetail));
  const base = fallbackListItem && typeof fallbackListItem === 'object' ? fallbackListItem : {};
  const source = hasDetail ? { ...base, ...rawDetail } : { ...base };

  const productId = toTrimmedStringOrNull(source.product_id) || toTrimmedStringOrNull(source.id);
  const spuCode =
    toTrimmedStringOrNull(source.spu_code) || toTrimmedStringOrNull(source.product_code);
  const shopProjection =
    hasDetail && rawDetail.shop_projection && typeof rawDetail.shop_projection === 'object'
      ? rawDetail.shop_projection
      : (!loadError && source.shop_projection && typeof source.shop_projection === 'object'
          ? source.shop_projection
          : null);
  const shopId =
    toTrimmedStringOrNull(source.shop_id) || toTrimmedStringOrNull(shopProjection?.shop_id);
  const shopName =
    toTrimmedStringOrNull(source.shop_name) || toTrimmedStringOrNull(shopProjection?.name);
  const categoryId =
    toTrimmedStringOrNull(source.category_id) || toTrimmedStringOrNull(source.primary_category_id);

  const normalizedMedia = normalizeAdminMediaList(hasDetail ? rawDetail : source);
  const detailSpecifiesMedia =
    hasDetail &&
    (Object.prototype.hasOwnProperty.call(rawDetail, 'cover_media') ||
      Object.prototype.hasOwnProperty.call(rawDetail, 'media'));
  const coverUrl =
    extractProductCoverUrl(hasDetail ? rawDetail : source) ||
    (!detailSpecifiesMedia ? extractProductCoverUrl(base) : '') ||
    null;

  const rawSkus = hasDetail ? rawDetail.skus : source.skus;
  const normalizedSkus = Array.isArray(rawSkus)
    ? rawSkus.map(normalizeAdminProductSku).filter(Boolean)
    : null;

  const rawAudits = hasDetail ? rawDetail.audit_summary : source.audit_summary;
  const auditSummary = Array.isArray(rawAudits)
    ? rawAudits
        .filter((a) => a && typeof a === 'object')
        .map((a) => ({
          ...a,
          action: toTrimmedStringOrNull(a.action) || 'UNKNOWN',
          actor: toTrimmedStringOrNull(a.actor) || toTrimmedStringOrNull(a.actor_user_id),
          reason: toTrimmedStringOrNull(a.reason),
          occurred_at: a.occurred_at || null,
        }))
    : [];

  const priceMeta = resolveAdminPriceSummary(source.price_summary);
  const blockReason = hasDetail
    ? toTrimmedStringOrNull(rawDetail.block_reason)
    : toTrimmedStringOrNull(source.block_reason);
  const version = toValidVersion(source.version);

  return {
    ...source,
    product_id: productId,
    spu_code: spuCode,
    title: toTrimmedStringOrNull(source.title) || toTrimmedStringOrNull(source.name) || '',
    shop_id: shopId,
    shop_name: shopName,
    shop_projection: shopProjection,
    shop_status_meta: resolveShopStatusMeta(shopProjection?.status, { loadError }),
    kyc_status_meta: resolveKycStatusMeta(shopProjection?.kyc_status, { loadError }),
    category_id: categoryId,
    category_name: toTrimmedStringOrNull(source.category_name),
    cover_media_url: coverUrl,
    media: normalizedMedia,
    price_summary: source.price_summary || null,
    price_meta: priceMeta,
    skus: normalizedSkus,
    sku_count:
      normalizedSkus !== null
        ? normalizedSkus.length
        : (source.sku_count !== undefined && source.sku_count !== null
            ? toNonNegativeInt(source.sku_count)
            : null),
    status: toTrimmedStringOrNull(source.status)?.toUpperCase() || null,
    version,
    block_reason: blockReason,
    audit_summary: auditSummary,
    risk_level: toTrimmedStringOrNull(source.risk_level)?.toUpperCase() || null,
    risk_signals: Array.isArray(source.risk_signals) ? source.risk_signals : [],
    updated_at: source.updated_at || null,
    created_at: source.created_at || null,
    _detail_load_error: Boolean(loadError),
  };
}

/**
 * Thực thi nghiệp vụ gỡ khóa sản phẩm dùng chung cho modal và quick action.
 * Không nuốt lỗi khi throwOnError=true; không fallback version=1 nếu API lấy version thất bại.
 */
export async function executeAdminUnblock({
  productId,
  version,
  reason,
  api,
  onSuccess,
  onConflict,
  onError,
  throwOnError = true,
}) {
  if (!productId) {
    const missingIdError = new Error('Thiếu mã sản phẩm cần mở khóa.');
    if (typeof onError === 'function') onError(missingIdError, getSafeErrorMessage(missingIdError));
    if (throwOnError) throw missingIdError;
    return { ok: false, error: missingIdError };
  }

  try {
    let resolvedVersion = null;
    if (version === undefined || version === null || (typeof version === 'string' && version.trim() === '')) {
      const detailRes = await api.getAdminProductById(productId);
      resolvedVersion = toValidVersion(detailRes?.data?.version);
      if (resolvedVersion === null) {
        throw new Error('Không xác định được phiên bản hiện tại của sản phẩm. Vui lòng tải lại trang.');
      }
    } else {
      resolvedVersion = toValidVersion(version);
      if (resolvedVersion === null) {
        throw new Error('Phiên bản sản phẩm không hợp lệ. Vui lòng tải lại trang.');
      }
    }

    const result = await api.unblockProduct(productId, {
      version: resolvedVersion,
      reason,
    });

    if (typeof onSuccess === 'function') onSuccess(result);
    return { ok: true, result };
  } catch (err) {
    if (isCancellation(err)) {
      if (throwOnError) throw err;
      return { ok: false, cancelled: true, error: err };
    }
    const errStatus = err?.response?.status;
    const errCode = String(err?.response?.data?.error?.code || '').toUpperCase();
    if ((errStatus === 409 || errCode.includes('VERSION_CONFLICT')) && typeof onConflict === 'function') {
      onConflict(err);
    }
    const safeMessage = getSafeErrorMessage(
      err,
      'Không thể gỡ khóa sản phẩm lúc này. Vui lòng thử lại.'
    );
    if (typeof onError === 'function') onError(err, safeMessage);
    if (throwOnError) throw err;
    return { ok: false, error: err, message: safeMessage };
  }
}
