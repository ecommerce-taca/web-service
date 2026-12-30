import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ClipboardList, X, AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@taca/ui-components';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import {
  getShopProfile,
  updateShopProfile,
  updateOnboardingWarehouse,
  updateOnboardingBank,
  getShopFollowersCount,
  getAvailableBankCatalog,
} from '../../../services/seller-shop.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  formatPhoneDisplay,
  isValidVietnamesePhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../../../../../../shared/utils/phone';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

import SettingsSidebarNav from '../components/SettingsSidebarNav';
import ShopInfoTab from '../components/tabs/ShopInfoTab';
import WarehouseTab from '../components/tabs/WarehouseTab';
import PaymentTab from '../components/tabs/PaymentTab';
import NotificationSettingsTab from '../components/tabs/NotificationSettingsTab';

const KYC_LABELS = {
  APPROVED: { label: 'Đã duyệt', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  PENDING: { label: 'Chờ duyệt', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  NEEDS_INFO: { label: 'Cần bổ sung', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  REJECTED: { label: 'Cần chỉnh sửa', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  DRAFT: { label: 'Đang thiết lập', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const SUB_TABS = [
  { id: 'info', label: 'Hồ sơ gian hàng' },
  { id: 'warehouse', label: 'Kho lấy hàng & Vận chuyển' },
  { id: 'payment', label: 'Tài khoản ngân hàng' },
  { id: 'notifications', label: 'Cài đặt thông báo' },
];

export default function SettingsPage() {
  const location = useLocation();
  const isShell = location.pathname.startsWith('/seller');
  const basePath = isShell ? '/seller' : '';

  const [activeSubTab, setActiveSubTab] = useState('info');
  const [pendingTab, setPendingTab] = useState(null);
  const [isDirty, setIsDirty] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotification, setSavedNotification] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const toastTimerRef = useRef(null);

  // Shop Profile State
  const [shopId, setShopId] = useState('');
  const [shopName, setShopName] = useState('');
  const [slug, setSlug] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [taxCodeMasked, setTaxCodeMasked] = useState('');
  const [desc, setDesc] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [kycStatus, setKycStatus] = useState('DRAFT');
  const [followerCount, setFollowerCount] = useState(null);

  // Warehouse & Shipping State
  const [warehouseName, setWarehouseName] = useState('');
  const [warehouseContact, setWarehouseContact] = useState('');
  const [warehousePhone, setWarehousePhone] = useState('');
  const [warehouseAddressLine1, setWarehouseAddressLine1] = useState('');
  const [warehouseAddressLine2, setWarehouseAddressLine2] = useState('');
  const [warehouseWard, setWarehouseWard] = useState('');
  const [warehouseDistrict, setWarehouseDistrict] = useState('');
  const [warehouseProvince, setWarehouseProvince] = useState('');
  const [warehousePostalCode, setWarehousePostalCode] = useState('700000');
  const [carrierPreferences, setCarrierPreferences] = useState(['GHTK', 'GHN', 'SPX']);
  const [codEnabled, setCodEnabled] = useState(true);

  // Bank State
  const bankCatalog = getAvailableBankCatalog();
  const defaultBank = bankCatalog[0] || {
    code: 'NCB',
    name: 'Ngân hàng Quốc Dân (NCB - VNPAY Sandbox)',
  };
  const isPostApprovalReadOnly = !isMockMode() && kycStatus === 'APPROVED';
  const [bankSummary, setBankSummary] = useState(null);
  const [bankForm, setBankForm] = useState({
    bank_code: defaultBank.code,
    bank_name: defaultBank.name,
    account_name: '',
    account_number: '',
    confirm_account_name: true,
  });

  const applyShopData = useCallback(
    (data) => {
      if (!data) return;
      setShopId(data.id || '');
      setShopName(data.name || '');
      setSlug(data.slug || '');
      setBusinessName(data.business_name || '');
      setTaxCodeMasked(data.tax_code_masked || data.tax_code || '');
      setDesc(data.description || '');
      setLogoUrl(data.logo_url || '');
      setKycStatus(data.kyc_status || 'DRAFT');

      if (data.warehouse_summary) {
        const ws = data.warehouse_summary;
        setWarehouseName(ws.warehouse_name || '');
        setWarehouseContact(ws.contact_name || '');
        setWarehousePhone(formatPhoneDisplay(ws.contact_phone || ''));
        setWarehouseAddressLine1(ws.line1 || '');
        setWarehouseAddressLine2(ws.line2 || '');
        setWarehouseWard(ws.ward || '');
        setWarehouseDistrict(ws.district || '');
        setWarehouseProvince(ws.province || '');
        setWarehousePostalCode(ws.postal_code || '700000');
        setCarrierPreferences(ws.carrier_preferences || ['GHTK', 'GHN', 'SPX']);
        setCodEnabled(ws.cod_enabled !== false);
      }

      if (data.bank_summary) {
        setBankSummary(data.bank_summary);
        setBankForm((prev) => ({
          ...prev,
          bank_code: data.bank_summary.bank_code || defaultBank.code,
          bank_name: data.bank_summary.bank_name || defaultBank.name,
          account_name: data.bank_summary.account_name || '',
        }));
      } else {
        setBankSummary(null);
      }
      setIsDirty(false);
    },
    [defaultBank.code, defaultBank.name]
  );

  const loadShopProfile = useCallback(() => {
    setLoading(true);
    setLoadError('');
    return getShopProfile()
      .then((data) => {
        applyShopData(data);
        if (data?.id) {
          getShopFollowersCount(data.id)
            .then((res) => {
              const count = res?.follower_count ?? res?.count;
              if (typeof count === 'number') setFollowerCount(count);
            })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (isCancellation(err)) return;
        setLoadError(getSafeErrorMessage(err, 'Không thể tải cấu hình gian hàng.'));
      })
      .finally(() => {
        setLoading(false);
      });
  }, [applyShopData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadShopProfile();
    }, 0);
    return () => {
      clearTimeout(timer);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [loadShopProfile]);

  const notifySuccess = (msg) => {
    setSavedNotification(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setSavedNotification(''), 4000);
  };

  const handleSelectTab = (tabId) => {
    if (tabId === activeSubTab) return;
    if (isDirty) {
      setPendingTab(tabId);
      return;
    }
    setErrorMessage('');
    setActiveSubTab(tabId);
  };

  const handleSaveInfo = async (e) => {
    e.preventDefault();
    if (!shopName.trim()) {
      setErrorMessage('Tên gian hàng không được để trống.');
      return;
    }
    setSaving(true);
    setErrorMessage('');
    try {
      const payload = {
        name: shopName.trim(),
        description: desc,
      };
      // BE UpdateSellerShopService hiện từ chối mọi logo_object_key khác rỗng (400 PROFILE_INVALID) ở Live mode
      if (isMockMode()) {
        const trimmedLogo = logoUrl.trim();
        if (trimmedLogo && !/^https?:\/\//i.test(trimmedLogo)) {
          payload.logo_object_key = trimmedLogo;
        }
      }
      const res = await updateShopProfile(payload);
      if (res?.name) setShopName(res.name);
      setIsDirty(false);
      notifySuccess('Đã lưu hồ sơ gian hàng.');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi lưu thông tin cửa hàng.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWarehouse = async (e) => {
    e.preventDefault();
    if (isPostApprovalReadOnly) return;
    setErrorMessage('');

    if (!warehouseName.trim() || warehouseName.trim().length < 2) {
      setErrorMessage('Vui lòng nhập Tên kho lấy hàng (tối thiểu 2 ký tự).');
      return;
    }
    if (!warehouseContact.trim() || warehouseContact.trim().length < 2) {
      setErrorMessage('Vui lòng nhập Người phụ trách kho.');
      return;
    }
    if (!warehousePhone.trim() || !isValidVietnamesePhone(warehousePhone)) {
      setErrorMessage(VN_PHONE_ERROR_MESSAGE);
      return;
    }
    if (!warehouseProvince || !warehouseWard || warehouseAddressLine1.trim().length < 4) {
      setErrorMessage('Vui lòng chọn đầy đủ Tỉnh/Thành, Phường/Xã và nhập địa chỉ chi tiết.');
      return;
    }

    setSaving(true);
    try {
      await updateOnboardingWarehouse({
        warehouse_name: warehouseName.trim(),
        contact_name: warehouseContact.trim(),
        contact_phone: warehousePhone.trim(),
        address: {
          line1: warehouseAddressLine1.trim(),
          line2: warehouseAddressLine2.trim(),
          ward: warehouseWard,
          district: warehouseDistrict || '',
          province: warehouseProvince,
          postal_code: warehousePostalCode || '700000',
        },
        carrier_preferences: carrierPreferences,
        cod_enabled: codEnabled,
      });
      setIsDirty(false);
      notifySuccess('Đã lưu cấu hình kho lấy hàng và vận chuyển.');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi lưu cấu hình kho.'));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBank = async (e) => {
    e.preventDefault();
    if (isPostApprovalReadOnly) return;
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
      setErrorMessage('Vui lòng xác nhận tên chủ tài khoản trùng khớp chủ gian hàng.');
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
      setBankSummary({
        bank_code: bankForm.bank_code,
        bank_name: selectedBank ? selectedBank.name : bankForm.bank_name,
        account_name: bankForm.account_name.trim().toUpperCase(),
        account_number_masked: res.masked_account || res.account_number_masked,
        verified: res.verified ?? true,
      });
      setBankForm((prev) => ({ ...prev, account_number: '' }));
      setIsDirty(false);
      notifySuccess('Đã cập nhật tài khoản ngân hàng nhận tiền.');
    } catch (err) {
      if (!isCancellation(err)) {
        setErrorMessage(getSafeErrorMessage(err, 'Lỗi khi lưu tài khoản ngân hàng.'));
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="py-24 text-center">
        <div className="inline-block w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mb-3" />
        <p className="text-[13px] font-semibold text-slate-500">Đang tải cấu hình gian hàng...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="bg-white rounded-xl border border-rose-200 p-10 text-center space-y-3 max-w-lg mx-auto my-12">
        <AlertTriangle className="w-8 h-8 text-rose-500 mx-auto" aria-hidden="true" />
        <p className="text-[15px] font-bold text-slate-900">Không thể tải cài đặt gian hàng</p>
        <p className="text-[13px] text-slate-600">{loadError}</p>
        <Button variant="primary" size="sm" onClick={loadShopProfile}>
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" aria-hidden="true" />
          Thử lại
        </Button>
      </div>
    );
  }

  const kycBadge = KYC_LABELS[kycStatus] || KYC_LABELS.DRAFT;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded border ${kycBadge.cls}`}>
              Hồ sơ pháp lý: {kycBadge.label}
            </span>
          </div>
          <h1 className="text-[24px] font-extrabold text-slate-900 tracking-tight">
            Cài đặt gian hàng
          </h1>
          <p className="text-[13px] text-slate-500 mt-1">
            Cập nhật thông tin hiển thị, địa chỉ kho lấy hàng, tùy chọn vận chuyển và tài khoản ngân hàng.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {savedNotification && (
            <span className="text-[12px] text-emerald-700 font-semibold bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-200">
              {savedNotification}
            </span>
          )}
          <Link
            to={`${basePath}/onboarding`}
            className="px-4 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg font-semibold text-[12px] transition-colors inline-flex items-center gap-1.5 no-underline"
          >
            <ClipboardList className="w-4 h-4 text-[#4F46E5]" aria-hidden="true" />
            <span>Hồ sơ pháp lý & KYC</span>
          </Link>
        </div>
      </div>

      {errorMessage && (
        <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-[13px] text-rose-700 flex items-center justify-between">
          <span>{errorMessage}</span>
          <button
            type="button"
            onClick={() => setErrorMessage('')}
            aria-label="Đóng thông báo lỗi"
            className="text-rose-500 hover:text-rose-700 p-1 cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Main Settings Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <SettingsSidebarNav
          subTabs={SUB_TABS}
          activeSubTab={activeSubTab}
          onSelectTab={handleSelectTab}
        />

        <div className="lg:col-span-9 bg-white rounded-xl border border-slate-200 p-6 sm:p-8 shadow-sm">
          {activeSubTab === 'info' && (
            <ShopInfoTab
              shopId={shopId}
              shopName={shopName}
              setShopName={(val) => {
                setShopName(val);
                setIsDirty(true);
              }}
              slug={slug}
              businessName={businessName}
              taxCodeMasked={taxCodeMasked}
              desc={desc}
              setDesc={(val) => {
                setDesc(val);
                setIsDirty(true);
              }}
              logoUrl={logoUrl}
              setLogoUrl={(val) => {
                setLogoUrl(val);
                setIsDirty(true);
              }}
              logoEditable={isMockMode()}
              followerCount={followerCount}
              saving={saving}
              onSaveInfo={handleSaveInfo}
            />
          )}

          {activeSubTab === 'warehouse' && (
            <WarehouseTab
              warehouseName={warehouseName}
              setWarehouseName={(val) => {
                setWarehouseName(val);
                setIsDirty(true);
              }}
              warehouseContact={warehouseContact}
              setWarehouseContact={(val) => {
                setWarehouseContact(val);
                setIsDirty(true);
              }}
              warehousePhone={warehousePhone}
              setWarehousePhone={(val) => {
                setWarehousePhone(val);
                setIsDirty(true);
              }}
              warehouseProvince={warehouseProvince}
              setWarehouseProvince={(val) => {
                setWarehouseProvince(val);
                setIsDirty(true);
              }}
              warehouseDistrict={warehouseDistrict}
              setWarehouseDistrict={(val) => {
                setWarehouseDistrict(val);
                setIsDirty(true);
              }}
              warehouseWard={warehouseWard}
              setWarehouseWard={(val) => {
                setWarehouseWard(val);
                setIsDirty(true);
              }}
              warehousePostalCode={warehousePostalCode}
              setWarehousePostalCode={(val) => {
                setWarehousePostalCode(val);
                setIsDirty(true);
              }}
              warehouseAddressLine1={warehouseAddressLine1}
              setWarehouseAddressLine1={(val) => {
                setWarehouseAddressLine1(val);
                setIsDirty(true);
              }}
              codEnabled={codEnabled}
              setCodEnabled={(val) => {
                setCodEnabled(val);
                setIsDirty(true);
              }}
              carrierPreferences={carrierPreferences}
              setCarrierPreferences={(val) => {
                setCarrierPreferences(val);
                setIsDirty(true);
              }}
              saving={saving}
              readOnly={isPostApprovalReadOnly}
              onSaveWarehouse={handleSaveWarehouse}
            />
          )}

          {activeSubTab === 'payment' && (
            <PaymentTab
              bankSummary={bankSummary}
              bankForm={bankForm}
              setBankForm={(val) => {
                setBankForm(val);
                setIsDirty(true);
              }}
              saving={saving}
              readOnly={isPostApprovalReadOnly}
              onSaveBank={handleSaveBank}
            />
          )}

          {activeSubTab === 'notifications' && <NotificationSettingsTab />}
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pendingTab)}
        onClose={() => setPendingTab(null)}
        onConfirm={() => {
          const next = pendingTab;
          setPendingTab(null);
          setIsDirty(false);
          setErrorMessage('');
          if (next) setActiveSubTab(next);
        }}
        title="Thay đổi chưa được lưu"
        description="Bạn có thay đổi chưa lưu trong mục này. Nếu chuyển mục khác, các chỉnh sửa chưa lưu sẽ bị bỏ qua."
        confirmText="Bỏ thay đổi & chuyển mục"
        cancelText="Ở lại chỉnh sửa"
        tone="warning"
      />
    </div>
  );
}
