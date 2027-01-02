import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Bell,
  Headphones,
  Laptop,
  MapPin,
  MessageCircle,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Ticket,
} from 'lucide-react-native';
import { ProductCard } from '../../src/components/ProductCard';
import {
  Badge,
  BrandLogo,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { catalogApi } from '../../src/features/home/services/catalog.api';
import { useUnreadNotificationCount } from '../../src/features/notifications/hooks/useNotifications';
import { useUnreadChatCount } from '../../src/features/messages/hooks/useUnreadChatCount';
import { useWishlist } from '../../src/features/products/hooks/useWishlist';
import { useMobileRecommendations } from '../../src/features/recommendations/hooks/useMobileRecommendations';
import {
  trackMobileRecommendationClick,
  trackMobileRecommendationImpression,
} from '../../src/features/recommendations/services/telemetry';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';

const QUICK_CAT_STYLES = [
  { icon: Sparkles, bg: 'bg-taca-buyer-light', color: '#0068A0' },
  { icon: Headphones, bg: 'bg-rose-50', color: '#E11D48' },
  { icon: Laptop, bg: 'bg-emerald-50', color: '#10A048' },
];

export default function HomeScreen() {
  const router = useRouter();
  const { requireAuth } = useAuth();
  const { isLiked, toggleWishlist } = useWishlist();
  const { unreadCount } = useUnreadNotificationCount();
  const { unreadChatCount } = useUnreadChatCount();

  const {
    data: categories = [],
    isLoading: isCategoriesLoading,
    isRefetching: isCategoriesRefetching,
    isError: isCategoriesError,
    refetch: refetchCategories,
  } = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: () => catalogApi.getCategories(),
  });

  const quickCategories = [
    ...categories.slice(0, 3).map((cat, idx) => ({
      label: cat.name,
      categoryId: cat.id,
      ...QUICK_CAT_STYLES[idx % QUICK_CAT_STYLES.length],
    })),
    {
      label: 'Deal Hot',
      categoryId: null,
      icon: Ticket,
      bg: 'bg-amber-50',
      color: '#D97706',
    },
  ];

  const {
    items: products,
    requestId: recRequestId,
    source: recSource,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useMobileRecommendations({
    placement: 'HOME',
    limit: 12,
    fallbackToCatalog: true,
  });

  useEffect(() => {
    if (recSource !== 'recommendation' || !products.length) return;
    products.forEach((product, index) => {
      const meta = product?._recMeta;
      trackMobileRecommendationImpression({
        skuId: meta?.skuId || product.id,
        productId: meta?.productId || product.id,
        categoryId: meta?.categoryId || product.categoryId,
        shopId: meta?.shopId || product.shopId,
        placement: 'HOME',
        requestId: recRequestId,
        rankPosition: meta?.rankPosition || index + 1,
      });
    });
  }, [products, recRequestId, recSource]);

  const handleOpenChat = () => {
    requireAuth(
      () => {
        router.push('/messages');
      },
      {
        heading: 'Đăng nhập để nhắn tin với Shop',
        title: 'Tin nhắn cửa hàng & Hỗ trợ Taca',
        subtitle: 'Trao đổi trực tiếp về sản phẩm và đơn hàng của bạn',
      }
    );
  };

  const handleOpenNotifications = () => {
    requireAuth(
      () => {
        router.push('/notifications');
      },
      {
        heading: 'Đăng nhập để xem Thông báo',
        title: 'Thông báo đơn hàng & Ưu đãi',
        subtitle: 'Cập nhật trạng thái vận chuyển và mã giảm giá mới nhất',
      }
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Light Clean Header matching Penpot 05 - Home Storefront */}
      <View className="border-b border-taca-border bg-white px-4 pb-3 pt-2">
        <View className="mb-2.5 flex-row items-center justify-between">
          <BrandLogo height={24} />

          <View className="flex-row items-center gap-2">
            <Pressable
              onPress={() =>
                requireAuth(
                  () => router.push('/account/addresses'),
                  {
                    heading: 'Đăng nhập để quản lý địa chỉ',
                    title: 'Sổ địa chỉ nhận hàng',
                    subtitle: 'Thiết lập địa chỉ giao hàng mặc định trên toàn quốc',
                  }
                )
              }
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Sổ địa chỉ giao hàng"
              className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-2.5 py-1.5"
            >
              <MapPin size={13} color="#0068A0" />
              <Text className="text-[11px] font-bold text-taca-buyer">Toàn quốc</Text>
            </Pressable>

            <Pressable
              onPress={handleOpenChat}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Tin nhắn"
              className="relative h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
            >
              <MessageCircle size={19} color="#0F172A" />
              {unreadChatCount > 0 ? (
                <View className="absolute right-1 top-1 min-w-[16px] items-center justify-center rounded-full bg-taca-sale px-1 py-0.5">
                  <Text className="text-[9px] font-bold text-white">
                    {unreadChatCount > 99 ? '99+' : unreadChatCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>

            <Pressable
              onPress={handleOpenNotifications}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Thông báo"
              className="relative h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
            >
              <Bell size={19} color="#0F172A" />
              {unreadCount > 0 ? (
                <View className="absolute right-1 top-1 min-w-[16px] items-center justify-center rounded-full bg-taca-sale px-1 py-0.5">
                  <Text className="text-[9px] font-bold text-white">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>

        <View className="h-11 flex-row items-center justify-between rounded-card border border-taca-border bg-taca-surface pl-3.5 pr-1.5">
          <Pressable
            onPress={() => router.push('/search')}
            accessibilityRole="button"
            accessibilityLabel="Tìm kiếm sản phẩm"
            className="h-full flex-1 flex-row items-center gap-2"
          >
            <Search size={17} color="#0068A0" />
            <Text
              numberOfLines={1}
              className="flex-1 text-sm text-taca-text-muted"
            >
              Tìm sản phẩm, thương hiệu, cửa hàng...
            </Text>
          </Pressable>
          <Pressable
            onPress={() =>
              router.push({ pathname: '/search', params: { openFilter: '1' } })
            }
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Mở bộ lọc nhanh"
            className="h-8 w-8 items-center justify-center rounded-control border border-taca-border bg-white"
          >
            <SlidersHorizontal size={14} color="#0F172A" />
          </Pressable>
        </View>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 32, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching || isCategoriesRefetching}
            onRefresh={() => {
              refetch();
              refetchCategories();
            }}
            tintColor="#0068A0"
            colors={['#0068A0']}
          />
        }
      >
        {/* Hero Banner */}
        <View className="mb-4 flex-row items-center justify-between rounded-panel bg-taca-buyer p-4">
          <View className="flex-1 pr-3">
            <Badge
              label="ƯU ĐÃI NỔI BẬT"
              variant="sale"
              className="bg-taca-sale"
              textClassName="text-white"
            />
            <Text className="mt-2 text-base font-bold text-white">
              Khám phá ưu đãi hôm nay
            </Text>
            <Text className="mt-0.5 text-xs text-sky-100">
              Săn mã giảm giá & sản phẩm chính hãng
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/(tabs)/deals')}
            accessibilityRole="button"
            accessibilityLabel="Xem ưu đãi hôm nay"
            className="h-11 items-center justify-center rounded-control bg-white px-3.5"
          >
            <Text className="text-xs font-bold text-taca-buyer">Săn ngay</Text>
          </Pressable>
        </View>

        {/* Quick Categories (đồng bộ từ BE /categories) */}
        <View className="mb-5 rounded-card border border-taca-border bg-white px-2 py-3">
          {isCategoriesLoading ? (
            <View className="flex-row items-center justify-around py-1">
              {[0, 1, 2, 3].map((idx) => (
                <View key={idx} className="flex-1 items-center gap-1.5 px-1">
                  <View className="h-10 w-10 rounded-card bg-slate-100" />
                  <View className="h-2.5 w-12 rounded bg-slate-100" />
                </View>
              ))}
            </View>
          ) : isCategoriesError ? (
            <View className="flex-row items-center justify-between px-2 py-1">
              <Text className="flex-1 text-xs text-taca-text-muted">
                Không thể tải danh mục nổi bật lúc này.
              </Text>
              <Pressable
                onPress={() => refetchCategories()}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Thử lại tải danh mục"
                className="rounded-control bg-taca-buyer-light px-3 py-1.5"
              >
                <Text className="text-xs font-bold text-taca-buyer">Thử lại</Text>
              </Pressable>
            </View>
          ) : (
            <View className="flex-row items-center justify-around">
              {quickCategories.map((cat) => {
                const IconComp = cat.icon;
                return (
                  <Pressable
                    key={cat.categoryId || cat.label}
                    onPress={() => {
                      if (cat.categoryId) {
                        router.push({
                          pathname: '/search',
                          params: { category: cat.categoryId },
                        });
                      } else {
                        router.push('/(tabs)/deals');
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={cat.label}
                    className="flex-1 items-center gap-1.5 px-1"
                  >
                    <View className={`h-10 w-10 items-center justify-center rounded-card ${cat.bg}`}>
                      <IconComp size={19} color={cat.color} />
                    </View>
                    <Text
                      numberOfLines={1}
                      className="text-[11px] font-semibold text-taca-text-main"
                    >
                      {cat.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>

        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-base font-bold text-taca-text-main">
            Gợi ý hôm nay
          </Text>
          <Pressable
            onPress={() => router.push('/search')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Xem tất cả sản phẩm"
            className="active:opacity-70"
          >
            <Text className="text-xs font-semibold text-taca-buyer">
              Xem tất cả
            </Text>
          </Pressable>
        </View>

        {isLoading ? (
          <LoadingState message="Đang tải sản phẩm..." />
        ) : isError ? (
          <ErrorState
            title="Chưa thể tải danh sách sản phẩm"
            message={getSafeErrorMessage(
              error,
              'Không thể kết nối đến hệ thống. Vui lòng kiểm tra kết nối mạng và thử lại.'
            )}
            onRetry={refetch}
          />
        ) : products.length === 0 ? (
          <EmptyState
            icon={<ShoppingBag size={26} color="#0068A0" />}
            title="Chưa có sản phẩm nào"
            description="Kéo xuống để tải lại danh sách sản phẩm mới nhất từ hệ thống."
            actionLabel="Tải lại"
            onAction={refetch}
          />
        ) : (
          <View className="flex-row flex-wrap justify-between gap-y-3">
            {products.map((product, index) => (
              <ProductCard
                key={product.id}
                product={product}
                isLiked={isLiked(product.id)}
                onPress={(p) => {
                  if (recSource === 'recommendation') {
                    const meta = product?._recMeta;
                    trackMobileRecommendationClick({
                      skuId: meta?.skuId || product.id,
                      productId: meta?.productId || product.id,
                      categoryId: meta?.categoryId || product.categoryId,
                      shopId: meta?.shopId || product.shopId,
                      placement: 'HOME',
                      requestId: recRequestId,
                      rankPosition: meta?.rankPosition || index + 1,
                    });
                  }
                  router.push(`/product/${p.id}`);
                }}
                onToggleWishlist={toggleWishlist}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
