import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ShoppingCart } from 'lucide-react-native';
import { EmptyState } from '../../src/components/ui';

export default function CartScreen() {
  const router = useRouter();

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="border-b border-taca-border bg-white px-4 py-3.5">
        <Text className="text-lg font-bold text-taca-text-main">Giỏ hàng</Text>
      </View>

      <EmptyState
        icon={<ShoppingCart size={26} color="#0A68FF" />}
        title="Giỏ hàng đang trống"
        description="Khám phá sản phẩm nổi bật trên Taca và thêm vào giỏ hàng để đặt mua nhanh chóng."
        actionLabel="Khám phá ngay"
        onAction={() => router.replace('/(tabs)')}
      />
    </SafeAreaView>
  );
}
