import apiClient, { isMockMode } from '../../../../shared/utils/api-client';
import { calculateFileSha256 } from '../../../../shared/utils/file-hash';

export { calculateFileSha256 };
import { toBackendPhone } from '../../../../shared/utils/phone';

import {
  STORAGE_KEY_SHOP,
  getCurrentUser,
  getStoredShop,
  saveStoredShop,
  getStoredOnboarding,
  saveStoredOnboarding,
  getStoredKycDocs,
  saveStoredKycDocs,
} from './seller-shop.mock';

// ==========================================
// 1. POST /users/register-seller (§2.19)
// ==========================================
export const registerSeller = async ({ name, business_name, tax_code, slug, description }) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 400));
    const cleanTax = String(tax_code || '').replace(/\D/g, '');
    const currentShop = getStoredShop();
    const updatedShop = {
      ...currentShop,
      id: currentShop.id || '01912f49-7a1b-7c12-9c55-8b1c34a6d921',
      name: name?.trim() || currentShop.name,
      business_name: business_name?.trim() || currentShop.business_name,
      tax_code: cleanTax,
      tax_code_masked: cleanTax.length >= 6 ? `${cleanTax.slice(0, 3)}***${cleanTax.slice(-2)}` : cleanTax,
      slug: slug || name?.toLowerCase().replace(/[^a-z0-9]/g, '-') || currentShop.slug,
      description: description || '',
      status: 'DRAFT',
      kyc_status: 'DRAFT',
      updated_at: new Date().toISOString(),
    };
    saveStoredShop(updatedShop);

    const onboarding = {
      shop_id: updatedShop.id,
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
      blockers: ['PROFILE_INCOMPLETE'],
    };
    saveStoredOnboarding(onboarding);

    return {
      shop: {
        id: updatedShop.id,
        name: updatedShop.name,
        slug: updatedShop.slug,
        status: updatedShop.status,
        kyc_status: updatedShop.kyc_status,
      },
      onboarding: {
        current_step: 'PROFILE',
        completed_steps: [],
        blockers: onboarding.blockers,
      },
    };
  }

  const res = await apiClient.post('/users/register-seller', {
    name,
    business_name,
    tax_code,
    slug,
    description,
  });

  const payload = res?.data || res;
  const shopData = payload?.shop || payload;
  const cleanTax = String(tax_code || '').replace(/\D/g, '');
  const currentUser = getCurrentUser();
  const currentUserId = currentUser?.id || shopData?.owner_user_id;

  if (cleanTax) {
    try {
      if (currentUserId) {
        localStorage.setItem(`taca_seller_tax_code_${currentUserId}`, cleanTax);
      }
      localStorage.setItem('taca_seller_tax_code', cleanTax);
    } catch {
      // storage quota fallback
    }
  }

  if (shopData?.id) {
    const enrichedShop = {
      ...shopData,
      tax_code: cleanTax || shopData.tax_code,
      tax_code_masked: cleanTax ? `${cleanTax.slice(0, 3)}*****${cleanTax.slice(-2)}` : (shopData.tax_code_masked || ''),
    };
    if (currentUserId) {
      localStorage.setItem(`${STORAGE_KEY_SHOP}_${currentUserId}`, JSON.stringify(enrichedShop));
    }
    localStorage.setItem(STORAGE_KEY_SHOP, JSON.stringify(enrichedShop));
  }

  return payload;
};

// ==========================================
// 2. GET /seller/onboarding (§2.20)
// ==========================================
export const getOnboardingProgress = async () => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 200));
    return getStoredOnboarding();
  }

  const res = await apiClient.get('/seller/onboarding');
  return res?.data ?? res;
};

// ==========================================
// 3. PUT /seller/onboarding/profile (§2.21)
// ==========================================
export const updateOnboardingProfile = async ({ name, business_name, tax_code, description, logo_object_key }) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 350));
    const shop = getStoredShop();
    const cleanTax = String(tax_code || '').replace(/\D/g, '');
    const updated = {
      ...shop,
      name: name?.trim() || shop.name,
      business_name: business_name?.trim() || shop.business_name,
      tax_code: cleanTax || shop.tax_code,
      tax_code_masked: cleanTax.length >= 6 ? `${cleanTax.slice(0, 3)}***${cleanTax.slice(-2)}` : shop.tax_code_masked,
      description: description ?? shop.description,
      updated_at: new Date().toISOString(),
    };
    saveStoredShop(updated);

    const onboarding = getStoredOnboarding();
    const steps = onboarding.steps.map((s) => (s.key === 'PROFILE' ? { ...s, completed: true } : s));
    const updatedOnboarding = {
      ...onboarding,
      steps,
      current_step: steps.find((s) => !s.completed)?.key || 'COMPLETED',
      blockers: onboarding.blockers.filter((b) => b !== 'PROFILE_INCOMPLETE'),
    };
    saveStoredOnboarding(updatedOnboarding);

    return {
      shop_id: updated.id,
      step: 'PROFILE',
      completed: true,
      onboarding_status: 'IN_PROGRESS',
    };
  }

  const cleanTax = String(tax_code || '').replace(/\D/g, '');
  const currentUser = getCurrentUser();
  const currentUserId = currentUser?.id;

  if (cleanTax && cleanTax.length >= 10 && cleanTax.length <= 14) {
    try {
      if (currentUserId) {
        localStorage.setItem(`taca_seller_tax_code_${currentUserId}`, cleanTax);
      }
      localStorage.setItem('taca_seller_tax_code', cleanTax);
    } catch {
      // storage quota fallback
    }
  }

  const res = await apiClient.put('/seller/onboarding/profile', {
    name,
    business_name,
    tax_code: cleanTax || tax_code,
    description,
    logo_object_key,
  });
  return res?.data ?? res;
};

// ==========================================
// 4. PUT /seller/onboarding/warehouse (§2.22)
// ==========================================
export const updateOnboardingWarehouse = async ({
  warehouse_name,
  contact_name,
  contact_phone,
  address,
  carrier_preferences = ['GHTK', 'GHN', 'SPX'],
  cod_enabled = true,
}) => {
  const backendPhone = toBackendPhone(contact_phone);

  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 350));
    const shop = getStoredShop();
    const oldWs = shop?.warehouse_summary || {};
    const updatedWarehouse = {
      warehouse_name: warehouse_name?.trim() || oldWs.warehouse_name || 'Kho lấy hàng',
      contact_name: contact_name?.trim() || oldWs.contact_name || shop?.name || 'Người bán',
      contact_phone: backendPhone || oldWs.contact_phone || '',
      district: address?.district || oldWs.district || '',
      province: address?.province || oldWs.province || '',
      ward: address?.ward || oldWs.ward || '',
      line1: address?.line1 || oldWs.line1 || '',
      line2: address?.line2 || oldWs.line2 || '',
      postal_code: address?.postal_code || oldWs.postal_code || '700000',
      carrier_preferences: carrier_preferences || ['GHTK', 'GHN', 'SPX'],
      cod_enabled: cod_enabled !== false,
    };

    const updatedShop = {
      ...shop,
      warehouse_summary: updatedWarehouse,
      updated_at: new Date().toISOString(),
    };
    saveStoredShop(updatedShop);

    const onboarding = getStoredOnboarding();
    const currentSteps = onboarding?.steps || [];
    const steps = currentSteps.map((s) => (s.key === 'WAREHOUSE' ? { ...s, completed: true } : s));
    const updatedOnboarding = {
      ...onboarding,
      steps,
      current_step: steps.find((s) => !s.completed)?.key || 'BANK',
    };
    saveStoredOnboarding(updatedOnboarding);

    return {
      shop_id: updatedShop.id,
      step: 'WAREHOUSE',
      completed: true,
      onboarding_status: 'IN_PROGRESS',
    };
  }

  const res = await apiClient.put('/seller/onboarding/warehouse', {
    warehouse_name,
    contact_name,
    contact_phone: backendPhone,
    address,
    carrier_preferences,
    cod_enabled,
  });
  return res?.data ?? res;
};

// ==========================================
// 5. POST /seller/onboarding/kyc/documents/presign (§2.23)
// ==========================================
const ALLOWED_KYC_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/jpg'];
const MAX_KYC_FILE_SIZE = 10 * 1024 * 1024; // 10 MiB (10485760 bytes theo §2.23)

export const presignKycDocument = async ({ document_type, file_name, filename, content_type, size_bytes, sha256 }) => {
  if (size_bytes && size_bytes > MAX_KYC_FILE_SIZE) {
    throw new Error('Tệp tài liệu vượt quá dung lượng tối đa cho phép (10 MB). Vui lòng nén hoặc chọn tệp khác.');
  }
  if (content_type && !ALLOWED_KYC_MIME_TYPES.includes(content_type.toLowerCase())) {
    throw new Error('Định dạng tệp không hợp lệ. Hệ thống chỉ chấp nhận tài liệu PDF, JPG hoặc PNG.');
  }

  const name = file_name || filename;
  const hash = sha256 && /^[a-fA-F0-9]{64}$/.test(sha256)
    ? sha256
    : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 300));
    const docId = `doc-${Date.now().toString(36)}`;
    return {
      document_id: docId,
      object_key: `private/kyc/01912f49/${name}`,
      upload_url: `https://storage.example/mock-upload/${docId}`,
      expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      required_headers: {
        'Content-Type': content_type,
        'x-content-sha256': hash,
      },
    };
  }

  const res = await apiClient.post('/seller/onboarding/kyc/documents/presign', {
    document_type,
    file_name: name,
    content_type,
    size_bytes: Number(size_bytes),
    sha256: hash,
  });
  return res?.data ?? res;
};

// ==========================================
// 6. POST /seller/onboarding/kyc/documents/complete (§2.24)
// ==========================================
export const completeKycDocument = async ({
  document_id,
  object_key,
  size_bytes,
  content_type,
  sha256,
  document_type,
  file_name,
}) => {
  const hash = sha256 && /^[a-fA-F0-9]{64}$/.test(sha256)
    ? sha256
    : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 350));
    const currentDocs = getStoredKycDocs();
    const newDoc = {
      id: document_id,
      document_type: document_type || 'BUSINESS_REGISTRATION',
      original_file_name: file_name || (object_key ? object_key.split('/').pop() : 'document.pdf'),
      content_type,
      size_bytes,
      status: 'VERIFIED',
      download_url: `https://storage.example/mock-download/${document_id}`,
      uploaded_at: new Date().toISOString(),
    };
    saveStoredKycDocs([...currentDocs, newDoc]);

    return {
      document_id,
      status: 'UPLOADED',
    };
  }

  // Khớp 100% CompleteKycDocumentRequest.java: đúng 5 trường, không có trường thừa
  const res = await apiClient.post('/seller/onboarding/kyc/documents/complete', {
    document_id,
    object_key,
    size_bytes: Number(size_bytes),
    content_type,
    sha256: hash,
  });

  // Lưu trữ metadata của document vừa tải lên thành công vào client storage
  const currentDocs = getStoredKycDocs();
  const existingIndex = currentDocs.findIndex((d) => d.id === document_id);
  const newDoc = {
    id: document_id,
    document_type: document_type || 'BUSINESS_REGISTRATION',
    original_file_name: file_name || (object_key ? object_key.split('/').pop() : 'Giấy chứng nhận ĐKKD.pdf'),
    content_type: content_type || 'application/pdf',
    size_bytes: Number(size_bytes) || 2048576,
    status: 'UPLOADED',
    uploaded_at: new Date().toISOString(),
  };

  const updatedDocs = existingIndex >= 0
    ? currentDocs.map((d, i) => (i === existingIndex ? newDoc : d))
    : [...currentDocs, newDoc];

  saveStoredKycDocs(updatedDocs);
  return res?.data ?? res;
};

/**
 * Đóng gói trọn luồng tải tài liệu KYC: băm SHA-256 -> presign -> PUT S3/MinIO -> complete -> refresh danh sách.
 * Giữ UI page không gọi trực tiếp fetch().
 */
export const uploadKycDocumentFile = async (file, documentType) => {
  const contentType = file.type || 'application/pdf';
  const sha256 = await calculateFileSha256(file);

  const presign = await presignKycDocument({
    document_type: documentType,
    file_name: file.name,
    filename: file.name,
    content_type: contentType,
    size_bytes: file.size,
    sha256,
  });

  if (presign?.upload_url && !presign.upload_url.includes('storage.example')) {
    const uploadHeaders = {
      'Content-Type': contentType,
      ...(presign.required_headers || {}),
    };
    const s3Res = await fetch(presign.upload_url, {
      method: 'PUT',
      body: file,
      headers: uploadHeaders,
    });
    if (!s3Res.ok && s3Res.status !== 0) {
      throw new Error('Không thể tải tệp lên kho lưu trữ. Vui lòng thử lại.');
    }
  }

  await completeKycDocument({
    document_id: presign.document_id,
    object_key: presign.object_key || presign.s3_key,
    s3_key: presign.object_key || presign.s3_key,
    size_bytes: file.size,
    content_type: contentType,
    sha256,
    document_type: documentType,
    file_name: file.name,
    filename: file.name,
  });

  return getKycDocuments();
};

// ==========================================
// 6.1 DELETE /seller/onboarding/kyc/documents/{documentId}
// ==========================================
export const deleteKycDocument = async (documentId) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 200));
    const currentDocs = getStoredKycDocs();
    const filtered = currentDocs.filter((d) => d.id !== documentId);
    saveStoredKycDocs(filtered);
    return { success: true, document_id: documentId };
  }

  const res = await apiClient.delete(`/seller/onboarding/kyc/documents/${documentId}`);

  const currentDocs = getStoredKycDocs();
  const filtered = currentDocs.filter((d) => d.id !== documentId);
  saveStoredKycDocs(filtered);

  return res?.data ?? res ?? { success: true, document_id: documentId };
};

// ==========================================
// 7. POST /seller/onboarding/kyc/submit (§2.25)
// ==========================================
export const submitKyc = async () => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 450));
    const shop = getStoredShop();
    const updatedShop = {
      ...shop,
      kyc_status: 'PENDING',
      updated_at: new Date().toISOString(),
    };
    saveStoredShop(updatedShop);

    const onboarding = getStoredOnboarding();
    const steps = onboarding.steps.map((s) => (s.key === 'KYC' ? { ...s, completed: true } : s));
    const updatedOnboarding = {
      ...onboarding,
      steps,
      kyc_status: 'PENDING',
      current_step: steps.find((s) => !s.completed)?.key || 'COMPLETED',
      blockers: [],
    };
    saveStoredOnboarding(updatedOnboarding);

    // Đồng bộ hồ sơ KYC vào hàng đợi duyệt của Admin (taca_admin_kyc_queue)
    try {
      const docs = getStoredKycDocs();
      const rawQueue = localStorage.getItem('taca_admin_kyc_queue');
      let queue = rawQueue ? JSON.parse(rawQueue) : [];
      const existingIdx = queue.findIndex((q) => q.shop_id === updatedShop.id);
      const queueItem = {
        shop_id: updatedShop.id,
        shop_name: updatedShop.name,
        business_name: updatedShop.business_name || updatedShop.name,
        owner_user_id: updatedShop.owner_user_id || getCurrentUser()?.id || '01912f31-7a1b-7c12-9c55-8b1c34a6d921',
        kyc_case_id: `kyc-case-${Date.now().toString(36)}`,
        business_type: updatedShop.business_name ? 'Pháp nhân' : 'Cá nhân',
        tax_code_masked: updatedShop.tax_code_masked || updatedShop.tax_code || '---',
        risk_level: 'MEDIUM',
        risk_label: 'Rủi ro trung bình',
        risk_signal: 'Hồ sơ vừa nộp từ Kênh Người Bán sau khi hoàn tất Onboarding. Đang chờ Admin thẩm định tài liệu.',
        status: 'PENDING',
        submitted_at: new Date().toISOString(),
        document_count: docs.length,
        age_hours: 0.1,
        legal_rep: updatedShop.warehouse_summary?.contact_name || updatedShop.business_name || 'Người bán',
        address: updatedShop.warehouse_summary?.line1 ? `${updatedShop.warehouse_summary.line1}, ${updatedShop.warehouse_summary.district || ''}, ${updatedShop.warehouse_summary.province || ''}` : 'Chưa cập nhật kho',
        bank_account: updatedShop.bank_summary?.bank_name ? `${updatedShop.bank_summary.bank_name} •••• ${updatedShop.bank_summary.account_number_masked?.slice(-4) || '8888'}` : 'Chưa cập nhật ngân hàng',
        documents: docs.map((d) => ({
          id: d.id,
          document_type: d.document_type,
          title: d.original_file_name || d.file_name || 'Giấy tờ xác minh.pdf',
          file_name: d.original_file_name || d.file_name || 'Giấy tờ xác minh.pdf',
          content_type: d.content_type || 'application/pdf',
          size_bytes: d.size_bytes || 2048576,
          status: 'VERIFIED',
          download_url: d.download_url || 'https://example.com/docs/sample.pdf',
        })),
      };

      if (existingIdx >= 0) {
        queue[existingIdx] = queueItem;
      } else {
        queue = [queueItem, ...queue];
      }
      localStorage.setItem('taca_admin_kyc_queue', JSON.stringify(queue));
      window.dispatchEvent(new CustomEvent('taca:kyc_updated', {
        detail: { shopId: updatedShop.id, decision: 'PENDING' },
      }));
      try {
        const bc = new BroadcastChannel('taca_marketplace_channel');
        bc.postMessage({ type: 'KYC_SUBMITTED', shopId: updatedShop.id, shop: queueItem });
        bc.close();
      } catch {
        // fallback
      }
    } catch (e) {
      console.warn('Lỗi đồng bộ KYC sang Admin queue:', e);
    }

    return {
      shop_id: updatedShop.id,
      kyc_case_id: `kyc-case-${Date.now().toString(36)}`,
      status: 'PENDING',
      submitted_at: new Date().toISOString(),
    };
  }

  const res = await apiClient.post('/seller/onboarding/kyc/submit');
  return res?.data ?? res;
};

// Lấy danh sách tài liệu KYC hiện tại (Helper cho UI KYC Step)
export const getKycDocuments = async () => {
  const stored = getStoredKycDocs();
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 150));
    return stored;
  }

  // Live mode: Nếu backend trả về kyc_documents trong progress hoặc shop, ưu tiên sử dụng
  try {
    const progress = await getOnboardingProgress();
    if (Array.isArray(progress?.kyc_documents) && progress.kyc_documents.length > 0) {
      saveStoredKycDocs(progress.kyc_documents);
      return progress.kyc_documents;
    }

    // Nếu stored đang có tài liệu, trả về stored
    if (stored && stored.length > 0) {
      return stored;
    }

    // Fallback: nếu backend báo bước KYC đã hoàn thành nhưng client chưa có cache
    if (
      progress?.steps?.find((s) => s.key === 'KYC')?.completed ||
      progress?.kyc_status === 'APPROVED' ||
      progress?.kyc_status === 'PENDING'
    ) {
      const fallbackDoc = {
        id: `kyc-doc-${progress.shop_id || 'verified'}`,
        document_type: 'BUSINESS_REGISTRATION',
        original_file_name: 'Giấy chứng nhận ĐKKD / Hộ kinh doanh đã tải lên',
        content_type: 'application/pdf',
        size_bytes: 2048576,
        status: progress.kyc_status === 'APPROVED' ? 'APPROVED' : 'VERIFIED',
        uploaded_at: new Date().toISOString(),
      };
      saveStoredKycDocs([fallbackDoc]);
      return [fallbackDoc];
    }
  } catch (err) {
    console.warn('Lỗi kiểm tra tiến độ KYC từ server:', err);
  }

  return stored || [];
};

// ==========================================
// 8. PUT /seller/onboarding/bank (§2.26)
// ==========================================
export const updateOnboardingBank = async ({
  bank_code,
  bank_name,
  account_name,
  account_number,
  confirm_account_name = true,
}) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 350));
    const cleanNum = String(account_number || '').replace(/\D/g, '');
    const masked = cleanNum.length >= 4 ? `********${cleanNum.slice(-4)}` : '********1234';

    const shop = getStoredShop();
    const oldBank = shop?.bank_summary || {};
    const updatedBank = {
      bank_code: bank_code || 'VCB',
      bank_name: bank_name || 'Vietcombank',
      account_name: account_name?.toUpperCase() || oldBank.account_name || '',
      account_number_masked: masked,
      verified: true,
    };

    const updatedShop = {
      ...shop,
      bank_summary: updatedBank,
      updated_at: new Date().toISOString(),
    };
    saveStoredShop(updatedShop);

    const onboarding = getStoredOnboarding();
    const currentSteps = onboarding?.steps || [];
    const steps = currentSteps.map((s) => (s.key === 'BANK' ? { ...s, completed: true } : s));
    const updatedOnboarding = {
      ...onboarding,
      steps,
      current_step: steps.find((s) => !s.completed)?.key || 'COMPLETED',
    };
    saveStoredOnboarding(updatedOnboarding);

    return {
      bank_name: updatedBank.bank_name,
      account_number_masked: masked,
      verified: true,
      step: 'BANK',
      completed: true,
      onboarding_status: 'READY_TO_SUBMIT',
    };
  }

  const res = await apiClient.put('/seller/onboarding/bank', {
    bank_code,
    bank_name,
    account_name: account_name?.toUpperCase(),
    account_number,
    confirm_account_name,
  });
  return res?.data ?? res;
};

// ==========================================
// 9. GET /seller/shop (§2.27)
// ==========================================
export const getShopProfile = async () => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 200));
    return getStoredShop();
  }

  const res = await apiClient.get('/seller/shop');
  const shopData = res?.data ?? res;

  if (shopData) {
    const currentUser = getCurrentUser();
    const currentUserId = currentUser?.id || shopData.owner_user_id;
    const cachedTax = (currentUserId && localStorage.getItem(`taca_seller_tax_code_${currentUserId}`)) ||
                      localStorage.getItem('taca_seller_tax_code') || '';

    // Khôi phục tax_code nếu BE chỉ trả tax_code_masked
    if (!shopData.tax_code && cachedTax) {
      shopData.tax_code = cachedTax;
    }

    if (!shopData.tax_code_masked && cachedTax) {
      shopData.tax_code_masked = `${cachedTax.slice(0, 3)}*****${cachedTax.slice(-2)}`;
    }
  }

  return shopData;
};

// ==========================================
// 10. PUT /seller/shop (§2.28)
// ==========================================
export const updateShopProfile = async ({ name, description, logo_object_key }) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 350));
    const shop = getStoredShop();
    const updated = {
      ...shop,
      name: name?.trim() || shop.name,
      description: description !== undefined ? description : shop.description,
      logo_url: logo_object_key || shop.logo_url,
      updated_at: new Date().toISOString(),
    };
    saveStoredShop(updated);

    return {
      id: updated.id,
      name: updated.name,
      description: updated.description,
      logo_url: updated.logo_url,
      updated_at: updated.updated_at,
    };
  }

  const res = await apiClient.put('/seller/shop', {
    name,
    description,
    logo_object_key,
  });
  return res?.data ?? res;
};

// ==========================================
// 11. GET /shops/{shopId}/followers/count (§2.44)
// ==========================================
export const getShopFollowersCount = async (shopId) => {
  if (isMockMode()) {
    return { shop_id: shopId, follower_count: 1284 };
  }
  const res = await apiClient.get(`/shops/${shopId}/followers/count`);
  return res?.data ?? res;
};

/**
 * Danh sách Ngân hàng chuẩn phục vụ thanh toán / rút tiền (Tối ưu cho VNPAY Sandbox & VietQR)
 */
export const VIETNAM_BANK_CATALOG = [
  { code: 'VCB', name: 'Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)' },
  { code: 'TCB', name: 'Ngân hàng TMCP Kỹ thương Việt Nam (Techcombank)' },
  { code: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam (BIDV)' },
  { code: 'CTG', name: 'Ngân hàng TMCP Công Thương Việt Nam (VietinBank)' },
  { code: 'MB', name: 'Ngân hàng TMCP Quân đội (MB Bank)' },
  { code: 'ACB', name: 'Ngân hàng TMCP Á Châu (ACB)' },
  { code: 'VPB', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng (VPBank)' },
  { code: 'TPB', name: 'Ngân hàng TMCP Tiên Phong (TPBank)' },
  { code: 'STB', name: 'Ngân hàng TMCP Sài Gòn Thương Tín (Sacombank)' },
  { code: 'NCB', name: 'Ngân hàng TMCP Quốc Dân (NCB)' },
];
