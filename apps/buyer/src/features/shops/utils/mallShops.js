import { buildShopUrl } from '../../products/utils/shopCardLink';

export const MALL_STATUSES = Object.freeze({
  NOT_APPLIED: 'NOT_APPLIED',
  PENDING_REVIEW: 'PENDING_REVIEW',
  NEED_MORE_DOCUMENTS: 'NEED_MORE_DOCUMENTS',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  SUSPENDED: 'SUSPENDED',
  EXPIRED: 'EXPIRED',
});

export const MALL_TYPES = Object.freeze({
  BRAND_OFFICIAL: 'BRAND_OFFICIAL',
  AUTHORIZED_STORE: 'AUTHORIZED_STORE',
  VERIFIED_STORE: 'VERIFIED_STORE',
});

export const MALL_TYPE_LABELS = Object.freeze({
  [MALL_TYPES.BRAND_OFFICIAL]: 'Brand Official',
  [MALL_TYPES.AUTHORIZED_STORE]: 'Authorized Store',
  [MALL_TYPES.VERIFIED_STORE]: 'Verified Store',
});

const VALID_MALL_TYPE_SET = new Set(Object.values(MALL_TYPES));

/**
 * Chỉ xác nhận shop là Mall khi backend trả về trạng thái Mall hợp lệ (APPROVED / is_mall === true).
 * Tuyệt đối không suy luận Mall từ tên shop, tên thương hiệu, rating, logo hay KYC is_verified.
 */
export const isVerifiedMallShop = (shop) => {
  if (!shop || typeof shop !== 'object') return false;

  const shopStatus = typeof shop.status === 'string' ? shop.status.trim().toUpperCase() : '';
  if (shopStatus && shopStatus !== 'ACTIVE') {
    return false;
  }

  const mallStatus =
    typeof shop.mall_status === 'string' ? shop.mall_status.trim().toUpperCase() : '';
  if (mallStatus) {
    return mallStatus === MALL_STATUSES.APPROVED;
  }

  if (shop.is_mall === true) {
    return true;
  }

  return false;
};

export const normalizeMallShop = (shop) => {
  if (!shop || typeof shop !== 'object') return null;
  const id = String(shop.shop_id || shop.id || '').trim();
  const name = typeof shop.name === 'string' ? shop.name.trim() : '';
  const url = buildShopUrl(shop);
  if (!id || !name || !url) return null;

  const rawRating = shop.rating ?? shop.rating_avg;
  const parsedRating =
    rawRating !== null && rawRating !== undefined && Number.isFinite(Number(rawRating))
      ? Number(rawRating)
      : null;

  const rawFollowers = shop.follower_count ?? shop.followers_count;
  const parsedFollowers =
    rawFollowers !== null && rawFollowers !== undefined && Number.isFinite(Number(rawFollowers))
      ? Number(rawFollowers)
      : null;

  const rawType = typeof shop.mall_type === 'string' ? shop.mall_type.trim().toUpperCase() : '';
  const mallType = VALID_MALL_TYPE_SET.has(rawType) ? rawType : null;

  const rawMallStatus =
    typeof shop.mall_status === 'string' ? shop.mall_status.trim().toUpperCase() : '';

  return {
    id,
    slug: typeof shop.slug === 'string' ? shop.slug.trim() : '',
    name,
    logoUrl: typeof shop.logo_url === 'string' ? shop.logo_url.trim() : '',
    description: typeof shop.description === 'string' ? shop.description.trim() : '',
    rating: parsedRating,
    followerCount: parsedFollowers,
    mallType,
    mallTypeLabel: mallType ? MALL_TYPE_LABELS[mallType] : 'Mall',
    mallStatus: rawMallStatus || MALL_STATUSES.APPROVED,
    url,
  };
};

export const extractVerifiedMallShops = (rawShops = [], limit = 6) => {
  if (!Array.isArray(rawShops) || rawShops.length === 0) return [];
  const result = [];
  for (const raw of rawShops) {
    if (!isVerifiedMallShop(raw)) continue;
    const normalized = normalizeMallShop(raw);
    if (normalized) {
      result.push(normalized);
      if (result.length >= limit) break;
    }
  }
  return result;
};
