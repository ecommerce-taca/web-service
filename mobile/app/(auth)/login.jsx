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
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { MOCK_BUYER_USER } from '../../src/lib/mock-data';
import { useAuth } from '../../src/providers/AuthProvider';

const maskEmail = (email) => {
  const str = String(email || '').trim();
  const atIndex = str.indexOf('@');
  if (atIndex <= 2) return str;
  return `${str.slice(0, 3)}••••${str.slice(atIndex)}`;
};

const getInitials = (name, email) => {
  const src = (name || email || 'T').trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return src.slice(0, 2).toUpperCase();
};

export default function LoginScreen() {
  const router = useRouter();
  const { login, lastAccount, clearLastAccount } = useAuth();

  const [useSavedAccount, setUseSavedAccount] = useState(Boolean(lastAccount?.email || lastAccount?.phone));
  const [identifier, setIdentifier] = useState(lastAccount?.email || lastAccount?.phone || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [infoBanner, setInfoBanner] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isReturningMode = useSavedAccount && Boolean(lastAccount?.email || lastAccount?.phone);
  const demoMode = isMockMode();

  const handleFillDemoAccount = () => {
    setUseSavedAccount(false);
    setIdentifier(MOCK_BUYER_USER.email);
    setPassword('Taca@123456');
    setFieldErrors({});
    setFormError('');
    setInfoBanner('');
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
    if (!String(targetId || '').trim()) {
      errors.identifier = 'Vui lòng nhập email hoặc số điện thoại.';
    }
    if (!password) {
      errors.password = 'Vui lòng nhập mật khẩu.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    setFormError('');
    setInfoBanner('');
    if (!validate()) return;

    const targetId = isReturningMode ? lastAccount.email || lastAccount.phone : identifier;

    try {
      setSubmitting(true);
      await login({
        identifier: targetId,
        password,
        rememberMe,
      });
      if (router.canGoBack()) {
        router.back();
      } else {
        router.replace('/(tabs)');
      }
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      if (code === 'AUTH_EMAIL_NOT_VERIFIED') {
        router.push({
          pathname: '/(auth)/verify-email',
          params: { email: err?.unverifiedEmail || targetId },
        });
        return;
      }
      setFormError(
        getSafeErrorMessage(
          err,
          'Email/Số điện thoại hoặc mật khẩu không chính xác. Vui lòng thử lại.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleNotice = () => {
    setInfoBanner(
      'Đăng nhập Google yêu cầu cấu hình Google OAuth Client ID cho thiết bị di động. Hiện bạn có thể đăng nhập trực tiếp bằng Email / Số điện thoại.'
    );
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
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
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

          {infoBanner ? (
            <View className="mt-4 rounded-card border border-taca-buyer-border bg-taca-buyer-light p-3">
              <Text className="text-xs leading-5 text-taca-buyer">{infoBanner}</Text>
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
                      {maskEmail(lastAccount?.email || lastAccount?.phone)}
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
          <View className="mt-6">
            <Button
              title="Đăng nhập"
              onPress={handleSubmit}
              loading={submitting}
            />
          </View>

          {/* Divider */}
          <View className="my-5 flex-row items-center gap-3">
            <View className="h-[1px] flex-1 bg-taca-border" />
            <Text className="text-xs text-slate-400">hoặc đăng nhập nhanh</Text>
            <View className="h-[1px] flex-1 bg-taca-border" />
          </View>

          {/* Google Button with authentic 4-color Google G SVG */}
          <Button
            title="Tiếp tục với Google"
            variant="outline"
            onPress={handleGoogleNotice}
            icon={<GoogleLogo size={18} />}
          />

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
