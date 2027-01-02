import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react-native';
import {
  formatPhoneDisplay,
  isValidVietnamesePhone,
  toBackendPhone,
  VN_PHONE_ERROR_MESSAGE,
} from '../../../shared/utils/phone';
import {
  Badge,
  Button,
  DateOfBirthPickerModal,
  EmptyState,
  formatDisplayDateVi,
  GoogleLogo,
  Input,
} from '../../src/components/ui';
import {
  isGoogleSignInConfigured,
  requestGoogleIdToken,
} from '../../src/features/auth/services/google-auth';
import { authApi } from '../../src/features/auth/services/auth.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';

export default function ProfileSecurityScreen() {
  const router = useRouter();
  const { user, isAuthenticated, updateUser } = useAuth();

  if (!isAuthenticated) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
        <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
          <Pressable
            onPress={() => safeGoBack(router, '/(tabs)/account')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>
          <Text className="text-base font-bold text-taca-text-main">
            Hồ sơ & Bảo mật
          </Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<User size={26} color="#0068A0" />}
          title="Vui lòng đăng nhập"
          description="Đăng nhập để xem và cập nhật thông tin hồ sơ cá nhân cùng cài đặt bảo mật."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  return (
    <AuthenticatedProfileSecurity
      key={user?.id || 'authenticated'}
      user={user}
      updateUser={updateUser}
    />
  );
}

function AuthenticatedProfileSecurity({ user, updateUser }) {
  const router = useRouter();

  const [activeTab, setActiveTab] = useState('profile'); // 'profile' | 'password'

  // Profile state
  const [fullName, setFullName] = useState(user?.full_name || user?.name || '');
  const [phone, setPhone] = useState(formatPhoneDisplay(user?.phone || ''));
  const [dateOfBirth, setDateOfBirth] = useState(user?.date_of_birth || '');
  const [dobPickerVisible, setDobPickerVisible] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Phone OTP verification state
  const [otpChallengeId, setOtpChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpLoading, setOtpLoading] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);

  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [linkingGoogle, setLinkingGoogle] = useState(false);
  const showGoogleLink = isGoogleSignInConfigured();

  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const handleLinkGoogle = async () => {
    setFeedback({ type: '', text: '' });
    try {
      setLinkingGoogle(true);
      const { cancelled, idToken } = await requestGoogleIdToken();
      if (cancelled || !idToken) return;
      await authApi.linkGoogleIdentity(idToken);
      await updateUser({ google_linked: true });
      setFeedback({
        type: 'success',
        text: 'Đã liên kết tài khoản Google thành công.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text:
          err?.isUserFacing === true && typeof err.message === 'string' && err.message.trim()
            ? err.message.trim()
            : getSafeErrorMessage(err, 'Không thể liên kết tài khoản Google lúc này.'),
      });
    } finally {
      setLinkingGoogle(false);
    }
  };
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileLoadError, setProfileLoadError] = useState('');

  const applyFreshProfile = useCallback(
    (fresh) => {
      if (!fresh || typeof fresh !== 'object') return;
      const dob = fresh.date_of_birth ? String(fresh.date_of_birth).split('T')[0] : '';
      setFullName(fresh.full_name || fresh.name || '');
      setPhone(formatPhoneDisplay(fresh.phone || ''));
      setDateOfBirth(dob);
      updateUser(fresh);
    },
    [updateUser]
  );

  const handleRetryProfile = useCallback(async () => {
    setProfileLoading(true);
    setProfileLoadError('');
    try {
      const fresh = await authApi.getCurrentUser();
      applyFreshProfile(fresh);
    } catch (err) {
      setProfileLoadError(
        getSafeErrorMessage(
          err,
          'Chưa thể đồng bộ thông tin hồ sơ mới nhất. Đang hiển thị dữ liệu đã lưu.'
        )
      );
    } finally {
      setProfileLoading(false);
    }
  }, [applyFreshProfile]);

  useEffect(() => {
    let active = true;
    authApi
      .getCurrentUser()
      .then((fresh) => {
        if (!active) return;
        setProfileLoadError('');
        applyFreshProfile(fresh);
      })
      .catch((err) => {
        if (!active) return;
        setProfileLoadError(
          getSafeErrorMessage(
            err,
            'Chưa thể đồng bộ thông tin hồ sơ mới nhất. Đang hiển thị dữ liệu đã lưu.'
          )
        );
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyFreshProfile]);

  const handleSaveProfile = async () => {
    setFeedback({ type: '', text: '' });
    if (!fullName.trim()) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập họ và tên.' });
      return;
    }
    if (fullName.trim().length > 120) {
      setFeedback({ type: 'error', text: 'Họ và tên không được vượt quá 120 ký tự.' });
      return;
    }
    const trimmedPhone = phone.trim();
    if (trimmedPhone && !isValidVietnamesePhone(trimmedPhone)) {
      setFeedback({
        type: 'error',
        text: VN_PHONE_ERROR_MESSAGE,
      });
      return;
    }
    if (dateOfBirth.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(dateOfBirth.trim())) {
      setFeedback({
        type: 'error',
        text: 'Ngày sinh cần đúng định dạng YYYY-MM-DD (ví dụ: 1999-09-27).',
      });
      return;
    }
    if (dateOfBirth.trim()) {
      const [y, m, d] = dateOfBirth.trim().split('-').map(Number);
      const now = new Date();
      const cutoff = new Date(Date.UTC(now.getUTCFullYear() - 14, now.getUTCMonth(), now.getUTCDate()));
      const selectedUtc = new Date(Date.UTC(y, m - 1, d));
      if (selectedUtc > cutoff) {
        setFeedback({
          type: 'error',
          text: 'Người dùng phải từ đủ 14 tuổi trở lên theo quy định.',
        });
        return;
      }
    }

    try {
      setSavingProfile(true);
      const updated = await authApi.updateProfile({
        full_name: fullName.trim(),
        phone: trimmedPhone || null,
        date_of_birth: dateOfBirth.trim() || null,
      });
      const freshProfile = await authApi.getCurrentUser().catch(() => null);
      const resolvedPhone =
        freshProfile?.phone !== undefined
          ? freshProfile.phone
          : updated?.phone !== undefined
            ? updated.phone
            : trimmedPhone
              ? toBackendPhone(trimmedPhone)
              : null;
      const phoneChangedOrCleared =
        String(resolvedPhone || '') !== String(user?.phone || '');
      const resolvedPhoneVerified =
        freshProfile?.phone_verified !== undefined
          ? Boolean(freshProfile.phone_verified)
          : updated?.phone_verified !== undefined
            ? Boolean(updated.phone_verified)
            : updated?.phone_verification_required || !resolvedPhone || phoneChangedOrCleared
              ? false
              : Boolean(user?.phone_verified);
      await updateUser({
        ...(freshProfile && typeof freshProfile === 'object' ? freshProfile : {}),
        full_name: freshProfile?.full_name || updated?.full_name || fullName.trim(),
        phone: resolvedPhone,
        date_of_birth:
          freshProfile?.date_of_birth ?? updated?.date_of_birth ?? (dateOfBirth.trim() || null),
        phone_verified: resolvedPhoneVerified,
      });
      setPhone(resolvedPhone ? formatPhoneDisplay(resolvedPhone) : '');
      setFeedback({
        type: 'success',
        text: updated?.phone_verification_required
          ? 'Đã cập nhật hồ sơ. Số điện thoại mới cần xác thực OTP.'
          : 'Đã cập nhật thông tin hồ sơ thành công.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể cập nhật hồ sơ. Vui lòng thử lại.'),
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRequestPhoneOtp = async () => {
    setFeedback({ type: '', text: '' });
    if (!isValidVietnamesePhone(phone.trim())) {
      setFeedback({
        type: 'error',
        text: VN_PHONE_ERROR_MESSAGE,
      });
      return;
    }
    try {
      setOtpLoading(true);
      const res = await authApi.requestPhoneOtp(phone.trim());
      if (!res?.challenge_id) {
        setFeedback({
          type: 'error',
          text: 'Máy chủ không trả về mã phiên xác thực OTP. Vui lòng thử lại.',
        });
        return;
      }
      setOtpChallengeId(String(res.challenge_id));
      setOtpCooldown(60);
      setFeedback({
        type: 'success',
        text: `Đã gửi mã OTP xác thực tới ${res.masked_phone || 'số điện thoại của bạn'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể gửi mã OTP lúc này.'),
      });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async () => {
    setFeedback({ type: '', text: '' });
    const cleanOtp = otpCode.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setFeedback({ type: 'error', text: 'Mã OTP phải gồm đúng 6 chữ số.' });
      return;
    }
    try {
      setOtpLoading(true);
      await authApi.verifyPhoneOtp({
        challengeId: otpChallengeId,
        otp: otpCode.trim(),
      });
      const freshUser = await authApi.getCurrentUser().catch(() => null);
      if (freshUser && typeof freshUser === 'object') {
        await updateUser({ ...freshUser, phone_verified: true });
        if (freshUser.phone) {
          setPhone(formatPhoneDisplay(freshUser.phone));
        }
      } else {
        await updateUser({
          phone: phone.trim() ? toBackendPhone(phone.trim()) : user?.phone || null,
          phone_verified: true,
        });
      }
      setOtpChallengeId('');
      setOtpCode('');
      setFeedback({
        type: 'success',
        text: 'Đã xác thực số điện thoại thành công.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: getSafeErrorMessage(err, 'Mã OTP không chính xác hoặc đã hết hạn.'),
      });
    } finally {
      setOtpLoading(false);
    }
  };

  const handleChangePassword = async () => {
    setFeedback({ type: '', text: '' });
    if (!currentPassword) {
      setFeedback({ type: 'error', text: 'Vui lòng nhập mật khẩu hiện tại.' });
      return;
    }
    if (newPassword.length < 12 || newPassword.length > 72) {
      setFeedback({
        type: 'error',
        text: 'Mật khẩu mới phải có độ dài từ 12 đến 72 ký tự theo chuẩn bảo mật.',
      });
      return;
    }
    if (newPassword === currentPassword) {
      setFeedback({
        type: 'error',
        text: 'Mật khẩu mới phải khác mật khẩu hiện tại.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setFeedback({ type: 'error', text: 'Mật khẩu xác nhận không khớp.' });
      return;
    }

    try {
      setSavingPassword(true);
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({
        type: 'success',
        text: 'Đổi mật khẩu thành công. Phiên đăng nhập của bạn đã được cập nhật.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể đổi mật khẩu. Vui lòng kiểm tra lại mật khẩu hiện tại.'),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      {/* Header */}
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router, '/(tabs)/account')}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Hồ sơ & Bảo mật
        </Text>
        <View className="w-11" />
      </View>

      {/* Tabs */}
      <View className="flex-row border-b border-taca-border bg-white px-4 pt-2">
        {[
          { id: 'profile', label: 'Thông tin cá nhân' },
          { id: 'password', label: 'Đổi mật khẩu' },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              onPress={() => {
                setActiveTab(tab.id);
                setFeedback({ type: '', text: '' });
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              className={`mr-6 min-h-[44px] justify-center border-b-2 pb-2 ${
                active ? 'border-taca-buyer' : 'border-transparent'
              }`}
            >
              <Text
                className={`text-sm font-semibold ${
                  active ? 'text-taca-buyer' : 'text-taca-text-muted'
                }`}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32 }}
        >
          {profileLoading ? (
            <View className="flex-row items-center gap-2 rounded-card border border-taca-border bg-white px-3.5 py-2.5">
              <ActivityIndicator size="small" color="#0068A0" />
              <Text className="text-xs text-taca-text-muted">
                Đang đồng bộ thông tin hồ sơ mới nhất...
              </Text>
            </View>
          ) : profileLoadError ? (
            <View
              accessibilityRole="alert"
              className="flex-row items-center justify-between gap-2 rounded-card border border-amber-200 bg-amber-50 px-3.5 py-2.5"
            >
              <View className="flex-1 flex-row items-start gap-2">
                <AlertCircle size={16} color="#D97706" />
                <Text className="flex-1 text-xs leading-5 text-amber-800">
                  {profileLoadError}
                </Text>
              </View>
              <Pressable
                onPress={handleRetryProfile}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Thử tải lại hồ sơ"
                className="rounded-control border border-amber-300 bg-white px-2.5 py-1.5"
              >
                <Text className="text-xs font-bold text-amber-800">Thử lại</Text>
              </Pressable>
            </View>
          ) : null}

          {feedback.text ? (
            <View
              className={`flex-row items-start gap-2 rounded-card border p-3 ${
                feedback.type === 'error'
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-emerald-200 bg-emerald-50'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertCircle size={18} color="#E11D48" />
              ) : (
                <CheckCircle2 size={18} color="#10A048" />
              )}
              <Text
                className={`flex-1 text-xs leading-5 ${
                  feedback.type === 'error' ? 'text-taca-sale' : 'text-emerald-800'
                }`}
              >
                {feedback.text}
              </Text>
            </View>
          ) : null}

          {activeTab === 'profile' ? (
            <>
              <View className="gap-4 rounded-card border border-taca-border bg-white p-4">
                <Input
                  label="Email đăng nhập"
                  value={user?.email || ''}
                  editable={false}
                  leftIcon={<Mail size={17} color="#94A3B8" />}
                />

                <Input
                  label="Họ và tên"
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Nguyễn Minh Anh"
                  leftIcon={<User size={17} color="#64748B" />}
                />

                <View>
                  <Input
                    label="Số điện thoại"
                    value={phone}
                    onChangeText={(nextVal) => {
                      setPhone(nextVal);
                      if (otpChallengeId) {
                        setOtpChallengeId('');
                        setOtpCode('');
                      }
                    }}
                    placeholder="0909 123 456"
                    keyboardType="phone-pad"
                    leftIcon={<Phone size={17} color="#64748B" />}
                  />
                  {(() => {
                    const currentClean = formatPhoneDisplay(phone.trim()).replace(/\s+/g, '');
                    const savedClean = formatPhoneDisplay(user?.phone || '').replace(/\s+/g, '');
                    if (!currentClean) return null;
                    const isChanged = currentClean !== savedClean;
                    const isVerifiedForCurrent = Boolean(user?.phone_verified) && !isChanged;
                    return (
                      <View className="mt-2 flex-row items-center justify-between">
                        <Badge
                          label={
                            isVerifiedForCurrent
                              ? 'SĐT đã xác thực'
                              : isChanged
                                ? 'SĐT mới chưa xác thực'
                                : 'SĐT chưa xác thực'
                          }
                          variant={isVerifiedForCurrent ? 'success' : 'warning'}
                        />
                        {!isVerifiedForCurrent ? (
                          <Pressable
                            onPress={handleRequestPhoneOtp}
                            disabled={otpLoading || otpCooldown > 0}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel="Gửi mã OTP xác thực số điện thoại"
                          >
                            <Text
                              className={`text-xs font-bold ${
                                otpCooldown > 0 ? 'text-slate-400' : 'text-taca-buyer'
                              }`}
                            >
                              {otpCooldown > 0
                                ? `Gửi lại sau ${otpCooldown}s`
                                : 'Gửi OTP xác thực'}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })()}
                </View>

                {otpChallengeId ? (
                  <View className="gap-3 rounded-control border border-sky-200 bg-sky-50/70 p-3">
                    <Input
                      label="Mã OTP xác thực SĐT"
                      value={otpCode}
                      onChangeText={setOtpCode}
                      placeholder="Nhập mã 6 chữ số"
                      keyboardType="number-pad"
                      leftIcon={<KeyRound size={17} color="#0068A0" />}
                    />
                    <Button
                      title="Xác thực OTP"
                      size="sm"
                      loading={otpLoading}
                      onPress={handleVerifyPhoneOtp}
                    />
                  </View>
                ) : null}

                <View>
                  <Text className="mb-1.5 text-xs font-semibold text-taca-text-main">
                    Ngày sinh
                  </Text>
                  <Pressable
                    onPress={() => setDobPickerVisible(true)}
                    accessibilityRole="button"
                    accessibilityLabel="Chọn ngày sinh"
                    className="h-12 flex-row items-center rounded-control border border-taca-border bg-white px-3.5"
                  >
                    <Calendar size={17} color="#64748B" />
                    <Text
                      className={`ml-2.5 flex-1 text-sm ${
                        dateOfBirth
                          ? 'font-medium text-taca-text-main'
                          : 'text-slate-400'
                      }`}
                    >
                      {formatDisplayDateVi(dateOfBirth) || 'Chọn ngày sinh'}
                    </Text>
                    <ChevronDown size={16} color="#64748B" />
                  </Pressable>
                </View>

                <Button
                  title="Lưu thay đổi"
                  loading={savingProfile}
                  onPress={handleSaveProfile}
                />
              </View>

              <DateOfBirthPickerModal
                visible={dobPickerVisible}
                value={dateOfBirth}
                onClose={() => setDobPickerVisible(false)}
                onConfirm={(isoDate) => setDateOfBirth(isoDate)}
                onClear={() => setDateOfBirth('')}
              />
            </>
          ) : (
            <View className="gap-4 rounded-card border border-taca-border bg-white p-4">
              <View className="flex-row items-center gap-2 rounded-control bg-taca-surface px-3 py-2.5">
                <ShieldCheck size={18} color="#0068A0" />
                <Text className="flex-1 text-xs leading-4 text-taca-text-muted">
                  Mật khẩu mới phải từ 12 đến 72 ký tự để bảo vệ tài khoản Taca của bạn.
                </Text>
              </View>

              <Input
                label="Mật khẩu hiện tại"
                value={currentPassword}
                onChangeText={setCurrentPassword}
                placeholder="Nhập mật khẩu hiện tại"
                secureTextEntry
                showPasswordToggle
                leftIcon={<Lock size={17} color="#64748B" />}
              />

              <Input
                label="Mật khẩu mới"
                value={newPassword}
                onChangeText={setNewPassword}
                placeholder="Tối thiểu 12 ký tự gồm chữ & số"
                secureTextEntry
                showPasswordToggle
                leftIcon={<Lock size={17} color="#64748B" />}
              />

              <Input
                label="Xác nhận mật khẩu mới"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Nhập lại mật khẩu mới"
                secureTextEntry
                showPasswordToggle
                leftIcon={<Lock size={17} color="#64748B" />}
              />

              <Button
                title="Cập nhật mật khẩu"
                loading={savingPassword}
                onPress={handleChangePassword}
              />

              {showGoogleLink ? (
                <View className="mt-2 border-t border-taca-border pt-4">
                  <Text className="mb-1 text-xs font-bold text-taca-text-main">
                    Liên kết tài khoản Google
                  </Text>
                  <Text className="mb-3 text-xs leading-4 text-taca-text-muted">
                    Liên kết tài khoản Google giúp bạn đăng nhập nhanh hơn mà không cần nhập mật khẩu.
                  </Text>
                  <Button
                    title={user?.google_linked ? 'Đã liên kết Google' : 'Liên kết với Google'}
                    variant="outline"
                    disabled={Boolean(user?.google_linked)}
                    loading={linkingGoogle}
                    icon={<GoogleLogo size={17} />}
                    onPress={handleLinkGoogle}
                  />
                </View>
              ) : null}
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
