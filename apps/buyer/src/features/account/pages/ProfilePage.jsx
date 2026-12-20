import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { ChevronDown } from 'lucide-react';
import { Button, ConfirmDialog, Input, useToast } from '@taca/ui-components';
import AddressCard from '../components/AddressCard';
import NotificationPreferencesSection from '../components/NotificationPreferencesSection';
import { useAuth } from '../../auth/hooks/useAuth';
import { authApi } from '../../auth/services/auth.api';
import PhoneVerificationModal from '../../auth/components/PhoneVerificationModal';
import { addressApi } from '../services/address.api';
import { getAuthErrorMessage } from '../../auth/utils/authError';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { formatPhoneDisplay, toBackendPhone, isValidVietnamesePhone } from '../../../../../../shared/utils/phone';
import PropTypes from 'prop-types';

const AddressFormModal = lazy(() => import('../components/AddressFormModal'));
const ChangePasswordModal = lazy(() => import('../components/ChangePasswordModal'));

const formatAddressSummary = (address) => {
  if (!address) return '';
  if (address.detail_address) return address.detail_address;
  return [
    address.line1,
    address.line2,
    address.ward,
    address.district,
    address.province,
    address.country_code === 'VN' ? 'Việt Nam' : (address.country || 'Việt Nam'),
  ]
    .filter(Boolean)
    .join(', ');
};

const DateInput = ({ value, onChange }) => {
  const [day, setDay] = useState('');
  const [month, setMonth] = useState('');
  const [year, setYear] = useState('');
  const [error, setError] = useState('');

  // Đồng bộ giá trị từ prop value (định dạng YYYY-MM-DD hoặc ISO string)
  useEffect(() => {
    if (value && value !== 'INVALID' && value.includes('-')) {
      const parts = value.split('T')[0].split('-');
      if (parts.length === 3) {
        const parsedYear = String(parseInt(parts[0], 10));
        const parsedMonth = String(parseInt(parts[1], 10));
        const parsedDay = String(parseInt(parts[2], 10));
        setYear(parsedYear);
        setMonth(parsedMonth);
        setDay(parsedDay);
        setError('');
      }
    } else if (!value) {
      setDay('');
      setMonth('');
      setYear('');
      setError('');
    }
  }, [value]);

  const currentYear = new Date().getFullYear();
  const maxYear = currentYear - 14;
  const minYear = currentYear - 120;
  const years = [];
  for (let y = maxYear; y >= minYear; y--) {
    years.push(y);
  }

  // Tính số ngày tối đa theo tháng và năm
  const getMaxDays = (m, y) => {
    if (!m) return 31;
    const yearVal = y ? parseInt(y, 10) : 2024;
    return new Date(yearVal, parseInt(m, 10), 0).getDate();
  };

  const daysCount = getMaxDays(month, year);
  const days = Array.from({ length: daysCount }, (_, i) => i + 1);

  const handleDateChange = (newDay, newMonth, newYear) => {
    let validDay = newDay;
    if (newDay && newMonth) {
      const maxD = getMaxDays(newMonth, newYear);
      if (parseInt(newDay, 10) > maxD) {
        validDay = String(maxD);
        setDay(validDay);
      }
    }

    if (!validDay && !newMonth && !newYear) {
      setError('');
      onChange('');
      return;
    }

    if (!validDay || !newMonth || !newYear) {
      setError('Vui lòng chọn đầy đủ ngày, tháng và năm sinh.');
      onChange('INVALID');
      return;
    }

    const d = parseInt(validDay, 10);
    const m = parseInt(newMonth, 10);
    const y = parseInt(newYear, 10);

    const dob = new Date(y, m - 1, d);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const monthDiff = today.getMonth() - dob.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dob.getDate())) {
      age--;
    }

    if (age < 14 || age > 120) {
      setError('Độ tuổi phải từ 14 đến 120 tuổi.');
      onChange('INVALID');
      return;
    }

    setError('');
    const formatted = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    onChange(formatted);
  };

  const handleDaySelect = (e) => {
    const val = e.target.value;
    setDay(val);
    handleDateChange(val, month, year);
  };

  const handleMonthSelect = (e) => {
    const val = e.target.value;
    setMonth(val);
    handleDateChange(day, val, year);
  };

  const handleYearSelect = (e) => {
    const val = e.target.value;
    setYear(val);
    handleDateChange(day, month, val);
  };

  return (
    <div className="flex flex-col gap-1.5 w-full max-w-[360px]">
      <div className="grid grid-cols-3 gap-2.5 w-full">
        {/* Ngày */}
        <div className="relative">
          <select
            value={day}
            onChange={handleDaySelect}
            className="w-full h-11 px-3 pr-8 border border-taca-border rounded-lg text-[14px] bg-white text-taca-text-main outline-none focus:border-taca-primary focus:ring-1 focus:ring-taca-primary cursor-pointer transition-all appearance-none"
          >
            <option value="">Ngày</option>
            {days.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-gray-400">
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>

        {/* Tháng */}
        <div className="relative">
          <select
            aria-label="Tháng sinh"
            value={month}
            onChange={handleMonthSelect}
            className="w-full h-11 px-3 pr-8 border border-taca-border rounded-lg text-[14px] bg-white text-taca-text-main outline-none focus:border-taca-primary focus:ring-1 focus:ring-taca-primary cursor-pointer transition-all appearance-none"
          >
            <option value="">Tháng</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                Tháng {m}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-gray-400">
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>

        {/* Năm */}
        <div className="relative">
          <select
            aria-label="Năm sinh"
            value={year}
            onChange={handleYearSelect}
            className="w-full h-11 px-3 pr-8 border border-taca-border rounded-lg text-[14px] bg-white text-taca-text-main outline-none focus:border-taca-primary focus:ring-1 focus:ring-taca-primary cursor-pointer transition-all appearance-none"
          >
            <option value="">Năm</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-2.5 text-gray-400">
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          </div>
        </div>
      </div>
      {error && <span className="text-[12px] text-taca-sale font-medium">{error}</span>}
    </div>
  );
};

DateInput.propTypes = {
  value: PropTypes.string,
  onChange: PropTypes.func.isRequired,
};

const ProfilePage = () => {
  const { user, isAuthenticated, updateUser, openAuthModal } = useAuth();
  const { toast } = useToast();
  const canLoadAccount = isAuthenticated || isMockMode();
  const currentUserKey = user?.id || user?.user_id || user?.email || '';
  const prevUserKeyRef = useRef(currentUserKey);
  
  const [formData, setFormData] = useState({
    full_name: '',
    email: '',
    phone: '',
    date_of_birth: ''
  });

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const [googleLinked, setGoogleLinked] = useState(false);

  const [isPhoneModalOpen, setPhoneModalOpen] = useState(false);
  const [isNewPhoneVerified, setIsNewPhoneVerified] = useState(false);
  
  const [addresses, setAddresses] = useState([]);
  const [loadingAddresses, setLoadingAddresses] = useState(false);
  const [addressesError, setAddressesError] = useState('');
  const [profileLoadError, setProfileLoadError] = useState('');
  const [deleteTargetAddress, setDeleteTargetAddress] = useState(null);
  const [deletingAddress, setDeletingAddress] = useState(false);
  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [selectedAddress, setSelectedAddress] = useState(null);

  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);

  const userDisplayPhone = formatPhoneDisplay(user?.phone || '');
  const formDisplayPhone = formatPhoneDisplay(formData.phone || '');
  const isPhoneChanged = Boolean(formDisplayPhone && formDisplayPhone !== userDisplayPhone);
  const needsPhoneVerification = isPhoneChanged && !isNewPhoneVerified;
  const isExistingPhoneUnverified = Boolean(
    formDisplayPhone && !isPhoneChanged && user?.phone_verified === false && !isNewPhoneVerified
  );
  const showVerifyPhoneButton = needsPhoneVerification || isExistingPhoneUnverified;
  const needsVerification = needsPhoneVerification;

  // Lấy dữ liệu profile đầy đủ từ server và đồng bộ vào Context + localStorage
  const fetchProfile = useCallback(async () => {
    if (!canLoadAccount) return;
    setProfileLoadError('');
    try {
      const response = await authApi.getProfile();
      const fetchedUser = response?.data?.user || response?.data?.data || response?.data || response?.user || response;
      if (fetchedUser && typeof fetchedUser === 'object') {
        const dob = fetchedUser.date_of_birth ? String(fetchedUser.date_of_birth).split('T')[0] : '';
        setFormData({
          full_name: fetchedUser.full_name || '',
          email: fetchedUser.email || '',
          phone: formatPhoneDisplay(fetchedUser.phone || ''),
          date_of_birth: dob
        });
        updateUser?.(fetchedUser);
      }
    } catch (err) {
      if (!isCancellation(err)) {
        setProfileLoadError(
          getSafeErrorMessage(err, 'Không thể tải thông tin hồ sơ từ máy chủ. Vui lòng thử lại.')
        );
      }
    }
  }, [canLoadAccount, updateUser]);

  const fetchAddresses = useCallback(async () => {
    if (!canLoadAccount) return;
    setLoadingAddresses(true);
    setAddressesError('');
    try {
      const response = await addressApi.getAddresses();
      setAddresses(response?.data?.data || response?.data || []);
    } catch (err) {
      if (!isCancellation(err)) {
        setAddressesError(
          getSafeErrorMessage(err, 'Không thể tải sổ địa chỉ nhận hàng. Vui lòng thử lại.')
        );
      }
    } finally {
      setLoadingAddresses(false);
    }
  }, [canLoadAccount]);

  // Đồng bộ & cô lập state khi đổi tài khoản (User A -> Guest -> User B)
  useEffect(() => {
    if (!canLoadAccount || !user) {
      prevUserKeyRef.current = '';
      setFormData({ full_name: '', email: '', phone: '', date_of_birth: '' });
      setAddresses([]);
      setIsNewPhoneVerified(false);
      setGoogleLinked(false);
      setMessage('');
      setError('');
      return;
    }

    const userSwitched = prevUserKeyRef.current && prevUserKeyRef.current !== currentUserKey;
    prevUserKeyRef.current = currentUserKey;
    const dob = user.date_of_birth ? String(user.date_of_birth).split('T')[0] : '';

    if (userSwitched) {
      setFormData({
        full_name: user.full_name || '',
        email: user.email || '',
        phone: formatPhoneDisplay(user.phone || ''),
        date_of_birth: dob,
      });
      setAddresses([]);
      setIsNewPhoneVerified(false);
      setGoogleLinked(false);
      setMessage('');
      setError('');
    } else {
      setFormData((prev) => ({
        full_name: prev.full_name || user.full_name || '',
        email: user.email || prev.email || '',
        phone: prev.phone || formatPhoneDisplay(user.phone || ''),
        date_of_birth: prev.date_of_birth || dob,
      }));
    }
  }, [canLoadAccount, user, currentUserKey]);

  // Luôn tải bản cập nhật mới nhất từ backend khi đã đăng nhập hoặc đổi tài khoản
  useEffect(() => {
    if (!canLoadAccount) return;
    fetchProfile();
    fetchAddresses();
  }, [canLoadAccount, currentUserKey, fetchProfile, fetchAddresses]);

  const handleLinkGoogle = async () => {
    if (linkingGoogle) return;
    if (isMockMode()) {
      setLinkingGoogle(true);
      try {
        await authApi.linkGoogleIdentity('mock-link');
        setGoogleLinked(true);
        toast.success('Đã liên kết tài khoản Google thành công.');
      } catch (err) {
        toast.error(getSafeErrorMessage(err, 'Không thể liên kết tài khoản Google.'));
      } finally {
        setLinkingGoogle(false);
      }
      return;
    }

    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
    if (!clientId || typeof window === 'undefined' || !window.google?.accounts?.id) {
      toast.error('Google Sign-In chưa được cấu hình trên môi trường này.');
      return;
    }

    setLinkingGoogle(true);
    try {
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: async (credentialResponse) => {
          const idToken = credentialResponse?.credential;
          if (!idToken) {
            setLinkingGoogle(false);
            toast.error('Không nhận được mã xác thực từ Google.');
            return;
          }
          try {
            await authApi.linkGoogleIdentity(idToken);
            setGoogleLinked(true);
            toast.success('Đã liên kết tài khoản Google thành công.');
          } catch (err) {
            toast.error(getSafeErrorMessage(err, 'Không thể liên kết tài khoản Google.'));
          } finally {
            setLinkingGoogle(false);
          }
        },
        auto_select: false,
      });
      window.google.accounts.id.prompt((notification) => {
        if (
          notification.isNotDisplayed() ||
          notification.isSkippedMoment() ||
          notification.isDismissedMoment()
        ) {
          setLinkingGoogle(false);
          toast.error('Trình duyệt đang tạm ẩn hộp thoại Google. Vui lòng bật pop-up và thử lại.');
        }
      });
    } catch {
      setLinkingGoogle(false);
      toast.error('Không thể khởi tạo liên kết Google lúc này.');
    }
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (name === 'phone') {
      setIsNewPhoneVerified(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    setError('');

    try {
      let finalPhone = formData.phone ? formData.phone.trim() : null;
      if (finalPhone) {
        const cleanPhone = finalPhone.replace(/\s+/g, '');
        if (!isValidVietnamesePhone(cleanPhone)) {
          setError('Số điện thoại không hợp lệ. Vui lòng nhập số điện thoại Việt Nam (10 số, ví dụ: 0901234567).');
          setLoading(false);
          return;
        }
        finalPhone = toBackendPhone(cleanPhone);
      }

      if (formData.date_of_birth === 'INVALID') {
        setError('Ngày sinh chưa đầy đủ hoặc không hợp lệ.');
        setLoading(false);
        return;
      }

      if (formData.date_of_birth) {
        const dob = new Date(formData.date_of_birth);
        if (isNaN(dob.getTime())) {
          setError('Ngày sinh không hợp lệ.');
          setLoading(false);
          return;
        }
        
        const parts = formData.date_of_birth.split('-');
        if (
          dob.getFullYear() !== parseInt(parts[0], 10) ||
          dob.getMonth() + 1 !== parseInt(parts[1], 10) ||
          dob.getDate() !== parseInt(parts[2], 10)
        ) {
          setError('Ngày sinh không tồn tại (ví dụ: ngày 31 tháng 2).');
          setLoading(false);
          return;
        }

        const today = new Date();
        let age = today.getFullYear() - dob.getFullYear();
        const m = today.getMonth() - dob.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
          age--;
        }
        if (age < 14 || age > 120) {
          setError('Độ tuổi phải từ 14 đến 120 tuổi.');
          setLoading(false);
          return;
        }
      }

      // Theo quy ước Section 2.14 auth-user.md:
      // PUT /users/me chỉ gửi full_name, phone, date_of_birth
      const payload = {
        full_name: formData.full_name.trim(),
        date_of_birth: formData.date_of_birth && formData.date_of_birth !== 'INVALID' ? formData.date_of_birth : null,
        phone: finalPhone
      };

      await authApi.updateProfile(payload);
      setMessage('Cập nhật hồ sơ thành công.');
      await fetchProfile(); // Làm mới dữ liệu và đồng bộ vào Context / localStorage
    } catch (err) {
      setError(getAuthErrorMessage(err, 'profile'));
    } finally {
      setLoading(false);
    }
  };

  const handlePhoneVerificationSuccess = () => {
    setMessage('Xác thực số điện thoại thành công! Hãy bấm Lưu thay đổi để hoàn tất.');
    setIsNewPhoneVerified(true);
  };

  const handleAddAddress = () => {
    setSelectedAddress(null);
    setIsAddressModalOpen(true);
  };

  const handleEditAddress = (address) => {
    setSelectedAddress(address);
    setIsAddressModalOpen(true);
  };

  const handleDeleteAddress = (address) => {
    setDeleteTargetAddress(address);
  };

  const handleConfirmDeleteAddress = async () => {
    if (!deleteTargetAddress || deletingAddress) return;
    setDeletingAddress(true);
    try {
      await addressApi.deleteAddress(deleteTargetAddress.id);
      setAddresses((prev) => prev.filter((item) => item.id !== deleteTargetAddress.id));
      setDeleteTargetAddress(null);
      toast.success('Đã xóa địa chỉ giao hàng.');
      fetchAddresses();
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(getSafeErrorMessage(err, 'Không thể xóa địa chỉ. Vui lòng thử lại.'));
      }
    } finally {
      setDeletingAddress(false);
    }
  };

  if (!canLoadAccount) {
    return (
      <div className="p-8 text-center">
        <h1 className="text-[18px] font-bold text-taca-text-main mb-2">Vui lòng đăng nhập</h1>
        <p className="text-[14px] text-taca-text-muted mb-5">
          Đăng nhập tài khoản Taca để xem và quản lý hồ sơ, sổ địa chỉ cũng như bảo mật tài khoản.
        </p>
        <Button type="button" onClick={() => openAuthModal()}>
          Đăng nhập ngay
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full">
      <div className="p-4 sm:p-6 md:p-8 flex-1">
        <h1 className="text-[18px] sm:text-[20px] font-bold text-taca-text-main mb-6">Hồ sơ & địa chỉ</h1>
        
        {/* Profile Info Section */}
        <section className="mb-10">
          <h2 className="text-[15px] sm:text-[16px] font-bold text-taca-text-main mb-6">Thông tin tài khoản</h2>
          
          {message && (
            <div className="bg-green-50 text-green-600 p-3 text-[14px] rounded-lg font-medium border border-green-200 mb-6 max-w-[500px]">
              {message}
            </div>
          )}

          {error && (
            <div className="bg-taca-sale/10 text-taca-sale p-3 text-[14px] rounded-lg font-medium border border-taca-sale/20 mb-6 max-w-[500px]">
              {error}
            </div>
          )}

          {profileLoadError && (
            <div className="bg-amber-50 text-amber-800 p-3 text-[13px] rounded-lg font-medium border border-amber-200 mb-4 max-w-[500px] flex items-center justify-between gap-3">
              <span>{profileLoadError}</span>
              <button
                type="button"
                onClick={fetchProfile}
                className="px-3 py-1 rounded-md bg-amber-600 text-white text-[12px] font-semibold hover:bg-amber-700 shrink-0 cursor-pointer"
              >
                Thử lại
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4 sm:gap-5 max-w-[500px]">
            <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] items-start sm:items-center gap-1.5 sm:gap-4">
              <label htmlFor="profile-full-name" className="text-[14px] text-taca-text-muted font-medium sm:font-normal">Họ và tên</label>
              <Input 
                id="profile-full-name"
                name="full_name"
                value={formData.full_name}
                onChange={handleChange}
                className="!rounded-lg"
                required
              />
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] items-start sm:items-center gap-1.5 sm:gap-4">
              <label htmlFor="profile-email" className="text-[14px] text-taca-text-muted font-medium sm:font-normal">Email</label>
              <Input 
                id="profile-email"
                name="email"
                type="email"
                value={formData.email}
                disabled
                readOnly
                className="!rounded-lg !bg-gray-100 !text-gray-500 cursor-not-allowed select-none border-gray-200"
              />
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] items-start sm:items-center gap-1.5 sm:gap-4">
              <label htmlFor="profile-phone" className="text-[14px] text-taca-text-muted font-medium sm:font-normal">Số điện thoại</label>
              <div className="flex items-center gap-2 sm:gap-3 w-full">
                <Input 
                  id="profile-phone"
                  name="phone"
                  type="tel"
                  value={formData.phone}
                  onChange={handleChange}
                  placeholder="Nhập số điện thoại"
                  className="!rounded-lg flex-1 min-w-0"
                />
                {showVerifyPhoneButton && (
                  <Button 
                    type="button" 
                    variant="secondary"
                    onClick={() => setPhoneModalOpen(true)}
                    className="whitespace-nowrap !py-2 !px-3 text-[12px] sm:text-[13px] !rounded-lg text-taca-primary border-taca-primary shrink-0"
                  >
                    Xác thực ngay
                  </Button>
                )}
              </div>
            </div>
            
            <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] items-start gap-1.5 sm:gap-4">
              <label className="text-[14px] text-taca-text-muted font-medium sm:font-normal mt-0 sm:mt-2.5">Ngày sinh</label>
              <DateInput 
                value={formData.date_of_birth}
                onChange={(val) => setFormData(prev => ({...prev, date_of_birth: val}))}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] items-center gap-4 mt-2">
              <div className="sm:col-span-2">
                {needsPhoneVerification && (
                  <p className="text-taca-sale text-[13px] mb-3">
                    * Vui lòng nhấn "Xác thực ngay" số điện thoại mới trước khi lưu thay đổi.
                  </p>
                )}
                <Button 
                  type="submit" 
                  disabled={loading || needsVerification} 
                  className={`w-full sm:w-auto px-8 !rounded-lg h-11 text-[15px] ${needsVerification ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  {loading ? 'Đang lưu...' : 'Lưu thay đổi'}
                </Button>
              </div>
            </div>
          </form>
        </section>

        <div className="w-full h-[1px] bg-taca-border my-8"></div>

        {/* Password & Security Section */}
        <section className="max-w-[500px] space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-taca-text-main">Mật khẩu &amp; Bảo mật</h2>
              <p className="text-[13px] text-taca-text-muted mt-1">
                Quản lý mật khẩu đăng nhập để bảo vệ an toàn cho tài khoản của bạn.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsPasswordModalOpen(true)}
              className="!w-full sm:!w-auto !py-2 !px-4 text-[14px] !rounded-lg border-taca-border bg-white text-taca-text-main hover:border-taca-primary hover:text-taca-primary cursor-pointer whitespace-nowrap"
            >
              Đổi mật khẩu
            </Button>
          </div>

          <div className="pt-4 border-t border-taca-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[14px] font-semibold text-taca-text-main">Tài khoản Google</h3>
              <p className="text-[13px] text-taca-text-muted mt-0.5">
                {googleLinked
                  ? 'Tài khoản Google đã được liên kết để đăng nhập nhanh.'
                  : 'Liên kết Google để đăng nhập một chạm bằng cùng địa chỉ email.'}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              disabled={linkingGoogle || googleLinked}
              onClick={handleLinkGoogle}
              className="!w-full sm:!w-auto !py-2 !px-4 text-[14px] !rounded-lg border-taca-border bg-white text-taca-text-main hover:border-taca-primary hover:text-taca-primary cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              {googleLinked ? 'Đã liên kết' : linkingGoogle ? 'Đang liên kết...' : 'Liên kết Google'}
            </Button>
          </div>
        </section>

        <div className="w-full h-[1px] bg-taca-border my-8"></div>

        {/* Notification Preferences Section */}
        <NotificationPreferencesSection />

        <div className="w-full h-[1px] bg-taca-border my-8"></div>

        {/* Address Book Section */}
        <section>
          <div className="flex items-center justify-between mb-6 gap-2 flex-wrap">
            <div>
              <h2 className="text-[16px] font-bold text-taca-text-main">Sổ địa chỉ</h2>
              {addresses.length >= 20 && (
                <p className="text-[12px] text-amber-700 mt-0.5">
                  Đã đạt giới hạn tối đa 20 địa chỉ nhận hàng. Hãy xóa bớt trước khi thêm mới.
                </p>
              )}
            </div>
            <Button 
              variant="secondary" 
              disabled={addresses.length >= 20}
              onClick={handleAddAddress}
              className="!py-1.5 !px-4 text-[14px] !rounded-lg border-taca-border bg-white text-taca-text-main disabled:opacity-50"
            >
              + Thêm địa chỉ
            </Button>
          </div>

          <div className="flex flex-col gap-4">
            {loadingAddresses ? (
              <div className="space-y-3" aria-busy="true">
                <div className="h-24 rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-24 rounded-xl bg-gray-100 animate-pulse" />
              </div>
            ) : addressesError ? (
              <div className="p-5 rounded-xl border border-rose-200 bg-rose-50 text-center space-y-2.5">
                <p className="text-[13px] font-medium text-rose-700">{addressesError}</p>
                <Button type="button" variant="secondary" onClick={fetchAddresses}>
                  Thử lại
                </Button>
              </div>
            ) : addresses.length > 0 ? (
              addresses.map((address) => (
                <AddressCard 
                  key={address.id}
                  isDefault={address.is_default}
                  name={address.recipient || address.name || formData.full_name}
                  phone={address.phone || formData.phone}
                  address={formatAddressSummary(address)}
                  onEdit={() => handleEditAddress(address)}
                  onDelete={() => handleDeleteAddress(address)}
                />
              ))
            ) : (
              <div className="text-center py-8 px-4 text-taca-text-muted bg-gray-50 rounded-xl border border-dashed border-gray-200 space-y-3">
                <p className="text-[14px]">Bạn chưa lưu địa chỉ nhận hàng nào.</p>
                <Button type="button" variant="secondary" onClick={handleAddAddress}>
                  + Thêm địa chỉ ngay
                </Button>
              </div>
            )}
          </div>
        </section>
      </div>

      <PhoneVerificationModal 
        isOpen={isPhoneModalOpen}
        onClose={() => setPhoneModalOpen(false)}
        phone={toBackendPhone(formData.phone)}
        onVerificationSuccess={handlePhoneVerificationSuccess}
      />
      {isAddressModalOpen && (
        <Suspense fallback={null}>
          <AddressFormModal 
            isOpen={isAddressModalOpen}
            onClose={() => setIsAddressModalOpen(false)}
            addressData={selectedAddress}
            onSuccess={fetchAddresses}
          />
        </Suspense>
      )}
      {isPasswordModalOpen && (
        <Suspense fallback={null}>
          <ChangePasswordModal
            isOpen={isPasswordModalOpen}
            onClose={() => setIsPasswordModalOpen(false)}
            onSuccess={() => {
              setMessage('Đổi mật khẩu tài khoản thành công!');
              setTimeout(() => setMessage(''), 4000);
            }}
          />
        </Suspense>
      )}
      <ConfirmDialog
        isOpen={Boolean(deleteTargetAddress)}
        onClose={() => !deletingAddress && setDeleteTargetAddress(null)}
        onConfirm={handleConfirmDeleteAddress}
        title="Xóa địa chỉ giao hàng"
        description={
          deleteTargetAddress
            ? `Bạn có chắc chắn muốn xóa địa chỉ "${
                deleteTargetAddress.recipient || deleteTargetAddress.name || formData.full_name
              } — ${formatAddressSummary(deleteTargetAddress)}"? Thao tác này không thể hoàn tác.`
            : ''
        }
        confirmText="Xóa địa chỉ"
        cancelText="Hủy"
        tone="danger"
        loading={deletingAddress}
      />
    </div>
  );
};

export default ProfilePage;
