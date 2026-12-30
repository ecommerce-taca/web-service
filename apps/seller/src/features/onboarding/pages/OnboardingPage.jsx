import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X, PartyPopper, AlertTriangle, ClipboardList, FileText, RefreshCw } from 'lucide-react';
import { AlertBanner, Button, useToast } from '@taca/ui-components';
import { getFieldErrors, getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import SellerPolicyModal from '../../../components/common/SellerPolicyModal';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import {
  getCurrentSellerUserId,
  loadOnboardingBundle,
  updateOnboardingProfile,
  updateOnboardingWarehouse,
  uploadKycDocumentFile,
  deleteAndRefreshKycDocuments,
  submitKyc,
  updateOnboardingBank,
  getAvailableBankCatalog,
} from '../../../services/seller-shop.api';
import {
  formatPhoneDisplay,
  isValidVietnamesePhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../../../../../../shared/utils/phone';
import {
  isProfileUnchanged,
  isValidTaxCode,
  maskTaxCode,
  validateOnboardingTaxCode,
} from '../utils/taxCode';

import OnboardingStepper from '../components/OnboardingStepper';
import OnboardingAlerts from '../components/OnboardingAlerts';

const ProfileStep = lazy(() => import('../components/steps/ProfileStep'));
const KycStep = lazy(() => import('../components/steps/KycStep'));
const WarehouseStep = lazy(() => import('../components/steps/WarehouseStep'));
const BankStep = lazy(() => import('../components/steps/BankStep'));
import { useSellerRealtimeStatus } from '../../../hooks/useSellerRealtimeStatus';

const VALID_ONBOARDING_STEPS = ['PROFILE', 'KYC', 'WAREHOUSE', 'BANK'];

const KYC_BADGE_MAP = {
  APPROVED: { label: 'Đã duyệt', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PENDING: { label: 'Chờ duyệt', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  NEEDS_INFO: { label: 'Cần bổ sung', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REJECTED: { label: 'Cần chỉnh sửa', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  EXPIRED: { label: 'Hết hạn nộp', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  SUSPENDED: { label: 'Tạm đình chỉ', cls: 'bg-rose-100 text-rose-800 border-rose-300' },
  DRAFT: { label: 'Đang thiết lập', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const SHOP_STATUS_MAP = {
  ACTIVE: 'Đang hoạt động',
  DRAFT: 'Bản nháp',
  INACTIVE: 'Tạm ngưng',
  SUSPENDED: 'Tạm khóa',
};

export default function OnboardingPage() {
  const location = useLocation();
  const isShell = location.pathname.startsWith('/seller');
  const basePath = isShell ? '/seller' : '';

  const { notification: realtimeNotification, dismissNotification } = useSellerRealtimeStatus();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [isPolicyOpen, setIsPolicyOpen] = useState(false);
  const [pendingDeleteDocId, setPendingDeleteDocId] = useState(null);
  const successTimerRef = useRef(null);

  // Onboarding metadata (neutral initial values until loaded)
  const [currentStep, setCurrentStep] = useState('PROFILE');
  const [stepStatuses, setStepStatuses] = useState({
    PROFILE: false,
    KYC: false,
    WAREHOUSE: false,
    BANK: false,
  });
  const [kycStatus, setKycStatus] = useState('DRAFT');
  const [shopStatus, setShopStatus] = useState('DRAFT');
  const [blockers, setBlockers] = useState([]);
  const [rejectReason, setRejectReason] = useState('');

  // Step 1: Profile State
  const [profileForm, setProfileForm] = useState({
    name: '',
    business_name: '',
    tax_code: '',
    tax_code_masked: '',
    description: '',
  });
  const [isEditingTaxCode, setIsEditingTaxCode] = useState(false);
  const [savedProfileSnapshot, setSavedProfileSnapshot] = useState(null);
  const [profileFieldErrors, setProfileFieldErrors] = useState({});

  // Step 2: KYC Documents State (Chỉ hỗ trợ BUSINESS_REGISTRATION theo Backend §2.23-§2.25)
  const [kycDocs, setKycDocs] = useState([]);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const newDocType = 'BUSINESS_REGISTRATION';

  // Kiểm tra tài liệu KYC theo đặc tả docs/api/auth-user.md §2.25 & Backend user-auth-service
  const hasBusinessReg = kycDocs.some(
    (d) => d.document_type === 'BUSINESS_REGISTRATION' && d.status !== 'UPLOADING'
  );
  const isKycComplete = hasBusinessReg;

  // Step 3: Warehouse State
  const [warehouseForm, setWarehouseForm] = useState({
    warehouse_name: '',
    contact_name: '',
    contact_phone: '',
    line1: '',
    line2: '',
    ward: '',
    district: '',
    province: '',
    postal_code: '700000',
    carrier_preferences: ['GHTK', 'GHN', 'SPX'],
    cod_enabled: true,
  });
  const [selectedProvinceCode, setSelectedProvinceCode] = useState('');
  const [selectedWardCode, setSelectedWardCode] = useState('');
  const [wards, setWards] = useState([]);

  // Step 4: Bank State
  const bankCatalog = getAvailableBankCatalog();
  const defaultBank = bankCatalog[0] || { code: 'NCB', name: 'Ngân hàng Quốc Dân (NCB - VNPAY Sandbox)' };
  const [bankForm, setBankForm] = useState({
    bank_code: defaultBank.code,
    bank_name: defaultBank.name,
    account_name: '',
    account_number: '',
    confirm_account_name: true,
  });
  const [bankSummary, setBankSummary] = useState(null);

  const applyData = useCallback((progress, shop, docs) => {
    if (progress) {
      setKycStatus(progress.kyc_status || 'DRAFT');
      setShopStatus(progress.shop_status || 'DRAFT');
      setBlockers(progress.blockers || []);
      setRejectReason(progress.kyc_decision_reason || progress.reject_reason || '');

      const map = {};
      (progress.steps || []).forEach((s) => {
        map[s.key] = s.completed;
      });
      setStepStatuses((prev) => ({ ...prev, ...map }));

      if (progress.current_step) {
        if (VALID_ONBOARDING_STEPS.includes(progress.current_step)) {
          setCurrentStep(progress.current_step);
        } else {
          // BE chuyển current_step sang FIRST_PRODUCT / COMPLETED sau Bước 4 -> mở Bước 4 để Seller nộp hồ sơ KYC
          setCurrentStep('BANK');
        }
      }
    }

    if (shop) {
      if (shop.kyc_decision_reason || shop.reject_reason) {
        setRejectReason(shop.kyc_decision_reason || shop.reject_reason);
      }
      const rawTaxCode = typeof shop.tax_code === 'string' ? shop.tax_code.trim() : '';
      const resolvedTaxMasked =
        shop.tax_code_masked ||
        (isValidTaxCode(rawTaxCode) ? maskTaxCode(rawTaxCode) : '');
      const initialProfile = {
        name: shop.name || '',
        business_name: shop.business_name || '',
        description: shop.description || '',
      };

      setProfileForm({
        ...initialProfile,
        tax_code: '',
        tax_code_masked: resolvedTaxMasked,
      });
      setSavedProfileSnapshot(initialProfile);
      setIsEditingTaxCode(false);
      setProfileFieldErrors({});

      if (shop.warehouse_summary) {
        const ws = shop.warehouse_summary;
        setWarehouseForm({
          warehouse_name: ws.warehouse_name || '',
          contact_name: ws.contact_name || '',
          contact_phone: formatPhoneDisplay(ws.contact_phone || ''),
          line1: ws.line1 || '',
          line2: ws.line2 || '',
          ward: ws.ward || '',
          district: ws.district || '',
          province: ws.province || '',
          postal_code: ws.postal_code || '700000',
          carrier_preferences: ws.carrier_preferences || ['GHTK', 'GHN', 'SPX'],
          cod_enabled: ws.cod_enabled !== false,
        });

        setSelectedProvinceCode(ws.province_code || '');
        setSelectedWardCode(ws.ward_code || '');
      }

      if (shop.bank_summary) {
        setBankSummary(shop.bank_summary);
        const matchedBank = bankCatalog.find(
          (b) =>
            b.code === shop.bank_summary.bank_code ||
            b.name.toLowerCase() === String(shop.bank_summary.bank_name || '').toLowerCase()
        );
        setBankForm((prev) => ({
          ...prev,
          bank_code: matchedBank?.code || defaultBank.code,
          bank_name: matchedBank?.name || defaultBank.name,
          account_name: shop.bank_summary.account_name || '',
        }));
      }
    }

    if (docs) {
      setKycDocs(docs);
    }
  }, [bankCatalog, defaultBank.code, defaultBank.name]);

  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);
  const sessionEpochRef = useRef(0);
  const activeUserIdRef = useRef(getCurrentSellerUserId());

  const runOnboardingLoad = useCallback(
    ({ forceRefresh = false } = {}) => {
      const reqId = ++requestSeqRef.current;
      const reqUserId = getCurrentSellerUserId();
      const isCurrent = () =>
        isMountedRef.current &&
        reqId === requestSeqRef.current &&
        reqUserId === getCurrentSellerUserId();

      setLoading(true);
      setLoadError('');

      return loadOnboardingBundle({ forceRefresh, isCurrent })
        .then(({ progress, shop, docs }) => {
          if (!isCurrent()) return;
          applyData(progress, shop, docs);
        })
        .catch((err) => {
          if (!isCurrent() || isCancellation(err)) return;
          setLoadError(
            getSafeErrorMessage(err, 'Không thể tải thông tin hồ sơ gian hàng. Vui lòng thử lại.')
          );
        })
        .finally(() => {
          if (isMountedRef.current && reqId === requestSeqRef.current) {
            setLoading(false);
          }
        });
    },
    [applyData]
  );

  const loadAll = useCallback(() => runOnboardingLoad({ forceRefresh: true }), [runOnboardingLoad]);

  useEffect(() => {
    isMountedRef.current = true;
    activeUserIdRef.current = getCurrentSellerUserId();

    const timer = setTimeout(() => {
      if (isMountedRef.current) {
        runOnboardingLoad({ forceRefresh: false });
      }
    }, 0);

    const handleRefresh = () => {
      if (isMountedRef.current) loadAll();
    };

    const handleAuthLogin = () => {
      if (!isMountedRef.current) return;
      const nextUserId = getCurrentSellerUserId();
      if (nextUserId !== activeUserIdRef.current) {
        activeUserIdRef.current = nextUserId;
        sessionEpochRef.current += 1;
        requestSeqRef.current += 1;
      }
      loadAll();
    };

    const handleStorage = (evt) => {
      const key = evt?.key;
      if (
        !key ||
        key === 'taca_access_token' ||
        key === 'taca_user' ||
        key.startsWith('taca_seller_')
      ) {
        if (!isMountedRef.current) return;
        const nextUserId = getCurrentSellerUserId();
        if (key === 'taca_user' && nextUserId !== activeUserIdRef.current) {
          activeUserIdRef.current = nextUserId;
          sessionEpochRef.current += 1;
          requestSeqRef.current += 1;
        }
        if (localStorage.getItem('taca_access_token')) {
          loadAll();
        }
      }
    };

    const handleLogout = () => {
      if (!isMountedRef.current) return;
      activeUserIdRef.current = null;
      sessionEpochRef.current += 1;
      requestSeqRef.current += 1;
      setKycStatus('DRAFT');
      setShopStatus('DRAFT');
      setBlockers([]);
      setRejectReason('');
      setKycDocs([]);
      setPendingDeleteDocId(null);
      setLoadError('');
      setLoading(false);
    };

    window.addEventListener('taca:kyc_updated', handleRefresh);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('auth:login', handleAuthLogin);

    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
      clearTimeout(timer);
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      window.removeEventListener('taca:kyc_updated', handleRefresh);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('auth:login', handleAuthLogin);
    };
  }, [loadAll, runOnboardingLoad]);

  const notifySuccess = (msg) => {
    setSuccessMessage(msg);
    if (successTimerRef.current) clearTimeout(successTimerRef.current);
    successTimerRef.current = setTimeout(() => setSuccessMessage(''), 4000);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setProfileFieldErrors({});
    const validation = validateOnboardingTaxCode({
      taxCode: profileForm.tax_code,
      taxCodeMasked: profileForm.tax_code_masked,
      isEditingTaxCode,
    });
    if (!validation.ok) {
      setProfileFieldErrors({ tax_code: validation.error });
      setErrorMessage(validation.error);
      return;
    }

    const hasSavedTaxCode = Boolean(profileForm.tax_code_masked);
    const shouldSkipSave =
      !validation.taxCodeToSend &&
      hasSavedTaxCode &&
      Boolean(stepStatuses.PROFILE) &&
      isProfileUnchanged(profileForm, savedProfileSnapshot);

    if (shouldSkipSave) {
      notifySuccess('Giữ nguyên thông tin hồ sơ gian hàng đã lưu.');
      setCurrentStep('KYC');
      return;
    }

    const nextProfileSnapshot = {
      name: profileForm.name.trim(),
      business_name: profileForm.business_name.trim(),
      description: profileForm.description,
    };

    setSaving(true);
    try {
      const payload = {
        ...nextProfileSnapshot,
        ...(validation.taxCodeToSend ? { tax_code: validation.taxCodeToSend } : {}),
      };
      const res = await updateOnboardingProfile(payload);
      const nextMasked =
        res?.tax_code_masked ||
        (validation.taxCodeToSend ? maskTaxCode(validation.taxCodeToSend) : profileForm.tax_code_masked);

      setProfileForm((prev) => ({
        ...prev,
        ...nextProfileSnapshot,
        tax_code: '',
        tax_code_masked: nextMasked,
      }));
      setSavedProfileSnapshot(nextProfileSnapshot);
      setIsEditingTaxCode(false);
      setStepStatuses((prev) => ({ ...prev, PROFILE: true }));
      notifySuccess('Đã lưu thông tin hồ sơ gian hàng.');
      setCurrentStep('KYC');
    } catch (err) {
      if (!isCancellation(err)) {
        const fieldErrs = getFieldErrors(err);
        if (Object.keys(fieldErrs).length > 0) {
          setProfileFieldErrors(fieldErrs);
          if (fieldErrs.tax_code && hasSavedTaxCode) {
            setIsEditingTaxCode(true);
          }
        }
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi lưu hồ sơ gian hàng.'));
      }
    } finally {
      setSaving(false);
    }
  };

  // Step 2: Upload KYC doc simulation with presign & complete
  const handleUploadKycDoc = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setErrorMessage('Tệp vượt quá kích thước cho phép (tối đa 10MB). Vui lòng chọn tệp khác.');
      e.target.value = '';
      return;
    }

    const actionEpoch = sessionEpochRef.current;
    const actionUserId = getCurrentSellerUserId();
    const isActionCurrent = () =>
      isMountedRef.current &&
      actionEpoch === sessionEpochRef.current &&
      actionUserId === getCurrentSellerUserId();

    setUploadingDoc(true);
    setErrorMessage('');
    try {
      const docs = await uploadKycDocumentFile(file, newDocType, {
        isCurrent: isActionCurrent,
      });
      if (!isActionCurrent()) return;
      setKycDocs(docs);
      notifySuccess('Tải lên tài liệu KYC thành công!');
    } catch (err) {
      if (!isActionCurrent() || isCancellation(err)) return;
      console.error('Lỗi upload KYC:', err);
      setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi tải tài liệu lên.'));
    } finally {
      if (isMountedRef.current) {
        setUploadingDoc(false);
      }
      e.target.value = '';
    }
  };

  // Step 2: Xóa tài liệu đã tải lên (qua ConfirmDialog)
  const { toast } = useToast();
  const handleConfirmDeleteKycDoc = async () => {
    if (!pendingDeleteDocId || saving) return;
    const actionEpoch = sessionEpochRef.current;
    const actionUserId = getCurrentSellerUserId();
    const isActionCurrent = () =>
      isMountedRef.current &&
      actionEpoch === sessionEpochRef.current &&
      actionUserId === getCurrentSellerUserId();

    setSaving(true);
    setErrorMessage('');
    try {
      const docs = await deleteAndRefreshKycDocuments(pendingDeleteDocId, {
        isCurrent: isActionCurrent,
      });
      if (!isActionCurrent()) return;
      setKycDocs(docs);
      setPendingDeleteDocId(null);
      notifySuccess('Đã xóa tài liệu pháp lý.');
    } catch (err) {
      if (!isActionCurrent() || isCancellation(err)) return;
      toast.error(getSafeErrorMessage(err, 'Lỗi khi xóa tài liệu.'));
    } finally {
      if (isMountedRef.current) {
        setSaving(false);
      }
    }
  };

  // Step 2: Chuyển sang Bước 3
  const handleContinueToWarehouse = () => {
    if (!isKycComplete) {
      setErrorMessage('Vui lòng tải lên Giấy chứng nhận ĐKKD / Hộ kinh doanh trước khi chuyển sang Bước 3.');
      return;
    }
    setStepStatuses((prev) => ({ ...prev, KYC: true }));
    notifySuccess('Đã xác nhận tài liệu KYC hợp lệ!');
    setCurrentStep('WAREHOUSE');
  };

  // Step 3: Submit Warehouse
  const handleSaveWarehouse = async (e) => {
    e.preventDefault();
    setErrorMessage('');

    if (!warehouseForm.warehouse_name || warehouseForm.warehouse_name.trim().length < 2) {
      setErrorMessage('Vui lòng nhập Tên kho lấy hàng (tối thiểu 2 ký tự).');
      return;
    }
    if (!warehouseForm.contact_name || warehouseForm.contact_name.trim().length < 2) {
      setErrorMessage('Vui lòng nhập Tên người phụ trách kho.');
      return;
    }
    if (!warehouseForm.contact_phone || !isValidVietnamesePhone(warehouseForm.contact_phone)) {
      setErrorMessage(VN_PHONE_ERROR_MESSAGE);
      return;
    }
    if (!warehouseForm.province) {
      setErrorMessage('Vui lòng chọn Tỉnh / Thành phố cho kho lấy hàng.');
      return;
    }
    if (!warehouseForm.ward) {
      setErrorMessage('Vui lòng chọn Phường / Xã cho kho lấy hàng.');
      return;
    }
    if (!warehouseForm.line1 || warehouseForm.line1.trim().length < 4) {
      setErrorMessage('Vui lòng nhập Địa chỉ chi tiết cụ thể (số nhà, tên đường, tòa nhà...).');
      return;
    }

    setSaving(true);
    try {
      await updateOnboardingWarehouse({
        warehouse_name: warehouseForm.warehouse_name.trim(),
        contact_name: warehouseForm.contact_name.trim(),
        contact_phone: warehouseForm.contact_phone.trim(),
        address: {
          line1: warehouseForm.line1.trim(),
          line2: warehouseForm.line2?.trim() || '',
          ward: warehouseForm.ward,
          district: warehouseForm.district || '',
          province: warehouseForm.province,
          postal_code: warehouseForm.postal_code || '700000',
        },
        carrier_preferences: warehouseForm.carrier_preferences,
        cod_enabled: warehouseForm.cod_enabled,
      });
      setStepStatuses((prev) => ({ ...prev, WAREHOUSE: true }));
      notifySuccess('Đã cập nhật địa chỉ kho hàng thành công!');
      setCurrentStep('BANK');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi lưu kho hàng.'));
      }
    } finally {
      setSaving(false);
    }
  };

  // Step 4: Submit Bank
  const handleSaveBank = async (e) => {
    e.preventDefault();
    const cleanAcc = String(bankForm.account_number || '').replace(/\D/g, '');
    if (cleanAcc.length < 8 || cleanAcc.length > 20) {
      setErrorMessage('Số tài khoản ngân hàng phải gồm 8 đến 20 chữ số.');
      return;
    }
    if (!bankForm.account_name || bankForm.account_name.trim().length < 2) {
      setErrorMessage('Vui lòng nhập đầy đủ tên chủ tài khoản ngân hàng.');
      return;
    }
    if (!bankForm.confirm_account_name) {
      setErrorMessage('Vui lòng xác nhận tên chủ tài khoản khớp với thông tin ngân hàng.');
      return;
    }
    setSaving(true);
    setErrorMessage('');
    try {
      const selectedBank = bankCatalog.find((b) => b.code === bankForm.bank_code);
      const res = await updateOnboardingBank({
        bank_code: bankForm.bank_code,
        bank_name: selectedBank ? selectedBank.name : bankForm.bank_name,
        account_name: bankForm.account_name.trim(),
        account_number: cleanAcc,
        confirm_account_name: Boolean(bankForm.confirm_account_name),
      });
      setStepStatuses((prev) => ({ ...prev, BANK: true }));
      setBankSummary({
        bank_code: bankForm.bank_code,
        bank_name: selectedBank ? selectedBank.name : bankForm.bank_name,
        account_name: bankForm.account_name.trim().toUpperCase(),
        account_number_masked: res.masked_account || res.account_number_masked,
        verified: res.verified ?? true,
      });
      notifySuccess('Đã liên kết tài khoản ngân hàng nhận tiền!');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi liên kết ngân hàng.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitKyc = async () => {
    const profileReady =
      Boolean(stepStatuses.PROFILE) ||
      Boolean(profileForm.name && (profileForm.tax_code || profileForm.tax_code_masked));
    const kycReady = Boolean(stepStatuses.KYC) || isKycComplete;
    const warehouseReady =
      Boolean(stepStatuses.WAREHOUSE) ||
      Boolean(
        warehouseForm.warehouse_name &&
          warehouseForm.contact_name &&
          warehouseForm.contact_phone &&
          warehouseForm.province &&
          warehouseForm.ward &&
          warehouseForm.line1
      );
    const bankReady =
      Boolean(stepStatuses.BANK) ||
      Boolean((bankForm.account_number || bankSummary) && bankForm.account_name);

    if (!profileReady) {
      setErrorMessage('Thông tin gian hàng chưa đầy đủ. Vui lòng hoàn thiện Bước 1.');
      setCurrentStep('PROFILE');
      return;
    }
    if (!kycReady) {
      setErrorMessage('Chưa có tài liệu pháp lý hợp lệ. Vui lòng tải lên Giấy chứng nhận ĐKKD ở Bước 2.');
      setCurrentStep('KYC');
      return;
    }
    if (!warehouseReady) {
      setErrorMessage('Thông tin kho lấy hàng chưa đầy đủ. Vui lòng kiểm tra lại Bước 3.');
      setCurrentStep('WAREHOUSE');
      return;
    }
    if (!bankReady) {
      setErrorMessage('Tài khoản ngân hàng chưa được hoàn tất. Vui lòng kiểm tra Bước 4.');
      setCurrentStep('BANK');
      return;
    }

    setSaving(true);
    setErrorMessage('');
    try {
      await submitKyc();
      setKycStatus('PENDING');
      setRejectReason('');
      setBlockers([]);
      setStepStatuses({ PROFILE: true, KYC: true, WAREHOUSE: true, BANK: true });
      notifySuccess('Toàn bộ hồ sơ gian hàng đã được gửi thành công để xét duyệt.');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi nộp hồ sơ thẩm định.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const stepsList = [
    { key: 'PROFILE', number: 1, label: 'Hồ sơ gian hàng', desc: 'Tên, mã số thuế & mô tả' },
    { key: 'KYC', number: 2, label: 'Giấy tờ pháp lý', desc: 'Giấy phép ĐKKD / Hộ KD' },
    { key: 'WAREHOUSE', number: 3, label: 'Kho lấy hàng', desc: 'Địa chỉ nhận & trả hàng' },
    { key: 'BANK', number: 4, label: 'Tài khoản nhận tiền', desc: 'Ngân hàng đối soát' },
  ];

  if (loading) {
    return (
      <div className="py-24 text-center">
        <div className="inline-block w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-[13px] font-semibold text-slate-500">Đang tải thông tin hồ sơ...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="bg-white rounded-xl border border-rose-200 p-10 text-center space-y-3 max-w-lg mx-auto my-12">
        <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
        <p className="text-[15px] font-bold text-slate-900">Không thể tải hồ sơ gian hàng</p>
        <p className="text-[13px] text-slate-600">{loadError}</p>
        <Button variant="primary" size="sm" onClick={loadAll}>
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
          Thử lại
        </Button>
      </div>
    );
  }

  const kycBadge = KYC_BADGE_MAP[kycStatus] || KYC_BADGE_MAP.DRAFT;

  return (
    <div className="space-y-6">
      {/* Realtime Notification Banner (AUD-04) */}
      {realtimeNotification && (
        <div
          className={`p-4 rounded-xl border flex items-start justify-between gap-4 animate-in slide-in-from-top duration-300 shadow-sm ${
            realtimeNotification.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : realtimeNotification.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex gap-3 items-start">
            <div className="mt-0.5 shrink-0">
              {realtimeNotification.type === 'success' ? (
                <PartyPopper className="w-5 h-5 text-emerald-600" aria-hidden="true" />
              ) : realtimeNotification.type === 'error' ? (
                <AlertTriangle className="w-5 h-5 text-rose-600" aria-hidden="true" />
              ) : (
                <ClipboardList className="w-5 h-5 text-amber-600" aria-hidden="true" />
              )}
            </div>
            <div>
              <h4 className="font-bold text-[14px] m-0">{realtimeNotification.title}</h4>
              <p className="text-[13px] mt-0.5 opacity-90">{realtimeNotification.message}</p>
            </div>
          </div>
          <button
            onClick={dismissNotification}
            className="text-slate-400 hover:text-slate-600 cursor-pointer p-1"
            aria-label="Đóng thông báo"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded border ${kycBadge.cls}`}>
              Hồ sơ: {kycBadge.label}
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
              Gian hàng: {SHOP_STATUS_MAP[shopStatus] || 'Đang thiết lập'}
            </span>
          </div>
          <h1 className="text-[24px] font-extrabold text-slate-900 tracking-tight">
            Thiết lập gian hàng & Hồ sơ pháp lý
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Hoàn thiện 4 bước bên dưới để kích hoạt gian hàng và bắt đầu kinh doanh.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {successMessage && (
            <span className="text-[12px] text-emerald-700 font-semibold bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
              {successMessage}
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsPolicyOpen(true)}
            className="px-3.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-[#4F46E5] border border-indigo-200 rounded-lg font-semibold text-[12px] transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-4 h-4" aria-hidden="true" />
            <span>Quy chế người bán</span>
          </button>
          <Link
            to={`${basePath}/`}
            className="px-4 py-2 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg font-semibold text-[12px] transition-colors no-underline"
          >
            Về Tổng quan
          </Link>
        </div>
      </div>

      {errorMessage && (
        <AlertBanner
          variant="error"
          message={errorMessage}
          onDismiss={() => setErrorMessage('')}
        />
      )}

      {/* Stepper Header (4 Steps) */}
      <OnboardingStepper
        stepsList={stepsList}
        stepStatuses={stepStatuses}
        currentStep={currentStep}
        onSelectStep={setCurrentStep}
      />

      {/* Cảnh báo khi bị từ chối hoặc cần bổ sung thông tin */}
      <OnboardingAlerts
        kycStatus={kycStatus}
        rejectReason={rejectReason}
        blockers={blockers}
      />

      {/* STEP CONTENT PANELS */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8 shadow-sm">
        <Suspense fallback={<div className="py-12 text-center text-slate-400 text-sm">Đang tải biểu mẫu...</div>}>
          {currentStep === 'PROFILE' && (
            <ProfileStep
              profileForm={profileForm}
              setProfileForm={setProfileForm}
              onSaveProfile={handleSaveProfile}
              saving={saving}
              fieldErrors={profileFieldErrors}
              isEditingTaxCode={isEditingTaxCode}
              onStartEditTaxCode={() => {
                setErrorMessage('');
                setProfileFieldErrors((prev) => ({ ...prev, tax_code: undefined }));
                setProfileForm((prev) => ({ ...prev, tax_code: '' }));
                setIsEditingTaxCode(true);
              }}
              onCancelEditTaxCode={() => {
                setErrorMessage('');
                setProfileFieldErrors((prev) => ({ ...prev, tax_code: undefined }));
                setProfileForm((prev) => ({ ...prev, tax_code: '' }));
                setIsEditingTaxCode(false);
              }}
            />
          )}

          {currentStep === 'KYC' && (
            <KycStep
              kycStatus={kycStatus}
              kycDocs={kycDocs}
              uploadingDoc={uploadingDoc}
              saving={saving}
              hasBusinessReg={hasBusinessReg}
              isKycComplete={isKycComplete}
              onUploadKycDoc={handleUploadKycDoc}
              onDeleteKycDoc={(docId) => setPendingDeleteDocId(docId)}
              onBackToProfile={() => setCurrentStep('PROFILE')}
              onContinueToWarehouse={handleContinueToWarehouse}
            />
          )}

          {currentStep === 'WAREHOUSE' && (
            <WarehouseStep
              warehouseForm={warehouseForm}
              setWarehouseForm={setWarehouseForm}
              selectedProvinceCode={selectedProvinceCode}
              setSelectedProvinceCode={setSelectedProvinceCode}
              selectedWardCode={selectedWardCode}
              setSelectedWardCode={setSelectedWardCode}
              wards={wards}
              setWards={setWards}
              saving={saving}
              onSaveWarehouse={handleSaveWarehouse}
              onBackToKyc={() => setCurrentStep('KYC')}
            />
          )}

          {currentStep === 'BANK' && (
            <BankStep
              bankForm={bankForm}
              setBankForm={setBankForm}
              bankSummary={bankSummary}
              saving={saving}
              kycStatus={kycStatus}
              profileForm={profileForm}
              isKycComplete={isKycComplete}
              warehouseForm={warehouseForm}
              onSaveBank={handleSaveBank}
              onBackToWarehouse={() => setCurrentStep('WAREHOUSE')}
              onSubmitKyc={handleSubmitKyc}
            />
          )}
        </Suspense>
      </div>

      {/* Modal Toàn văn Quy chế hoạt động Người Bán */}
      <SellerPolicyModal
        isOpen={isPolicyOpen}
        onClose={() => setIsPolicyOpen(false)}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDeleteDocId)}
        onClose={() => !saving && setPendingDeleteDocId(null)}
        onConfirm={handleConfirmDeleteKycDoc}
        title="Xóa tài liệu pháp lý"
        description="Bạn có chắc chắn muốn xóa tệp tài liệu này để tải lên tệp mới không?"
        confirmText="Xóa tài liệu"
        tone="danger"
        loading={saving}
      />
    </div>
  );
}
