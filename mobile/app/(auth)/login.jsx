import { useState } from 'react';
import { useRouter } from 'expo-router';
import {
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
  Check,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react-native';
import { BrandLogo, Button, GoogleLogo, Input } from '../../src/components/ui';
import { formatPhoneDisplay } from '../../../shared/utils/phone';
import {
  isGoogleSignInConfigured,
  requestGoogleIdToken,
} from '../../src/features/auth/services/google-auth';
import { getAuthErrorMessage } from '../../src/features/auth/utils/auth-error';
import { isMockMode } from '../../src/lib/api';
import { MOCK_BUYER_USER } from '../../src/lib/mock-data';
import { dismissAuthModal } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';

const maskEmail = (identifier) => {
  const str = String(identifier || '').trim();
  const atIndex = str.indexOf('@');
  if (atIndex > 0) {
    if (atIndex <= 2) return str;
    return `${str.slice(0, 3)}••••${str.slice(atIndex)}`;
  }
  const digits = str.replace(/\s+/g, '');
  if (digits.length >= 7) {
    return `${digits.slice(0, 3)}••••${digits.slice(-3)}`;
  }
  return str;
};

const getInitials = (name, email) => {
  const src = (name || email || 'T').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
};

export default function LoginScreen() {
  const router = useRouter();
  const { login, loginWithGoogle, lastAccount, clearLastAccount, clearPendingAuthAction } = useAuth();
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const showGoogleSignIn = isGoogleSignInConfigured();

  const savedDisplayIdentifier =
    lastAccount?.email ||
    (lastAccount?.phone ? formatPhoneDisplay(lastAccount.phone) : '');
  const [useSavedAccount, setUseSavedAccount] = useState(Boolean(savedDisplayIdentifier));
  const [identifier, setIdentifier] = useState(savedDisplayIdentifier);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isReturningMode = useSavedAccount && Boolean(lastAccount?.email || lastAccount?.phone);
  const demoMode = isMockMode();

  const handleFillDemoAccount = () => {
    setUseSavedAccount(false);
    setIdentifier(MOCK_BUYER_USER.email);
    setPassword('Taca@123456');
    setFieldErrors({});
    setFormError('');
  };

  const handleSwitchAccount = async () => {
    setUseSavedAccount(false);
    setIdentifier('');
    setPassword('');
    setFormError('');
    await clearLastAccount();
  };

  const validate = () => {
    const errors = {};
    const targetId = isReturningMode ? lastAccount.email || lastAccount.phone : identifier;
    const cleanId = String(targetId || '').trim();
    if (!cleanId) {
      errors.identifier = 'Vui lòng nhập email hoặc số điện thoại.';
    } else if (cleanId.length > 254) {
      errors.identifier = 'Email hoặc số điện thoại không được vượt quá 254 ký tự.';
    }
    if (!password) {
      errors.password = 'Vui lòng nhập mật khẩu.';
    } else if (password.length > 72) {
      errors.password = 'Mật khẩu không được vượt quá 72 ký tự.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    setFormError('');
    if (!validate()) return;

    const targetId = isReturningMode ? lastAccount.email || lastAccount.phone : identifier;

    try {
      setSubmitting(true);
      await login({
        identifier: targetId,
        password,
        rememberMe,
      });
      dismissAuthModal(router);
    } catch (err) {
      const code = err?.normalizedError?.code || err?.response?.data?.error?.code;
      if (code === 'AUTH_EMAIL_NOT_VERIFIED') {
        router.push({
          pathname: '/(auth)/verify-email',
          params: { email: err?.unverifiedEmail || targetId },
        });
        return;
      }
      setFormError(getAuthErrorMessage(err, 'signin'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleLogin = async () => {
    setFormError('');
    try {
      setGoogleSubmitting(true);
      const { cancelled, idToken } = await requestGoogleIdToken();
      if (cancelled || !idToken) return;
      await loginWithGoogle(idToken);
      dismissAuthModal(router);
    } catch (err) {
      setFormError(getAuthErrorMessage(err, 'google'));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32, flexGrow: 1 }}
        >
          {/* Top Brand + Close */}
          <View className="flex-row items-center justify-between">
            <BrandLogo height={30} />
            <Pressable
              onPress={() => {
                clearPendingAuthAction();
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace('/(tabs)');
                }
              }}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Đóng trang đăng nhập"
              className="h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
            >
              <X size={20} color="#64748B" />
            </Pressable>
          </View>

          {/* Heading */}
          <View className="mt-6">
            <Text className="text-2xl font-bold text-taca-text-main">
              {isReturningMode ? 'Chào mừng trở lại' : 'Đăng nhập tài khoản'}
            </Text>
            <Text className="mt-1.5 text-sm leading-5 text-taca-text-muted">
              {isReturningMode
                ? 'Nhập mật khẩu để tiếp tục đồng bộ giỏ hàng và đơn mua của bạn.'
                : 'Đăng nhập để đồng bộ giỏ hàng, sổ địa chỉ, voucher và theo dõi đơn hàng.'}
            </Text>
          </View>

          {/* Form Error Alert */}
          {formError ? (
            <View className="mt-4 flex-row items-start gap-2.5 rounded-card border border-rose-200 bg-rose-50 p-3">
              <AlertCircle size={18} color="#E11D48" />
              <Text className="flex-1 text-xs leading-5 text-taca-sale">{formError}</Text>
            </View>
          ) : null}

          {demoMode ? (
            <View className="mt-4 flex-row items-center justify-between rounded-card border border-taca-buyer-border bg-taca-buyer-light px-3.5 py-2.5">
              <View className="flex-1 flex-row items-center gap-2 pr-2">
                <Sparkles size={15} color="#0068A0" />
                <Text className="flex-1 text-xs font-medium text-taca-buyer">
                  Chế độ xem trước giao diện với dữ liệu mẫu
                </Text>
              </View>
              <Pressable
                onPress={handleFillDemoAccount}
                hitSlop={6}
                className="rounded-pill bg-taca-buyer px-3 py-1.5"
              >
                <Text className="text-[11px] font-bold text-white">Điền tài khoản demo</Text>
              </Pressable>
            </View>
          ) : null}

          {/* Returning User Card OR Identifier Input */}
          <View className="mt-5 gap-4">
            {isReturningMode ? (
              <View className="flex-row items-center justify-between rounded-card border border-taca-buyer-border bg-taca-buyer-light p-3.5">
                <View className="flex-1 flex-row items-center gap-3 pr-2">
                  <View className="h-11 w-11 items-center justify-center rounded-full bg-taca-buyer">
                    <Text className="text-sm font-bold text-white">
                      {getInitials(lastAccount?.full_name, lastAccount?.email)}
                    </Text>
                  </View>
                  <View className="flex-1">
                    <Text numberOfLines={1} className="text-sm font-bold text-taca-text-main">
                      {lastAccount?.full_name || 'Tài khoản Taca'}
                    </Text>
                    <Text numberOfLines={1} className="mt-0.5 text-xs text-taca-text-muted">
                      {maskEmail(savedDisplayIdentifier)}
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={handleSwitchAccount}
                  hitSlop={8}
                  className="rounded-pill bg-white px-3 py-1.5"
                >
                  <Text className="text-xs font-bold text-taca-buyer">Đổi</Text>
                </Pressable>
              </View>
            ) : (
              <Input
                label="Email hoặc Số điện thoại"
                value={identifier}
                onChangeText={(val) => {
                  setIdentifier(val);
                  if (fieldErrors.identifier) setFieldErrors((p) => ({ ...p, identifier: '' }));
                }}
                placeholder="buyer@taca.vn hoặc 0909 123 456"
                keyboardType="email-address"
                autoComplete="email"
                error={fieldErrors.identifier}
                leftIcon={<Mail size={18} color="#64748B" />}
              />
            )}

            <Input
              label="Mật khẩu"
              value={password}
              onChangeText={(val) => {
                setPassword(val);
                if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: '' }));
              }}
              placeholder="Nhập mật khẩu của bạn"
              secureTextEntry
              showPasswordToggle
              error={fieldErrors.password}
              leftIcon={<Lock size={18} color="#64748B" />}
              onSubmitEditing={handleSubmit}
              returnKeyType="done"
            />
          </View>

          {/* Remember + Forgot Row */}
          <View className="mt-4 flex-row items-center justify-between">
            <Pressable
              onPress={() => setRememberMe((prev) => !prev)}
              hitSlop={8}
              accessibilityRole="checkbox"
              accessibilityLabel="Duy trì đăng nhập"
              accessibilityState={{ checked: rememberMe }}
              className="flex-row items-center gap-2"
            >
              <View
                className={`h-5 w-5 items-center justify-center rounded-md border ${rememberMe ? 'border-taca-buyer bg-taca-buyer' : 'border-slate-300 bg-white'}`}
              >
                {rememberMe ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
              </View>
              <Text className="text-xs font-medium text-slate-700">Duy trì đăng nhập</Text>
            </Pressable>

            <Pressable
              onPress={() => router.push('/(auth)/forgot-password')}
              hitSlop={8}
            >
              <Text className="text-xs font-bold text-taca-buyer">Quên mật khẩu?</Text>
            </Pressable>
          </View>

          {/* Submit CTA */}
          <View className="mt-6 gap-3">
            <Button
              title="Đăng nhập"
              onPress={handleSubmit}
              loading={submitting}
              disabled={googleSubmitting}
            />

            {showGoogleSignIn ? (
              <>
                <View className="my-1 flex-row items-center gap-3">
                  <View className="h-[1px] flex-1 bg-taca-border" />
                  <Text className="text-xs font-medium text-taca-text-muted">hoặc</Text>
                  <View className="h-[1px] flex-1 bg-taca-border" />
                </View>

                <Button
                  title="Tiếp tục với Google"
                  variant="outline"
                  loading={googleSubmitting}
                  disabled={submitting}
                  icon={<GoogleLogo size={18} />}
                  onPress={handleGoogleLogin}
                />
              </>
            ) : null}
          </View>

          {/* Friendly Security Assurance (no technical jargon per NAV-02) */}
          <View className="mt-5 flex-row items-center gap-2.5 rounded-card bg-emerald-50 p-3">
            <ShieldCheck size={18} color="#10A048" />
            <Text className="flex-1 text-xs leading-4 text-emerald-700">
              Phiên đăng nhập được mã hóa an toàn trên thiết bị của bạn.
            </Text>
          </View>

          {/* Footer link to Register */}
          <View className="mt-auto flex-row items-center justify-center gap-1.5 pt-6">
            <Text className="text-sm text-taca-text-muted">Bạn mới biết đến Taca?</Text>
            <Pressable
              onPress={() => router.replace('/(auth)/register')}
              hitSlop={8}
            >
              <Text className="text-sm font-bold text-taca-buyer">Đăng ký ngay</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
