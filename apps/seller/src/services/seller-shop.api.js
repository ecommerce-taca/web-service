import apiClient, { isMockMode } from '../../../../shared/utils/api-client';
import { calculateFileSha256 } from '../../../../shared/utils/file-hash';

export { calculateFileSha256 };
import { toBackendPhone } from '../../../../shared/utils/phone';
import {
  buildOnboardingProfilePayload,
  isValidTaxCode,
  maskTaxCode,
} from '../features/onboarding/utils/taxCode';

import {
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

  return res?.data || res;
};

// ==========================================
// 2. GET /seller/onboarding (§2.20)
// ==========================================
export const getCurrentSellerUserId = () => {
  const user = getCurrentUser();
  return user?.id ? String(user.id) : null;
};

export const createOnboardingInvalidatedError = (
  message = 'Phiên đăng nhập đã thay đổi. Yêu cầu dữ liệu onboarding trước đó đã bị hủy.'
) => {
  const err = new Error(message);
  err.name = 'CanceledError';
  err.code = 'ERR_CANCELED';
  err.__CANCEL__ = true;
  return err;
};

const inFlightOnboardingRequests = new Map();
let onboardingRequestGeneration = 0;

export const clearOnboardingInFlight = () => {
  onboardingRequestGeneration += 1;
  for (const entry of inFlightOnboardingRequests.values()) {
    entry.invalidate();
  }
  inFlightOnboardingRequests.clear();
};

const handleOnboardingAuthLogin = () => {
  const nextAccountKey = getCurrentSellerUserId() || '__current__';
  for (const [key, entry] of inFlightOnboardingRequests.entries()) {
    if (key !== nextAccountKey) {
      entry.invalidate();
      inFlightOnboardingRequests.delete(key);
    }
  }
};

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('auth:logout', clearOnboardingInFlight);
  window.addEventListener('auth:login', handleOnboardingAuthLogin);
}

export const getOnboardingProgress = async (options = {}) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 200));
    return getStoredOnboarding();
  }

  const accountKey = String(options?.accountKey || getCurrentSellerUserId() || '__current__');
  const forceRefresh = options?.forceRefresh === true;

  if (!forceRefresh) {
    const existingEntry = inFlightOnboardingRequests.get(accountKey);
    if (existingEntry) {
      return existingEntry.promise;
    }
  }

  const requestGen = onboardingRequestGeneration;
  const entry = {
    invalidated: false,
    promise: null,
    invalidate() {
      this.invalidated = true;
    },
  };

  entry.promise = apiClient
    .get('/seller/onboarding')
    .then((res) => {
      if (entry.invalidated || requestGen !== onboardingRequestGeneration) {
        throw createOnboardingInvalidatedError();
      }
      return res?.data ?? res;
    })
    .catch((err) => {
      if (entry.invalidated || requestGen !== onboardingRequestGeneration) {
        throw createOnboardingInvalidatedError();
      }
      throw err;
    })
    .finally(() => {
      if (inFlightOnboardingRequests.get(accountKey) === entry) {
        inFlightOnboardingRequests.delete(accountKey);
      }
    });

  inFlightOnboardingRequests.set(accountKey, entry);
  return entry.promise;
};

// ==========================================
// 3. PUT /seller/onboarding/profile (§2.21)
// ==========================================
export const updateOnboardingProfile = async ({ name, business_name, tax_code, description, logo_object_key }) => {
  const payload = buildOnboardingProfilePayload({
    name,
    business_name,
    tax_code,
    description,
    logo_object_key,
  });

  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 350));
    const shop = getStoredShop();
    const validTax = isValidTaxCode(payload.tax_code) ? payload.tax_code : '';
    const updated = {
      ...shop,
      name: name?.trim() || shop.name,
      business_name: business_name?.trim() || shop.business_name,
      tax_code: validTax || shop.tax_code,
      tax_code_masked: validTax ? maskTaxCode(validTax) : shop.tax_code_masked,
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
      tax_code_masked: updated.tax_code_masked,
    };
  }

  const res = await apiClient.put('/seller/onboarding/profile', payload);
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
const ALLOWED_KYC_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_KYC_FILE_SIZE = 10 * 1024 * 1024; // 10 MiB (10485760 bytes theo §2.23)

export const normalizeKycContentType = (rawType, fileName = '') => {
  const lower = String(rawType || '').trim().toLowerCase();
  if (lower === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_KYC_MIME_TYPES.includes(lower)) return lower;
  const ext = String(fileName || '').trim().toLowerCase().split('.').pop();
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'png') return 'image/png';
  return lower;
};

export const presignKycDocument = async ({ document_type, file_name, filename, content_type, size_bytes, sha256 }) => {
  const name = file_name || filename;
  const normalizedType = normalizeKycContentType(content_type, name);
  if (size_bytes && size_bytes > MAX_KYC_FILE_SIZE) {
    throw new Error('Tệp tài liệu vượt quá dung lượng tối đa cho phép (10 MB). Vui lòng nén hoặc chọn tệp khác.');
  }
  if (!normalizedType || !ALLOWED_KYC_MIME_TYPES.includes(normalizedType)) {
    throw new Error('Định dạng tệp không hợp lệ. Hệ thống chỉ chấp nhận tài liệu PDF, JPG hoặc PNG.');
  }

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
        'Content-Type': normalizedType,
        'x-content-sha256': hash,
      },
    };
  }

  const res = await apiClient.post('/seller/onboarding/kyc/documents/presign', {
    document_type,
    file_name: name,
    content_type: normalizedType,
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
  const normalizedType = normalizeKycContentType(content_type, file_name || object_key);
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
      content_type: normalizedType,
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

  // Khớp 100% CompleteKycDocumentRequest.java: đúng 5 trường, không ghi rò dữ liệu Live vào localStorage mock
  const res = await apiClient.post('/seller/onboarding/kyc/documents/complete', {
    document_id,
    object_key,
    size_bytes: Number(size_bytes),
    content_type: normalizedType,
    sha256: hash,
  });
  return res?.data ?? res;
};

const isValidHttpUploadUrl = (rawUrl) => {
  try {
    const { protocol } = new URL(rawUrl);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
};

const isMockStorageUrl = (rawUrl) => {
  try {
    const hostname = new URL(rawUrl).hostname.toLowerCase();
    return hostname === 'storage.example' || hostname.endsWith('.storage.example');
  } catch {
    return false;
  }
};

const createKycError = (message, code) => {
  const err = new Error(message);
  err.code = code;
  return err;
};

/**
 * Đóng gói trọn luồng tải tài liệu KYC: băm SHA-256 -> presign -> PUT MinIO/S3 -> complete -> refresh danh sách.
 * Giữ UI page không gọi trực tiếp fetch().
 */
export const uploadKycDocumentFile = async (file, documentType, options = {}) => {
  if (!file || typeof file.size !== 'number' || file.size < 1) {
    throw createKycError(
      'Tệp tài liệu không hợp lệ hoặc đang rỗng. Vui lòng chọn tệp khác.',
      'KYC_DOCUMENT_SIZE_INVALID'
    );
  }

  const startGen = onboardingRequestGeneration;
  const startUserId = getCurrentSellerUserId();
  const isCurrent = typeof options?.isCurrent === 'function' ? options.isCurrent : () => true;
  const assertSessionActive = () => {
    if (
      !isCurrent() ||
      onboardingRequestGeneration !== startGen ||
      getCurrentSellerUserId() !== startUserId
    ) {
      throw createOnboardingInvalidatedError();
    }
  };

  const contentType = normalizeKycContentType(file?.type, file?.name);
  const sha256 = await calculateFileSha256(file);

  const presign = await presignKycDocument({
    document_type: documentType,
    file_name: file.name,
    content_type: contentType,
    size_bytes: file.size,
    sha256,
  });

  const documentId = presign?.document_id;
  const objectKey = isMockMode()
    ? (presign?.object_key || presign?.s3_key)
    : presign?.object_key;

  if (!documentId || !objectKey) {
    throw createKycError(
      'Không nhận được thông tin định danh tài liệu hợp lệ từ máy chủ.',
      'KYC_STORAGE_UNAVAILABLE'
    );
  }

  if (!isMockMode()) {
    const uploadUrl = typeof presign?.upload_url === 'string' ? presign.upload_url.trim() : '';
    if (!uploadUrl) {
      throw createKycError(
        'Không nhận được đường dẫn tải tệp hợp lệ từ máy chủ.',
        'KYC_STORAGE_UNAVAILABLE'
      );
    }
    if (!isValidHttpUploadUrl(uploadUrl)) {
      throw createKycError(
        'Đường dẫn tải tệp lên kho lưu trữ không hợp lệ.',
        'KYC_STORAGE_UNAVAILABLE'
      );
    }
    if (isMockStorageUrl(uploadUrl)) {
      throw createKycError(
        'Kho lưu trữ tài liệu chưa được cấu hình ở môi trường hiện tại.',
        'KYC_STORAGE_UNAVAILABLE'
      );
    }

    const uploadHeaders = {
      'Content-Type': contentType,
      ...(presign.required_headers || {}),
    };
    const s3Res = await fetch(uploadUrl, {
      method: 'PUT',
      body: file,
      headers: uploadHeaders,
    });
    if (!s3Res || !s3Res.ok) {
      throw createKycError(
        'Không thể tải tệp lên kho lưu trữ. Vui lòng thử lại.',
        'KYC_STORAGE_UNAVAILABLE'
      );
    }
  }

  assertSessionActive();
  await completeKycDocument({
    document_id: documentId,
    object_key: objectKey,
    size_bytes: file.size,
    content_type: contentType,
    sha256,
    document_type: documentType,
    file_name: file.name,
  });

  assertSessionActive();
  const docs = await getKycDocuments({ forceRefresh: true });
  assertSessionActive();
  return docs;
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
export const getKycDocuments = async (options = {}) => {
  if (isMockMode()) {
    await new Promise((r) => setTimeout(r, 150));
    return getStoredKycDocs();
  }

  // Live mode: Chỉ đọc từ Backend GET /seller/onboarding -> kyc_documents (không rò mock / không tự bịa tài liệu)
  // Nếu request bị invalidate do logout/đổi tài khoản, getOnboardingProgress() reject ERR_CANCELED và được propagate thay vì trả []
  const progress = await getOnboardingProgress(options);
  return Array.isArray(progress?.kyc_documents) ? progress.kyc_documents : [];
};

// Helper nạp đồng bộ onboarding + shop profile cho OnboardingPage (tránh gọi trùng GET /seller/onboarding ở Live mode và loại bỏ dữ liệu stale)
export const loadOnboardingBundle = async ({
  forceRefresh = false,
  isCurrent = () => true,
  fetchProgress = getOnboardingProgress,
  fetchShop = getShopProfile,
  fetchDocs = getKycDocuments,
} = {}) => {
  const startGen = onboardingRequestGeneration;
  const startUserId = getCurrentSellerUserId();
  const checkCurrent = () =>
    Boolean(isCurrent()) &&
    onboardingRequestGeneration === startGen &&
    getCurrentSellerUserId() === startUserId;

  if (isMockMode()) {
    const [progress, shop, docs] = await Promise.all([
      fetchProgress(),
      fetchShop(),
      fetchDocs(),
    ]);
    if (!checkCurrent()) {
      throw createOnboardingInvalidatedError();
    }
    return { progress, shop, docs };
  }

  const [progress, shop] = await Promise.all([
    fetchProgress({ forceRefresh }),
    fetchShop(),
  ]);
  if (!checkCurrent()) {
    throw createOnboardingInvalidatedError();
  }
  const docs = Array.isArray(progress?.kyc_documents) ? progress.kyc_documents : [];
  return { progress, shop, docs };
};

// Helper xóa tài liệu KYC và refresh bắt buộc, ngăn cập nhật danh sách rỗng hoặc báo thành công giả khi bị invalidate
export const deleteAndRefreshKycDocuments = async (
  documentId,
  {
    isCurrent = () => true,
    deleteDoc = deleteKycDocument,
    fetchDocs = getKycDocuments,
  } = {}
) => {
  const startGen = onboardingRequestGeneration;
  const startUserId = getCurrentSellerUserId();
  const assertSessionActive = () => {
    if (
      !isCurrent() ||
      onboardingRequestGeneration !== startGen ||
      getCurrentSellerUserId() !== startUserId
    ) {
      throw createOnboardingInvalidatedError();
    }
  };

  await deleteDoc(documentId);
  assertSessionActive();
  const docs = await fetchDocs({ forceRefresh: true });
  assertSessionActive();
  return docs;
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
  return res?.data ?? res;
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
 * Danh mục ngân hàng BE user-auth-service@main đang chấp nhận ở Live mode (MockBankCatalogAdapter.java).
 * UpdateSellerBankService so khớp chính xác bank_code + bank_name (equalsIgnoreCase).
 */
export const LIVE_BANK_CATALOG = [
  { code: 'NCB', name: 'Ngân hàng Quốc Dân (NCB - VNPAY Sandbox)' },
  { code: 'MOCK_BANK', name: 'Mock Bank' },
];

/**
 * Danh sách Ngân hàng mẫu cho Mock mode
 */
export const VIETNAM_BANK_CATALOG = [
  { code: 'NCB', name: 'Ngân hàng Quốc Dân (NCB - VNPAY Sandbox)' },
  { code: 'MOCK_BANK', name: 'Mock Bank' },
  { code: 'VCB', name: 'Ngân hàng TMCP Ngoại thương Việt Nam (Vietcombank)' },
  { code: 'TCB', name: 'Ngân hàng TMCP Kỹ thương Việt Nam (Techcombank)' },
  { code: 'BIDV', name: 'Ngân hàng TMCP Đầu tư và Phát triển Việt Nam (BIDV)' },
  { code: 'CTG', name: 'Ngân hàng TMCP Công Thương Việt Nam (VietinBank)' },
  { code: 'MB', name: 'Ngân hàng TMCP Quân đội (MB Bank)' },
  { code: 'ACB', name: 'Ngân hàng TMCP Á Châu (ACB)' },
  { code: 'VPB', name: 'Ngân hàng TMCP Việt Nam Thịnh Vượng (VPBank)' },
  { code: 'TPB', name: 'Ngân hàng TMCP Tiên Phong (TPBank)' },
  { code: 'STB', name: 'Ngân hàng TMCP Sài Gòn Thương Tín (Sacombank)' },
];

export const getAvailableBankCatalog = () =>
  isMockMode() ? VIETNAM_BANK_CATALOG : LIVE_BANK_CATALOG;
