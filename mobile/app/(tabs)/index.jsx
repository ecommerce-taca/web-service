import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Bell,
  Heart,
  Home as HomeIcon,
  MapPin,
  MessageCircle,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  Star,
  Ticket,
} from 'lucide-react-native';
import {
  Badge,
  BrandLogo,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { catalogApi } from '../../src/features/home/services/catalog.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';

const formatPriceVnd = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Liên hệ';
  return `${numeric.toLocaleString('vi-VN')}đ`;
};

const formatSoldCount = (count) => {
  const numeric = Number(count);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Mới mở bán';
  if (numeric >= 1000) {
    return `Đã bán ${(numeric / 1000).toFixed(1).replace('.', ',')}k`;
  }
  return `Đã bán ${numeric}`;
};

const getTagStyle = (tag) => {
  if (tag === 'MALL') return 'bg-taca-buyer';
  if (tag === 'HOT') return 'bg-amber-600';
  if (tag === 'NEW') return 'bg-taca-success';
  return 'bg-taca-sale';
};

const QUICK_CATEGORIES = [
  { label: 'Điện tử', icon: Sparkles, bg: 'bg-taca-buyer-light', color: '#0068A0' },
  { label: 'Thời trang', icon: Heart, bg: 'bg-rose-50', color: '#E11D48' },
  { label: 'Gia dụng', icon: HomeIcon, bg: 'bg-emerald-50', color: '#10A048' },
  { label: 'Voucher', icon: Ticket, bg: 'bg-amber-50', color: '#D97706' },
];

export default function HomeScreen() {
  const router = useRouter();
  const { requireAuth } = useAuth();
  const [likedIds, setLikedIds] = useState(() => new Set());

  const {
    data: products = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['home', 'featured-products'],
    queryFn: () => catalogApi.getFeaturedProducts({ limit: 12 }),
  });

  const handleOpenChat = () => {
    requireAuth(
      () => {},
      {
        heading: 'Đăng nhập để nhắn tin với Shop',
        title: 'Tin nhắn cửa hàng & Hỗ trợ Taca',
        subtitle: 'Trao đổi trực tiếp về sản phẩm và đơn hàng của bạn',
      }
    );
  };

  const handleToggleWishlist = (product) => {
    requireAuth(
      () => {
        setLikedIds((prev) => {
          const next = new Set(prev);
          if (next.has(product.id)) {
            next.delete(product.id);
          } else {
            next.add(product.id);
          }
          return next;
        });
      },
      {
        heading: 'Đăng nhập để lưu yêu thích',
        title: product.name,
        subtitle: 'Lưu sản phẩm yêu thích để theo dõi giảm giá nhanh chóng',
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
            <View className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-2.5 py-1.5">
              <MapPin size={13} color="#0068A0" />
              <Text className="text-[11px] font-bold text-taca-buyer">TP.HCM</Text>
            </View>

            <Pressable
              onPress={handleOpenChat}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Tin nhắn"
              className="h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
            >
              <MessageCircle size={19} color="#0F172A" />
            </Pressable>

            <Pressable
              onPress={handleOpenChat}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel="Thông báo"
              className="h-10 w-10 items-center justify-center rounded-control bg-taca-surface"
            >
              <Bell size={19} color="#0F172A" />
            </Pressable>
          </View>
        </View>

        <Pressable
          onPress={() => router.push('/search')}
          accessibilityRole="button"
          accessibilityLabel="Tìm kiếm sản phẩm"
          className="h-11 flex-row items-center justify-between rounded-card border border-taca-border bg-taca-surface px-3.5"
        >
          <View className="flex-row items-center gap-2">
            <Search size={17} color="#0068A0" />
            <Text className="text-sm text-taca-text-muted">
              Tìm sản phẩm, thương hiệu, cửa hàng...
            </Text>
          </View>
          <View className="h-7 w-7 items-center justify-center rounded-control border border-taca-border bg-white">
            <SlidersHorizontal size={14} color="#0F172A" />
          </View>
        </Pressable>
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 32, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refetch}
            tintColor="#0068A0"
            colors={['#0068A0']}
          />
        }
      >
        {/* Hero Banner */}
        <View className="mb-4 flex-row items-center justify-between rounded-panel bg-taca-buyer p-4">
          <View className="flex-1 pr-3">
            <Badge label="SIÊU SALE 12.12" variant="sale" className="bg-taca-sale" />
            <Text className="mt-2 text-base font-bold text-white">
              Giảm đến 40% Đồ Công Nghệ
            </Text>
            <Text className="mt-0.5 text-xs text-sky-100">
              Freeship 0đ · Áp thêm Voucher 150K
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/(tabs)/deals')}
            className="h-10 items-center justify-center rounded-control bg-white px-3.5"
          >
            <Text className="text-xs font-bold text-taca-buyer">Săn ngay</Text>
          </Pressable>
        </View>

        {/* Quick Categories */}
        <View className="mb-5 flex-row items-center justify-around rounded-card border border-taca-border bg-white px-2 py-3">
          {QUICK_CATEGORIES.map((cat) => {
            const IconComp = cat.icon;
            return (
              <Pressable
                key={cat.label}
                onPress={() => router.push('/search')}
                className="items-center gap-1.5 px-2"
              >
                <View className={`h-10 w-10 items-center justify-center rounded-card ${cat.bg}`}>
                  <IconComp size={19} color={cat.color} />
                </View>
                <Text className="text-[11px] font-semibold text-taca-text-main">
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View className="mb-3 flex-row items-center justify-between">
          <Text className="text-base font-bold text-taca-text-main">
            Gợi ý hôm nay
          </Text>
          <Text className="text-xs font-semibold text-taca-buyer">
            Kéo xuống để làm mới
          </Text>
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
            {products.map((product) => {
              const isLiked = likedIds.has(product.id);
              const hasOriginalPrice =
                Number(product.originalPrice) > Number(product.price);
              return (
                <View
                  key={product.id}
                  className="w-[48.5%] overflow-hidden rounded-card border border-taca-border bg-white"
                >
                  <View className="relative h-36 w-full bg-slate-100">
                    {product.image ? (
                      <Image
                        source={{ uri: product.image }}
                        style={{ width: '100%', height: '100%' }}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <View className="flex-1 items-center justify-center">
                        <ShoppingBag size={28} color="#94A3B8" />
                      </View>
                    )}

                    {product.tag ? (
                      <View
                        className={`absolute left-2 top-2 rounded-md px-1.5 py-0.5 ${getTagStyle(product.tag)}`}
                      >
                        <Text className="text-[10px] font-bold text-white">
                          {product.tag}
                        </Text>
                      </View>
                    ) : null}

                    <Pressable
                      onPress={() => handleToggleWishlist(product)}
                      hitSlop={6}
                      accessibilityRole="button"
                      accessibilityLabel={isLiked ? 'Bỏ yêu thích' : 'Lưu yêu thích'}
                      className="absolute right-2 top-2 h-7 w-7 items-center justify-center rounded-full bg-white/90"
                    >
                      <Heart
                        size={14}
                        color={isLiked ? '#E11D48' : '#64748B'}
                        fill={isLiked ? '#E11D48' : 'none'}
                      />
                    </Pressable>
                  </View>

                  <View className="p-2.5">
                    <Text
                      numberOfLines={2}
                      className="min-h-[34px] text-xs font-semibold leading-4 text-taca-text-main"
                    >
                      {product.name}
                    </Text>

                    <View className="mt-1.5 flex-row flex-wrap items-baseline gap-1.5">
                      <Text className="text-sm font-bold text-taca-sale">
                        {formatPriceVnd(product.price)}
                      </Text>
                      {hasOriginalPrice ? (
                        <Text className="text-[10px] text-slate-400 line-through">
                          {formatPriceVnd(product.originalPrice)}
                        </Text>
                      ) : null}
                    </View>

                    <View className="mt-1.5 flex-row items-center justify-between">
                      <View className="flex-row items-center gap-0.5">
                        <Star size={11} color="#D97706" fill="#D97706" />
                        <Text className="text-[11px] font-semibold text-taca-text-main">
                          {product.rating ? Number(product.rating).toFixed(1) : '5.0'}
                        </Text>
                      </View>
                      <Text numberOfLines={1} className="text-[10px] text-taca-text-muted">
                        {formatSoldCount(product.soldCount)}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
