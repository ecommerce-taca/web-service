import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, Heart } from 'lucide-react-native';
import { ProductCard } from '../../src/components/ProductCard';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/ui';
import { accountListsApi } from '../../src/features/account/services/account-lists.api';
import { useWishlist } from '../../src/features/products/hooks/useWishlist';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function WishlistScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const { isLiked, toggleWishlist } = useWishlist();
  const invalidateTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (invalidateTimerRef.current) {
        clearTimeout(invalidateTimerRef.current);
        invalidateTimerRef.current = null;
      }
    };
  }, []);

  const {
    data: products = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'wishlist-products', userScopeKey],
    queryFn: () => accountListsApi.getWishlistProducts(),
  });

  const handleToggle = (product) => {
    toggleWishlist(product);
    if (invalidateTimerRef.current) {
      clearTimeout(invalidateTimerRef.current);
    }
    invalidateTimerRef.current = setTimeout(() => {
      invalidateTimerRef.current = null;
      queryClient.invalidateQueries({ queryKey: ['account', 'wishlist-products', userScopeKey] });
    }, 300);
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Sản phẩm yêu thích
        </Text>
        <View className="w-11" />
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải danh sách yêu thích..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải sản phẩm yêu thích"
          message={getSafeErrorMessage(error, 'Vui lòng thử lại sau.')}
          onRetry={refetch}
        />
      ) : products.length === 0 ? (
        <EmptyState
          icon={<Heart size={26} color="#E11D48" />}
          title="Chưa có sản phẩm yêu thích"
          description="Nhấn biểu tượng trái tim trên sản phẩm bất kỳ để lưu và theo dõi giá."
          actionLabel="Khám phá sản phẩm"
          onAction={() => router.replace('/(tabs)')}
        />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
        >
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {products.map((product) => (
              <View key={product.id} style={{ width: '48.5%' }}>
                <ProductCard
                  product={product}
                  isLiked={isLiked(product.id)}
                  onToggleLike={() => handleToggle(product)}
                  onPress={() => router.push(`/product/${product.id}`)}
                />
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
