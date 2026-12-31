import { useMemo, useState } from 'react';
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
  ChevronLeft,
  Lock,
  Mail,
  Phone,
  User,
} from 'lucide-react-native';
import { isValidVietnamesePhone, VN_PHONE_ERROR_MESSAGE } from '../../../shared/utils/phone';
import { BrandLogo, Button, GoogleLogo, Input } from '../../src/components/ui';
import {
  isGoogleSignInConfigured,
  requestGoogleIdToken,
} from '../../src/features/auth/services/google-auth';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';

const getPasswordStrength = (pwd) => {
  if (!pwd) return { score: 0, label: '', color: '#E4EAF1' };
  const levels = [
    { label: 'Quá yếu (tối thiểu 12 ký tự)', color: '#E11D48' },
    { label: 'Yếu (tối thiểu 12 ký tự)', color: '#E11D48' },
    { label: 'Trung bình', color: '#D97706' },
    { label: 'Khá mạnh', color: '#0068A0' },
    { label: 'Rất mạnh', color: '#10A048' },
  ];
  if (pwd.length < 12) {
    const partialScore = pwd.length >= 8 ? 1 : 0;
    return { score: partialScore, ...levels[partialScore] };
  }
  let score = 1;
  if (/[A-Z]/.test(pwd) && /[a-z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd) && pwd.length >= 14) score += 1;
  return { score, ...levels[score] };
};

export default function RegisterScreen() {
  const router = useRouter();
  const { register, loginWithGoogle } = useAuth();
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const showGoogleSignIn = isGoogleSignInConfigured();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const strength = useMemo(() => getPasswordStrength(password), [password]);

  const validate = () => {
    const errors = {};
    if (fullName.trim().length < 2) {
      errors.fullName = 'Vui lòng nhập họ và tên từ 2 ký tự trở lên.';
    } else if (fullName.trim().length > 120) {
      errors.fullName = 'Họ và tên không được vượt quá 120 ký tự.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      errors.email = 'Địa chỉ email không hợp lệ.';
    }
    if (phone.trim() && !isValidVietnamesePhone(phone.trim())) {
      errors.phone = VN_PHONE_ERROR_MESSAGE;
    }
    if (password.length < 12 || password.length > 72) {
      errors.password = 'Mật khẩu cần từ 12 đến 72 ký tự theo yêu cầu bảo mật.';
    }
    if (confirmPassword !== password) {
      errors.confirmPassword = 'Mật khẩu xác nhận không khớp.';
    }
    if (!agreedTerms) {
      errors.terms = 'Bạn cần đồng ý Điều khoản dịch vụ để tạo tài khoản.';
    }
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    setFormError('');
    if (!validate()) return;

    try {
      setSubmitting(true);
      const session = await register({
        fullName,
        email,
        phone,
        password,
      });

      if (session?.accessToken && session?.user?.email_verified !== false) {
        if (router.canGoBack()) {
          router.back();
        } else {
          router.replace('/(tabs)');
        }
        return;
      }

      router.replace({
        pathname: '/(auth)/verify-email',
        params: { email: email.trim().toLowerCase() },
      });
    } catch (err) {
      setFormError(
        getSafeErrorMessage(
          err,
          'Không thể tạo tài khoản lúc này. Vui lòng kiểm tra thông tin và thử lại.'
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignUp = async () => {
    setFormError('');
    try {
      setGoogleSubmitting(true);
      const { cancelled, idToken } = await requestGoogleIdToken();
      if (cancelled || !idToken) return;
      await loginWithGoogle(idToken);
      router.replace('/(tabs)');
    } catch (err) {
      setFormError(
        getSafeErrorMessage(err, 'Không thể đăng ký nhanh bằng Google lúc này. Vui lòng thử lại.')
      );
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white">
      {/* Header */}
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border px-4">
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(auth)/login'))}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
        >
          <ChevronLeft size={20} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">Tạo tài khoản Taca</Text>
        <View className="w-9" />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32 }}
        >
          <View className="mb-4 flex-row items-center justify-between">
            <BrandLogo height={22} />
            <Text className="text-xs font-semibold text-taca-success">Miễn phí · Chỉ 30 giây</Text>
          </View>

          {formError ? (
            <View className="mb-4 flex-row items-start gap-2.5 rounded-card border border-rose-200 bg-rose-50 p-3">
              <AlertCircle size={18} color="#E11D48" />
              <Text className="flex-1 text-xs leading-5 text-taca-sale">{formError}</Text>
            </View>
          ) : null}

          <View className="gap-3.5">
            <Input
              label="Họ và tên *"
              value={fullName}
              onChangeText={(v) => {
                setFullName(v);
                if (fieldErrors.fullName) setFieldErrors((p) => ({ ...p, fullName: '' }));
              }}
              placeholder="Nguyễn Minh Anh"
              autoCapitalize="words"
              error={fieldErrors.fullName}
              leftIcon={<User size={18} color="#64748B" />}
            />

            <Input
              label="Email *"
              value={email}
              onChangeText={(v) => {
                setEmail(v);
                if (fieldErrors.email) setFieldErrors((p) => ({ ...p, email: '' }));
              }}
              placeholder="minhanh@taca.vn"
              keyboardType="email-address"
              autoComplete="email"
              error={fieldErrors.email}
              leftIcon={<Mail size={18} color="#64748B" />}
            />

            <Input
              label="Số điện thoại"
              value={phone}
              onChangeText={(v) => {
                setPhone(v);
                if (fieldErrors.phone) setFieldErrors((p) => ({ ...p, phone: '' }));
              }}
              placeholder="0909 123 456"
              keyboardType="phone-pad"
              error={fieldErrors.phone}
              leftIcon={<Phone size={18} color="#64748B" />}
              rightIcon={<Text className="text-xs font-bold text-taca-buyer">+84 VN</Text>}
            />

            <View>
              <Input
                label="Mật khẩu *"
                value={password}
                onChangeText={(v) => {
                  setPassword(v);
                  if (fieldErrors.password) setFieldErrors((p) => ({ ...p, password: '' }));
                }}
                placeholder="Tối thiểu 12 ký tự gồm chữ & số"
                secureTextEntry
                showPasswordToggle
                error={fieldErrors.password}
                leftIcon={<Lock size={18} color="#64748B" />}
              />

              {password.length > 0 ? (
                <View className="mt-2">
                  <View className="flex-row gap-1.5">
                    {[1, 2, 3, 4].map((idx) => (
                      <View
                        key={idx}
                        className="h-1.5 flex-1 rounded-full"
                        style={{
                          backgroundColor: idx <= strength.score ? strength.color : '#E4EAF1',
                        }}
                      />
                    ))}
                  </View>
                  <Text
                    className="mt-1 text-[11px] font-semibold"
                    style={{ color: strength.color }}
                  >
                    Độ mạnh mật khẩu: {strength.label}
                  </Text>
                </View>
              ) : null}
            </View>

            <Input
              label="Xác nhận mật khẩu *"
              value={confirmPassword}
              onChangeText={(v) => {
                setConfirmPassword(v);
                if (fieldErrors.confirmPassword) {
                  setFieldErrors((p) => ({ ...p, confirmPassword: '' }));
                }
              }}
              placeholder="Nhập lại mật khẩu"
              secureTextEntry
              showPasswordToggle
              error={fieldErrors.confirmPassword}
              leftIcon={<Lock size={18} color="#64748B" />}
            />
          </View>

          {/* Terms Checkbox */}
          <Pressable
            onPress={() => {
              setAgreedTerms((prev) => !prev);
              if (fieldErrors.terms) setFieldErrors((p) => ({ ...p, terms: '' }));
            }}
            className="mt-4 flex-row items-start gap-2.5"
          >
            <View
              className={`mt-0.5 h-5 w-5 items-center justify-center rounded-md border ${agreedTerms ? 'border-taca-buyer bg-taca-buyer' : 'border-slate-300 bg-white'}`}
            >
              {agreedTerms ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
            </View>
            <Text className="flex-1 text-xs leading-5 text-taca-text-muted">
              Tôi đồng ý với Điều khoản dịch vụ và Chính sách bảo mật của Taca Ecommerce.
            </Text>
          </Pressable>
          {fieldErrors.terms ? (
            <Text className="mt-1 text-xs text-taca-sale">{fieldErrors.terms}</Text>
          ) : null}

          <View className="mt-6 gap-3">
            <Button
              title="Đăng ký tài khoản"
              onPress={handleSubmit}
              loading={submitting}
              disabled={googleSubmitting}
            />

            {showGoogleSignIn ? (
              <Button
                title="Đăng ký nhanh với Google"
                variant="outline"
                loading={googleSubmitting}
                disabled={submitting}
                icon={<GoogleLogo size={18} />}
                onPress={handleGoogleSignUp}
              />
            ) : null}
          </View>

          <View className="mt-5 flex-row items-center justify-center gap-1.5">
            <Text className="text-sm text-taca-text-muted">Đã có tài khoản?</Text>
            <Pressable onPress={() => router.replace('/(auth)/login')} hitSlop={8}>
              <Text className="text-sm font-bold text-taca-buyer">Đăng nhập</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
