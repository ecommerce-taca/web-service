import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Store,
  Users,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { accountListsApi } from '../../src/features/account/services/account-lists.api';
import { catalogApi } from '../../src/features/home/services/catalog.api';
import { showAlert } from '../../src/lib/alert';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatCompactNumber, formatDateVi } from '../../src/lib/format';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function FollowingShopsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user, isAuthenticated } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const [failedLogoUrls, setFailedLogoUrls] = useState(() => ({}));

  const {
    data: followingData,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'following-shops', userScopeKey],
    queryFn: () => accountListsApi.getFollowingShopsWithMeta(),
    enabled: isAuthenticated,
  });

  const shops = followingData?.items || [];
  const isTruncated = Boolean(followingData?.truncated);
  const totalFollowing = Number(followingData?.total || 0);

  const unfollowMutation = useMutation({
    mutationFn: (shopId) => catalogApi.unfollowShop(shopId),
    onSuccess: (_data, shopId) => {
      queryClient.invalidateQueries({ queryKey: ['account', 'following-shops'] });
      if (shopId) {
        queryClient.invalidateQueries({ queryKey: ['shop', 'profile', String(shopId)] });
      }
    },
    onError: (err) => {
      showAlert(
        'Không thể bỏ theo dõi',
        getSafeErrorMessage(err, 'Không thể bỏ theo dõi cửa hàng lúc này. Vui lòng thử lại.')
      );
    },
  });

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
            Shop đang theo dõi
          </Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<Store size={26} color="#4038C8" />}
          title="Vui lòng đăng nhập"
          description="Đăng nhập để xem danh sách gian hàng bạn đang theo dõi."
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
          Shop đang theo dõi
        </Text>
        <View className="w-11" />
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải danh sách cửa hàng..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải danh sách cửa hàng"
          message={getSafeErrorMessage(error, 'Vui lòng thử lại sau.')}
          onRetry={refetch}
        />
      ) : shops.length === 0 ? (
        <EmptyState
          icon={<Store size={26} color="#4038C8" />}
          title="Chưa theo dõi cửa hàng nào"
          description="Theo dõi các gian hàng chính hãng để cập nhật sản phẩm mới và mã giảm giá độc quyền."
          actionLabel="Khám phá ngay"
          onAction={() => router.replace('/(tabs)')}
        />
      ) : (
        <FlatList
          className="flex-1"
          data={shops}
          keyExtractor={(shop) => String(shop.id)}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          ListHeaderComponent={
            isTruncated ? (
              <View className="flex-row items-start gap-2 rounded-card border border-amber-200 bg-amber-50 p-3">
                <AlertCircle size={16} color="#D97706" />
                <Text className="flex-1 text-xs leading-5 text-amber-900">
                  {totalFollowing > 1000
                    ? `Đang hiển thị 1.000 / ${totalFollowing.toLocaleString('vi-VN')} gian hàng đang theo dõi đầu tiên (đạt giới hạn tải hiện tại). Danh sách có thể chưa đầy đủ.`
                    : 'Đang hiển thị tối đa 1.000 gian hàng đang theo dõi đầu tiên. Danh sách có thể chưa đầy đủ.'}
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
          renderItem={({ item: shop }) => (
            <View className="rounded-card border border-taca-border bg-white p-4">
              <Pressable
                onPress={() => router.push(`/shop/${shop.id}`)}
                className="flex-row items-center gap-3"
              >
                <View className="h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-taca-buyer-light">
                  {shop.logo_url && !failedLogoUrls[shop.logo_url] ? (
                    <Image
                      source={{ uri: shop.logo_url }}
                      contentFit="cover"
                      cachePolicy="memory-disk"
                      style={{ width: '100%', height: '100%' }}
                      onError={() =>
                        setFailedLogoUrls((prev) => ({ ...prev, [shop.logo_url]: true }))
                      }
                    />
                  ) : (
                    <Text className="text-sm font-bold text-taca-buyer">
                      {shop.initials || String(shop.name || 'S').slice(0, 2).toUpperCase()}
                    </Text>
                  )}
                </View>

                <View className="flex-1">
                  <View className="flex-row items-center gap-1.5">
                    <Text
                      numberOfLines={1}
                      className="text-sm font-bold text-taca-text-main"
                    >
                      {shop.name}
                    </Text>
                    {shop.is_official ? (
                      <CheckCircle2 size={14} color="#0068A0" />
                    ) : null}
                  </View>

                  <View className="mt-1 flex-row items-center gap-2">
                    {Number(shop.followers_count) > 0 ? (
                      <View className="flex-row items-center gap-1">
                        <Users size={12} color="#64748B" />
                        <Text className="text-xs text-taca-text-muted">
                          {formatCompactNumber(shop.followers_count)} người theo dõi
                        </Text>
                      </View>
                    ) : shop.followed_at ? (
                      <Text className="text-xs text-taca-text-muted">
                        Theo dõi từ {formatDateVi(shop.followed_at)}
                      </Text>
                    ) : null}
                    {shop.is_official ? (
                      <Badge label="Chính hãng" variant="info" />
                    ) : null}
                  </View>
                </View>

                <ChevronRight size={18} color="#94A3B8" />
              </Pressable>

              <View className="mt-3 flex-row gap-2.5 border-t border-slate-100 pt-3">
                <View className="flex-1">
                  <Button
                    title="Xem gian hàng"
                    size="sm"
                    variant="secondary"
                    onPress={() => router.push(`/shop/${shop.id}`)}
                  />
                </View>
                <View className="flex-1">
                  <Button
                    title="Bỏ theo dõi"
                    size="sm"
                    variant="outline"
                    loading={
                      unfollowMutation.isPending &&
                      unfollowMutation.variables === shop.id
                    }
                    onPress={() => unfollowMutation.mutate(shop.id)}
                  />
                </View>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}
