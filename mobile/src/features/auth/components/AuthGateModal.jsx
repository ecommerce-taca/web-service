import { useRouter } from 'expo-router';
import { Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Mail, ShoppingCart, X } from 'lucide-react-native';
import { BrandLogo, Button } from '../../../components/ui';

export function AuthGateModal({
  visible,
  context,
  onClose,
  onDismiss,
  onNavigateToAuth,
}) {
  const router = useRouter();
  const handleDismiss = onDismiss || onClose;
  const handleProceedToAuth = onNavigateToAuth || onClose;

  const handleOpenLogin = () => {
    handleProceedToAuth?.();
    router.push('/(auth)/login');
  };

  const handleOpenRegister = () => {
    handleProceedToAuth?.();
    router.push('/(auth)/register');
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={handleDismiss}
    >
      <View className="flex-1 justify-end bg-slate-900/50">
        <Pressable
          className="flex-1"
          onPress={handleDismiss}
          accessibilityRole="button"
          accessibilityLabel="Đóng hộp thoại đăng nhập"
        />

        <SafeAreaView
          edges={['bottom']}
          className="rounded-t-[24px] bg-white px-5 pb-6 pt-3"
        >
          {/* Handle */}
          <View className="mb-4 items-center">
            <View className="h-1 w-11 rounded-full bg-slate-300" />
          </View>

          {/* Header */}
          <View className="mb-4 flex-row items-center justify-between">
            <BrandLogo height={22} />
            <Pressable
              onPress={handleDismiss}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Đóng"
              className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
            >
              <X size={18} color="#64748B" />
            </Pressable>
          </View>

          {/* Preserved Context Banner */}
          {context?.title ? (
            <View className="mb-4 flex-row items-center gap-3 rounded-card border border-taca-border bg-taca-surface p-3">
              <View className="h-11 w-11 items-center justify-center rounded-control bg-taca-buyer-light">
                <ShoppingCart size={20} color="#0068A0" />
              </View>
              <View className="flex-1">
                <Text numberOfLines={1} className="text-xs font-bold text-taca-text-main">
                  {context.title}
                </Text>
                {context.subtitle ? (
                  <Text numberOfLines={1} className="mt-0.5 text-[11px] text-taca-text-muted">
                    {context.subtitle}
                  </Text>
                ) : null}
              </View>
            </View>
          ) : null}

          <Text className="text-lg font-bold text-taca-text-main">
            {context?.heading || 'Đăng nhập để tiếp tục mua sắm'}
          </Text>
          <Text className="mt-1 text-sm leading-5 text-taca-text-muted">
            Giỏ hàng và vị trí trang hiện tại của bạn sẽ được giữ nguyên vẹn sau khi đăng nhập.
          </Text>

          <View className="mt-5 gap-3">
            <Button
              title="Đăng nhập bằng Email / SĐT"
              variant="primary"
              onPress={handleOpenLogin}
              icon={<Mail size={17} color="#FFFFFF" />}
            />
          </View>

          <View className="mt-5 flex-row items-center justify-center gap-1.5">
            <Text className="text-sm text-taca-text-muted">Chưa có tài khoản Taca?</Text>
            <Pressable onPress={handleOpenRegister} hitSlop={8}>
              <Text className="text-sm font-bold text-taca-buyer">Đăng ký ngay</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </View>
    </Modal>
  );
}
