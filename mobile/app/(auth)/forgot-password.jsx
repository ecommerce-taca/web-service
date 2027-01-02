import { useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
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
  CheckCircle2,
  ChevronLeft,
  KeyRound,
  Lock,
  Mail,
} from 'lucide-react-native';
import { Button, Input } from '../../src/components/ui';
import { authApi } from '../../src/features/auth/services/auth.api';
import { getAuthErrorMessage } from '../../src/features/auth/utils/auth-error';

export default function ForgotPasswordScreen() {
  const params = useLocalSearchParams();
  const initialToken =
    typeof params?.t === 'string' && params.t
      ? params.t
      : typeof params?.token === 'string'
        ? params.token
        : '';

  return (
    <ForgotPasswordForm
      key={initialToken || 'request'}
      initialToken={initialToken}
    />
  );
}

function ForgotPasswordForm({ initialToken }) {
  const router = useRouter();
  const [step, setStep] = useState(initialToken ? 'reset' : 'request'); // 'request' | 'reset' | 'done'
  const [identifier, setIdentifier] = useState('');
  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleRequestReset = async () => {
    setError('');
    if (!identifier.trim()) {
      setError('Vui lòng nhập email hoặc số điện thoại đã đăng ký.');
      return;
    }

    try {
      setSubmitting(true);
      await authApi.forgotPassword(identifier);
      setStep('reset');
    } catch (err) {
      setError(getAuthErrorMessage(err, 'forgot'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    setError('');
    if (!token.trim()) {
      setError('Vui lòng nhập mã xác thực từ email.');
      return;
    }
    if (newPassword.length < 12 || newPassword.length > 72) {
      setError('Mật khẩu mới cần từ 12 đến 72 ký tự theo yêu cầu bảo mật.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    try {
      setSubmitting(true);
      await authApi.resetPassword({ token, newPassword });
      setStep('done');
    } catch (err) {
      setError(getAuthErrorMessage(err, 'reset'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white">
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border px-4">
        <Pressable
          onPress={() => {
            if (step === 'reset' && !initialToken) {
              setError('');
              setStep('request');
              return;
            }
            if (router.canGoBack()) {
              router.back();
            } else {
              router.replace('/(auth)/login');
            }
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
        >
          <ChevronLeft size={20} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Khôi phục mật khẩu
        </Text>
        <View className="w-9" />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 28, paddingBottom: 32 }}
        >
          {step === 'done' ? (
            <View className="items-center pt-8">
              <View className="h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
                <CheckCircle2 size={36} color="#10A048" />
              </View>
              <Text className="mt-4 text-center text-xl font-bold text-taca-text-main">
                Đặt lại mật khẩu thành công!
              </Text>
              <Text className="mt-2 text-center text-sm leading-5 text-taca-text-muted">
                Bạn có thể đăng nhập ngay bằng mật khẩu mới vừa thiết lập.
              </Text>
              <View className="mt-6 w-full">
                <Button
                  title="Quay lại đăng nhập"
                  onPress={() => {
                    if (typeof router.dismissTo === 'function') {
                      router.dismissTo('/(auth)/login');
                    } else if (router.canGoBack()) {
                      router.back();
                    } else {
                      router.replace('/(auth)/login');
                    }
                  }}
                />
              </View>
            </View>
          ) : (
            <>
              <View className="mb-5 h-14 w-14 items-center justify-center rounded-2xl bg-taca-buyer-light">
                {step === 'request' ? (
                  <Mail size={26} color="#0068A0" />
                ) : (
                  <KeyRound size={26} color="#0068A0" />
                )}
              </View>

              <Text className="text-xl font-bold text-taca-text-main">
                {step === 'request'
                  ? 'Quên mật khẩu?'
                  : 'Nhập mã xác thực & mật khẩu mới'}
              </Text>
              <Text className="mt-1.5 text-sm leading-5 text-taca-text-muted">
                {step === 'request'
                  ? 'Nhập email hoặc số điện thoại đã đăng ký để nhận hướng dẫn đặt lại mật khẩu.'
                  : 'Nhập mã xác thực bạn vừa nhận trong email và thiết lập mật khẩu mới.'}
              </Text>

              {error ? (
                <View className="mt-4 flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
                  <AlertCircle size={18} color="#E11D48" />
                  <Text className="flex-1 text-xs leading-5 text-taca-sale">{error}</Text>
                </View>
              ) : null}

              {step === 'request' ? (
                <View className="mt-6 gap-4">
                  <Input
                    label="Email hoặc Số điện thoại"
                    value={identifier}
                    onChangeText={setIdentifier}
                    placeholder="minhanh@taca.vn hoặc 0909 123 456"
                    keyboardType="email-address"
                    leftIcon={<Mail size={18} color="#64748B" />}
                  />
                  <Button
                    title="Gửi mã xác thực"
                    onPress={handleRequestReset}
                    loading={submitting}
                  />
                  <Button
                    title="Tôi đã có mã xác thực"
                    variant="outline"
                    onPress={() => {
                      setError('');
                      setStep('reset');
                    }}
                  />
                </View>
              ) : (
                <View className="mt-6 gap-4">
                  <Input
                    label="Mã xác thực"
                    value={token}
                    onChangeText={setToken}
                    placeholder="Dán mã xác thực từ email"
                    leftIcon={<KeyRound size={18} color="#64748B" />}
                  />
                  <Input
                    label="Mật khẩu mới"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    placeholder="Tối thiểu 12 ký tự gồm chữ & số"
                    secureTextEntry
                    showPasswordToggle
                    leftIcon={<Lock size={18} color="#64748B" />}
                  />
                  <Input
                    label="Xác nhận mật khẩu mới"
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    placeholder="Nhập lại mật khẩu mới"
                    secureTextEntry
                    showPasswordToggle
                    leftIcon={<Lock size={18} color="#64748B" />}
                  />
                  <Button
                    title="Xác nhận & Đổi mật khẩu"
                    onPress={handleResetPassword}
                    loading={submitting}
                  />
                  <Button
                    title="Gửi lại mã / Đổi email"
                    variant="outline"
                    disabled={submitting}
                    onPress={() => {
                      setError('');
                      setStep('request');
                    }}
                  />
                </View>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
