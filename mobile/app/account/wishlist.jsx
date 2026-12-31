import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertCircle, ChevronLeft, Heart } from 'lucide-react-native';
import { ProductCard } from '../../src/components/ProductCard';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/ui';
import { accountListsApi } from '../../src/features/account/services/account-lists.api';
import { useWishlist } from '../../src/features/products/hooks/useWishlist';
import { getSafeErrorMessage } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function WishlistScreen() {
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const { isLiked, toggleWishlist } = useWishlist();

  const {
    data: wishlistData,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'wishlist-products', userScopeKey],
    queryFn: () => accountListsApi.getWishlistProductsWithMeta(),
    enabled: isAuthenticated,
  });

  const products = wishlistData?.items || [];
  const isTruncated = Boolean(wishlistData?.truncated);
  const totalFavorites = Number(wishlistData?.total || 0);

  const handleToggle = (product) => {
    toggleWishlist(product);
  };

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
            Sản phẩm yêu thích
          </Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<Heart size={26} color="#E11D48" />}
          title="Vui lòng đăng nhập"
          description="Đăng nhập để xem danh sách sản phẩm yêu thích của bạn."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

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
        <FlatList
          className="flex-1"
          data={products}
          numColumns={2}
          keyExtractor={(product) => String(product.id)}
          contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
          columnWrapperStyle={{ justifyContent: 'space-between', marginBottom: 12 }}
          ListHeaderComponent={
            isTruncated ? (
              <View className="mb-3 flex-row items-start gap-2 rounded-card border border-amber-200 bg-amber-50 p-3">
                <AlertCircle size={16} color="#D97706" />
                <Text className="flex-1 text-xs leading-5 text-amber-900">
                  {totalFavorites > 1000
                    ? `Đang hiển thị 1.000 / ${totalFavorites.toLocaleString('vi-VN')} sản phẩm yêu thích đầu tiên (đạt giới hạn tải hiện tại). Danh sách có thể chưa đầy đủ.`
                    : 'Đang hiển thị tối đa 1.000 sản phẩm yêu thích đầu tiên. Danh sách có thể chưa đầy đủ.'}
                </Text>
              </View>
            ) : null
          }
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
          renderItem={({ item: product }) => (
            <ProductCard
              product={product}
              isLiked={isLiked(product.id)}
              onToggleWishlist={() => handleToggle(product)}
              onPress={() => router.push(`/product/${product.id}`)}
            />
          )}
        />
      )}
    </SafeAreaView>
  );
}
