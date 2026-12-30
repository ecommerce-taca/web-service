import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';

const STORAGE_KEY_SHOP = 'taca_seller_shop_data';
const STORAGE_KEY_ONBOARDING = 'taca_seller_onboarding_data';
const SELLER_ACCESS_ROLES = new Set(['SELLER', 'SELLER_STAFF', 'SELLER_OWNER', 'MERCHANT']);
const inFlightSellerShopRequests = new Map();
let sellerRequestGeneration = 0;

export const clearSellerRegistrationInFlight = () => {
  sellerRequestGeneration += 1;
  inFlightSellerShopRequests.clear();
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('auth:logout', clearSellerRegistrationInFlight);
}

const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem('taca_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const shouldFetchSellerShop = (user) => {
  if (!user || typeof user !== 'object') return false;
  const hasValidShopId = Boolean(
    String(user.shop_id || user.shopId || user.default_shop_id || user.shop?.id || '').trim()
  );
  if (hasValidShopId) return true;
  const singleRole = typeof user.role === 'string' ? user.role.trim().toUpperCase() : '';
  const roleList = Array.isArray(user.roles)
    ? user.roles.map((r) => String(r || '').trim().toUpperCase()).filter(Boolean)
    : [];
  if (singleRole && SELLER_ACCESS_ROLES.has(singleRole)) return true;
  if (roleList.some((r) => SELLER_ACCESS_ROLES.has(r))) return true;
  // Khi không có thông tin role (token/profile tối giản), không suy đoán BUYER-only để tránh bỏ sót shop DRAFT/PENDING
  if (!singleRole && roleList.length === 0) return true;
  return false;
};

/**
 * Đọc trạng thái đăng ký Seller của Buyer hiện tại từ localStorage
 */
export const getSellerRegistrationStatus = (targetUserId) => {
  if (!isMockMode()) {
    return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
  }
  try {
    const user = targetUserId ? { id: targetUserId } : getCurrentUser();
    if (!user?.id) {
      return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
    }

    const userShopKey = `${STORAGE_KEY_SHOP}_${user.id}`;
    const rawUserShop = localStorage.getItem(userShopKey);
    let shop = rawUserShop ? JSON.parse(rawUserShop) : null;

    if (!shop) {
      const rawShop = localStorage.getItem(STORAGE_KEY_SHOP);
      if (rawShop) {
        const parsed = JSON.parse(rawShop);
        if (parsed.owner_user_id === user.id) {
          shop = parsed;
        }
      }
    }

    if (shop) {
      return {
        hasShop: true,
        shop,
        kycStatus: shop.kyc_status || 'PENDING',
        status: shop.status || 'DRAFT',
      };
    }
  } catch (err) {
    console.error('Lỗi đọc seller registration status:', err);
  }
  return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
};

/**
 * Lấy trạng thái đăng ký Seller bất đồng bộ (tương thích cả Mock lẫn Live API Gateway).
 * - Dedupe các request GET /seller/shop đang in-flight theo tài khoản.
 * - Không gọi GET /seller/shop đối với tài khoản BUYER thuần (không có role seller và không có shop_id) trừ khi skipRoleCheck=true.
 * - Không cache vĩnh viễn và không abort shared promise theo lifecycle của từng component.
 */
export const fetchSellerRegistrationStatus = async (targetUserId, options = {}) => {
  if (isMockMode()) {
    return getSellerRegistrationStatus(targetUserId);
  }

  const storedUser = getCurrentUser();
  const providedUser = options?.user && typeof options.user === 'object' ? options.user : null;
  const resolvedUser =
    providedUser ||
    (storedUser && (!targetUserId || String(storedUser.id) === String(targetUserId))
      ? storedUser
      : targetUserId
        ? { id: targetUserId }
        : null);

  if (options?.skipRoleCheck !== true && !shouldFetchSellerShop(resolvedUser)) {
    return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
  }

  const accountKey = String(targetUserId || resolvedUser?.id || '__current__');
  const existingPromise = inFlightSellerShopRequests.get(accountKey);
  if (existingPromise) {
    return existingPromise;
  }

  const requestGen = sellerRequestGeneration;
  const promise = apiClient
    .get('/seller/shop')
    .then((res) => {
      if (requestGen !== sellerRequestGeneration) {
        return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
      }
      const shop = res?.data || res;
      if (shop && shop.id) {
        return {
          hasShop: true,
          shop,
          kycStatus: shop.kyc_status || 'PENDING',
          status: shop.status || 'DRAFT',
        };
      }
      return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
    })
    .catch((err) => {
      if (requestGen !== sellerRequestGeneration) {
        return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
      }
      const status = err?.response?.status ?? err?.status;
      if (status === 404 || status === 403) {
        return { hasShop: false, shop: null, kycStatus: 'NOT_REGISTERED', status: null };
      }
      throw err;
    })
    .finally(() => {
      if (inFlightSellerShopRequests.get(accountKey) === promise) {
        inFlightSellerShopRequests.delete(accountKey);
      }
    });

  inFlightSellerShopRequests.set(accountKey, promise);
  return promise;
};

/**
 * POST /users/register-seller (§2.19)
 * Quyền: Authenticated + email verified
 */
export const registerSeller = async ({ name, business_name, tax_code, slug, description }) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 450));

    const shopId = `01912f49-${Date.now().toString(16).slice(-4)}-7c12-9c55-8b1c34a6d921`;
    const generatedSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    const currentUser = getCurrentUser();
    const currentUserId = currentUser?.id || `user-${Date.now().toString(16)}`;

    const newShop = {
      id: shopId,
      owner_user_id: currentUserId,
      name,
      slug: generatedSlug,
      business_name,
      tax_code,
      tax_code_masked: tax_code ? `${tax_code.slice(0, 3)}*****${tax_code.slice(-2)}` : '031*****78',
      description: description || '',
      status: 'DRAFT',
      kyc_status: 'DRAFT', // Khởi tạo DRAFT, chờ người bán vào Kênh Người Bán hoàn thành Onboarding KYC
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      warehouse_summary: null,
      bank_summary: null,
    };

    // 1. Lưu shop gắn liền với user_id của tài khoản hiện tại
    localStorage.setItem(`${STORAGE_KEY_SHOP}_${currentUserId}`, JSON.stringify(newShop));
    localStorage.setItem(STORAGE_KEY_SHOP, JSON.stringify(newShop));

    // 2. Khởi tạo onboarding progress 5 bước (§2.20)
    const newOnboarding = {
      shop_id: shopId,
      owner_user_id: currentUserId,
      current_step: 'PROFILE',
      steps: [
        { key: 'PROFILE', completed: false },
        { key: 'KYC', completed: false },
        { key: 'WAREHOUSE', completed: false },
        { key: 'BANK', completed: false },
        { key: 'FIRST_PRODUCT', completed: false },
      ],
      shop_status: 'DRAFT',
      kyc_status: 'DRAFT',
      blockers: ['KYC_DOCUMENT_REQUIRED'],
    };
    localStorage.setItem(`${STORAGE_KEY_ONBOARDING}_${currentUserId}`, JSON.stringify(newOnboarding));
    localStorage.setItem(STORAGE_KEY_ONBOARDING, JSON.stringify(newOnboarding));

    // Xóa tài liệu KYC cũ nếu có để người bán upload mới từ đầu
    localStorage.removeItem(`taca_seller_kyc_documents_${currentUserId}`);
    localStorage.removeItem('taca_seller_kyc_documents');

    // Phát sự kiện cập nhật trạng thái
    window.dispatchEvent(new CustomEvent('taca:kyc_updated', {
      detail: { shopId, decision: 'DRAFT', shop: newShop },
    }));

    try {
      const bc = new BroadcastChannel('taca_marketplace_channel');
      bc.postMessage({ type: 'SHOP_REGISTERED', shopId, shop: newShop });
      bc.close();
    } catch {
      // BroadcastChannel fallback
    }

    return {
      data: {
        shop: {
          id: shopId,
          name,
          slug: generatedSlug,
          status: 'DRAFT',
          kyc_status: 'DRAFT',
        },
        onboarding: newOnboarding,
      },
    };
  }

  // Live API call khi kết nối Backend thực tế (không lưu plaintext tax_code vào localStorage)
  const res = await apiClient.post('/users/register-seller', {
    name,
    business_name,
    tax_code,
    slug,
    description,
  });

  return res?.data || res;
};
