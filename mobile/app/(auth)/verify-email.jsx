import { useEffect, useState } from 'react';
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
  Check,
  CheckCircle2,
  ChevronLeft,
  KeyRound,
  Mail,
  RefreshCw,
} from 'lucide-react-native';
import { Button, Input } from '../../src/components/ui';
import { authApi } from '../../src/features/auth/services/auth.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';

export default function VerifyEmailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { clearPendingAuthAction } = useAuth();

  const targetEmail = typeof params?.email === 'string' ? params.email : '';
  const deepLinkToken =
    typeof params?.t === 'string' && params.t
      ? params.t
      : typeof params?.token === 'string'
        ? params.token
        : '';

  const [token, setToken] = useState(deepLinkToken);
  const [status, setStatus] = useState(deepLinkToken ? 'verifying' : 'idle'); // 'idle' | 'verifying' | 'verified'
  const [error, setError] = useState('');
  const [resendMessage, setResendMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    return () => {
      authApi.clearPendingVerification();
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  useEffect(() => {
    if (!deepLinkToken) return undefined;
    let cancelled = false;

    authApi
      .verifyEmail(deepLinkToken)
      .then(() => {
        if (!cancelled) {
          setError('');
          setStatus('verified');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStatus('idle');
          setError(
            getSafeErrorMessage(
              err,
              'Liên kết hoặc mã xác thực không hợp lệ hoặc đã hết hạn.'
            )
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [deepLinkToken]);

  const handleVerify = async () => {
    const cleanCode = String(token).trim();
    if (!cleanCode) {
      setError('Vui lòng nhập mã xác thực từ email.');
      return;
    }

    try {
      setError('');
      setStatus('verifying');
      await authApi.verifyEmail(cleanCode);
      setStatus('verified');
    } catch (err) {
      setStatus('idle');
      setError(
        getSafeErrorMessage(
          err,
          'Liên kết hoặc mã xác thực không hợp lệ hoặc đã hết hạn.'
        )
      );
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    setError('');
    setResendMessage('');
    try {
      setResending(true);
      await authApi.resendVerificationEmail(targetEmail);
      setResendMessage('Đã gửi lại email xác minh mới. Vui lòng kiểm tra hộp thư.');
      setCooldown(60);
    } catch (err) {
      setError(
        getSafeErrorMessage(err, 'Chưa thể gửi lại email xác minh lúc này.')
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-white">
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border px-4">
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
        >
          <ChevronLeft size={20} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">Xác minh Email</Text>
        <Pressable
          onPress={() => {
            clearPendingAuthAction();
            router.replace('/(tabs)');
          }}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Bỏ qua xác minh email lúc này"
        >
          <Text className="text-xs font-bold text-taca-buyer">Để sau</Text>
        </Pressable>
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 28, paddingBottom: 32 }}
        >
        {status === 'verified' ? (
          <View className="items-center pt-6">
            <View className="h-16 w-16 items-center justify-center rounded-full bg-emerald-50">
              <CheckCircle2 size={36} color="#10A048" />
            </View>
            <Text className="mt-4 text-center text-xl font-bold text-taca-text-main">
              Xác minh email thành công!
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-taca-text-muted">
              Tài khoản của bạn đã sẵn sàng để đặt hàng và thanh toán trên Taca.
            </Text>
            <View className="mt-6 w-full">
              <Button
                title="Đăng nhập ngay"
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
          <View className="items-center">
            <View className="h-20 w-20 items-center justify-center rounded-full border border-taca-buyer-border bg-taca-buyer-light">
              <Mail size={34} color="#0068A0" />
            </View>

            <Text className="mt-5 text-center text-xl font-bold text-taca-text-main">
              Kiểm tra hộp thư của bạn
            </Text>
            <Text className="mt-2 text-center text-sm leading-5 text-taca-text-muted">
              {targetEmail
                ? `Liên kết xác minh (hiệu lực 30 phút) đã được gửi tới ${targetEmail}.`
                : 'Liên kết xác minh (hiệu lực 30 phút) đã được gửi tới email đăng ký của bạn.'}
            </Text>

            {/* Verification guidance card */}
            <View className="mt-5 w-full rounded-card border border-taca-buyer-border bg-taca-buyer-light p-4">
              <Text className="mb-2 text-xs font-bold text-taca-buyer">
                Lưu ý khi kích hoạt tài khoản:
              </Text>
              {[
                'Mở email từ Taca và bấm liên kết xác minh hoặc nhập mã bên dưới',
                'Kiểm tra mục Thư rác (Spam) nếu chưa thấy email trong 1–2 phút',
                'Sau khi xác minh xong, đăng nhập để đồng bộ giỏ hàng và đặt mua',
              ].map((line) => (
                <View key={line} className="mt-1.5 flex-row items-center gap-2">
                  <Check size={14} color="#0068A0" strokeWidth={2.5} />
                  <Text className="flex-1 text-xs text-slate-700">{line}</Text>
                </View>
              ))}
            </View>

            {error ? (
              <View className="mt-4 w-full flex-row items-start gap-2 rounded-card border border-rose-200 bg-rose-50 p-3">
                <AlertCircle size={18} color="#E11D48" />
                <Text className="flex-1 text-xs leading-5 text-taca-sale">{error}</Text>
              </View>
            ) : null}

            {resendMessage ? (
              <View className="mt-4 w-full rounded-card bg-emerald-50 p-3">
                <Text className="text-xs text-emerald-700">{resendMessage}</Text>
              </View>
            ) : null}

            <View className="mt-5 w-full gap-3">
              <Input
                label="Hoặc nhập mã xác thực từ email"
                value={token}
                onChangeText={setToken}
                placeholder="Dán mã xác thực"
                leftIcon={<KeyRound size={17} color="#64748B" />}
              />
              <Button
                title="Xác minh ngay"
                onPress={() => handleVerify()}
                loading={status === 'verifying'}
              />
              <Button
                title={
                  cooldown > 0
                    ? `Gửi lại email sau ${cooldown}s`
                    : 'Gửi lại email xác minh'
                }
                variant="outline"
                disabled={cooldown > 0}
                loading={resending}
                onPress={handleResend}
                icon={<RefreshCw size={16} color="#0F172A" />}
              />
            </View>
          </View>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
