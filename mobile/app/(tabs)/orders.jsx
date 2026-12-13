import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Package } from 'lucide-react-native';
import { EmptyState } from '../../src/components/ui';

export default function OrdersScreen() {
  const router = useRouter();

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="border-b border-taca-border bg-white px-4 py-3.5">
        <Text className="text-lg font-bold text-taca-text-main">Đơn hàng của tôi</Text>
      </View>

      <EmptyState
        icon={<Package size={26} color="#0A68FF" />}
        title="Chưa có đơn hàng nào"
        description="Đăng nhập và đặt đơn hàng đầu tiên để theo dõi trạng thái vận chuyển và thanh toán VNPAY."
        actionLabel="Mua sắm ngay"
        onAction={() => router.replace('/(tabs)')}
      />
    </SafeAreaView>
  );
}
