/**
 * Key lưu mock state trong localStorage
 */
export const STORAGE_KEY_SHOP = 'taca_seller_shop_data';
const STORAGE_KEY_ONBOARDING = 'taca_seller_onboarding_data';
const STORAGE_KEY_KYC_DOCS = 'taca_seller_kyc_documents';

/**
 * Dữ liệu mặc định ban đầu cho Shop Seller (khớp đặc tả auth-user.md §2.27)
 */
export const DEFAULT_SHOP_DATA = {
  id: '01912f49-7a1b-7c12-9c55-8b1c34a6d921',
  name: 'Taca Apple Flagship Store',
  slug: 'taca-apple-store',
  business_name: 'Công ty TNHH Bán lẻ Apple Việt Nam',
  tax_code: '0312345678',
  tax_code_masked: '031*****78',
  description: 'Nhà phân phối ủy quyền chính hãng của Apple tại Việt Nam. Cam kết 100% hàng mới nguyên seal, bảo hành chính hãng 12 tháng.',
  logo_url: 'https://images.unsplash.com/photo-1611186871348-b1ce696e52c9?w=200&h=200&fit=crop',
  status: 'ACTIVE',
  kyc_status: 'APPROVED',
  warehouse_summary: {
    warehouse_name: 'Kho Tổng Thủ Đức',
    contact_name: 'Nguyễn Minh Anh',
    contact_phone: '+84901234567',
    district: 'TP Thủ Đức',
    province: 'TP. Hồ Chí Minh',
    line1: 'Khu Công Nghệ Cao, Xa lộ Hà Nội',
    line2: 'Kho B5, Cổng số 2',
    ward: 'Hiệp Phú',
    postal_code: '700000',
    carrier_preferences: ['GHTK', 'GHN', 'SPX'],
    cod_enabled: true,
  },
  bank_summary: {
    bank_code: 'NCB',
    bank_name: 'Ngân hàng Quốc Dân (NCB - VNPAY Sandbox)',
    account_name: 'NGUYEN VAN A',
    account_number_masked: '********2198',
    verified: true,
  },
  created_at: '2026-08-01T09:00:00Z',
  updated_at: '2026-08-30T09:00:00Z',
};

/**
 * Dữ liệu mặc định ban đầu cho Onboarding (khớp đặc tả auth-user.md §2.20)
 */
export const DEFAULT_ONBOARDING_DATA = {
  shop_id: '01912f49-7a1b-7c12-9c55-8b1c34a6d921',
  current_step: 'KYC',
  steps: [
    { key: 'PROFILE', completed: true },
    { key: 'KYC', completed: true },
    { key: 'WAREHOUSE', completed: true },
    { key: 'BANK', completed: true },
    { key: 'FIRST_PRODUCT', completed: true },
  ],
  shop_status: 'ACTIVE',
  kyc_status: 'APPROVED',
  blockers: [],
};

export const getCurrentUser = () => {
  try {
    const raw = localStorage.getItem('taca_user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const getStoredShop = () => {
  try {
    const user = getCurrentUser();
    // 1. Nếu có user đang đăng nhập, ưu tiên tìm shop của chính user đó
    if (user?.id) {
      const userShopRaw = localStorage.getItem(`${STORAGE_KEY_SHOP}_${user.id}`);
      if (userShopRaw) return JSON.parse(userShopRaw);
    }

    const raw = localStorage.getItem(STORAGE_KEY_SHOP);
    if (raw) {
      const shop = JSON.parse(raw);
      // Nếu shop trong storage thuộc về user khác mà user hiện tại đang login -> user hiện tại chưa có shop
      if (user?.id && shop.owner_user_id && shop.owner_user_id !== user.id) {
        return {
          id: null,
          name: '',
          status: 'DRAFT',
          kyc_status: 'NOT_REGISTERED',
        };
      }
      return shop;
    }

    // Nếu có user đang đăng nhập nhưng không có vai trò SELLER và chưa có shop
    if (user?.id && !user.roles?.includes('SELLER')) {
      return {
        id: null,
        name: '',
        status: 'DRAFT',
        kyc_status: 'NOT_REGISTERED',
      };
    }
  } catch (err) {
    console.error('Lỗi đọc mock shop data:', err);
  }
  return { ...DEFAULT_SHOP_DATA };
};

export const saveStoredShop = (data) => {
  try {
    const user = getCurrentUser();
    if (user?.id) {
      localStorage.setItem(`${STORAGE_KEY_SHOP}_${user.id}`, JSON.stringify(data));
    } else {
      localStorage.setItem(STORAGE_KEY_SHOP, JSON.stringify(data));
    }
  } catch (err) {
    console.error('Lỗi lưu mock shop data:', err);
  }
};

export const getStoredOnboarding = () => {
  try {
    const user = getCurrentUser();
    if (user?.id) {
      const userOnboardingRaw = localStorage.getItem(`${STORAGE_KEY_ONBOARDING}_${user.id}`);
      if (userOnboardingRaw) return JSON.parse(userOnboardingRaw);

      // Nếu user có id nhưng chưa có onboarding riêng -> kiểm tra trạng thái shop của user đó
      const userShop = getStoredShop();
      if (!userShop?.id || userShop.status === 'NOT_REGISTERED' || userShop.kyc_status === 'NOT_REGISTERED') {
        return {
          shop_id: null,
          current_step: 'PROFILE',
          steps: [
            { key: 'PROFILE', completed: false },
            { key: 'KYC', completed: false },
            { key: 'WAREHOUSE', completed: false },
            { key: 'BANK', completed: false },
            { key: 'FIRST_PRODUCT', completed: false },
          ],
          shop_status: 'DRAFT',
          kyc_status: 'NOT_REGISTERED',
          blockers: ['SHOP_NOT_REGISTERED'],
        };
      }

      // Nếu shop đang tồn tại nhưng chưa có file lưu riêng
      return {
        shop_id: userShop.id,
        owner_user_id: user.id,
        current_step: 'PROFILE',
        steps: [
          { key: 'PROFILE', completed: false },
          { key: 'KYC', completed: false },
          { key: 'WAREHOUSE', completed: false },
          { key: 'BANK', completed: false },
          { key: 'FIRST_PRODUCT', completed: false },
        ],
        shop_status: userShop.status || 'DRAFT',
        kyc_status: userShop.kyc_status || 'DRAFT',
        blockers: ['KYC_DOCUMENT_REQUIRED'],
      };
    }

    const raw = localStorage.getItem(STORAGE_KEY_ONBOARDING);
    if (raw) return JSON.parse(raw);
  } catch (err) {
    console.error('Lỗi đọc mock onboarding data:', err);
  }
  return { ...DEFAULT_ONBOARDING_DATA };
};

export const saveStoredOnboarding = (data) => {
  try {
    const user = getCurrentUser();
    if (user?.id) {
      localStorage.setItem(`${STORAGE_KEY_ONBOARDING}_${user.id}`, JSON.stringify(data));
    } else {
      localStorage.setItem(STORAGE_KEY_ONBOARDING, JSON.stringify(data));
    }
  } catch (err) {
    console.error('Lỗi lưu mock onboarding data:', err);
  }
};

export const getStoredKycDocs = () => {
  try {
    const user = getCurrentUser();
    if (user?.id) {
      const userRaw = localStorage.getItem(`${STORAGE_KEY_KYC_DOCS}_${user.id}`);
      if (userRaw) return JSON.parse(userRaw);
      // Khi user đã đăng nhập nhưng chưa có tài liệu KYC riêng, trả về mảng rỗng để không lấy nhầm của user khác
      return [];
    }
    const raw = localStorage.getItem(STORAGE_KEY_KYC_DOCS);
    if (raw) return JSON.parse(raw);
  } catch (err) {
    console.error('Lỗi đọc mock kyc docs:', err);
  }
  return [];
};

export const saveStoredKycDocs = (docs) => {
  try {
    const user = getCurrentUser();
    if (user?.id) {
      localStorage.setItem(`${STORAGE_KEY_KYC_DOCS}_${user.id}`, JSON.stringify(docs));
    } else {
      localStorage.setItem(STORAGE_KEY_KYC_DOCS, JSON.stringify(docs));
    }
  } catch (err) {
    console.error('Lỗi lưu mock kyc docs:', err);
  }
};
