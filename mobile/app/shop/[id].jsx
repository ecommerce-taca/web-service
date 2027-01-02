import { useMemo, useState } from 'react';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Check,
  ChevronLeft,
  Clock,
  MapPin,
  MessageCircle,
  Package,
  Search,
  ShieldCheck,
  Star,
  Ticket,
  UserPlus,
} from 'lucide-react-native';
import { ProductCard } from '../../src/components/ProductCard';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { catalogApi } from '../../src/features/home/services/catalog.api';
import { flattenCategoryTree } from '../../src/features/home/services/catalog-mapper';
import { orderApi } from '../../src/features/orders/services/order.api';
import {
  generateMessageIdempotencyKey,
  mobileMessageApi,
  resolveShopConversationParticipantId,
} from '../../src/features/messages/services/message.api';
import { useWishlist } from '../../src/features/products/hooks/useWishlist';
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import { formatCompactNumber } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';

const SHOP_SORT_OPTIONS = [
  { id: '', label: 'Mặc định' },
  { id: 'newest', label: 'Mới nhất' },
  { id: 'price_asc', label: 'Giá thấp' },
  { id: 'price_desc', label: 'Giá cao' },
];

export default function ShopScreen() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const shopId = Array.isArray(id) ? id[0] : id;
  const queryClient = useQueryClient();
  const { requireAuth } = useAuth();

  const [activeTab, setActiveTab] = useState('products');
  const [sort, setSort] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [failedLogoUrl, setFailedLogoUrl] = useState(null);
  const [savedVouchers, setSavedVouchers] = useState(() => new Set());
  const { isLiked, toggleWishlist } = useWishlist();
  const [notice, setNotice] = useState('');
  const [openingChat, setOpeningChat] = useState(false);

  const {
    data: shop,
    isLoading: isLoadingShop,
    isRefetching: isRefetchingShop,
    isError: isShopError,
    error: shopError,
    refetch: refetchShop,
  } = useQuery({
    queryKey: ['shop', 'profile', shopId],
    queryFn: () => catalogApi.getShopProfile(shopId),
    enabled: Boolean(shopId),
  });

  const { data: categories = [] } = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: () => catalogApi.getCategories(),
  });

  const resolvedShopId = String(shop?.id || '').trim();

  const {
    data: liveShopVouchers = [],
    isRefetching: isRefetchingVouchers,
    refetch: refetchShopVouchers,
  } = useQuery({
    queryKey: ['shop', 'vouchers', resolvedShopId],
    queryFn: ({ signal }) =>
      orderApi.getAvailableVouchers(
        { scope: 'SHOP', shopId: resolvedShopId, status: 'AVAILABLE' },
        { signal }
      ),
    enabled: Boolean(resolvedShopId) && !isMockMode(),
  });

  const shopVouchers = useMemo(() => {
    if (isMockMode()) {
      return Array.isArray(shop?.vouchers) ? shop.vouchers : [];
    }
    return Array.isArray(liveShopVouchers) ? liveShopVouchers : [];
  }, [shop, liveShopVouchers]);

  const SHOP_PRODUCTS_PAGE_SIZE = 20;

  const {
    data: productsInfinite,
    isLoading: isLoadingProducts,
    isError: isProductsError,
    error: productsError,
    isRefetching,
    hasNextPage: hasMoreProducts,
    fetchNextPage: fetchMoreProducts,
    isFetchingNextPage: isLoadingMoreProducts,
    refetch: refetchProducts,
  } = useInfiniteQuery({
    queryKey: ['shop', 'products', resolvedShopId, sort, selectedCategoryId],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      catalogApi.getShopProductsPage(resolvedShopId, {
        sort,
        categoryId: selectedCategoryId,
        page: pageParam,
        size: SHOP_PRODUCTS_PAGE_SIZE,
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + (p?.items?.length || 0), 0);
      const total = Number(lastPage?.total ?? loaded);
      const lastLen = lastPage?.items?.length || 0;
      if (lastLen < SHOP_PRODUCTS_PAGE_SIZE || loaded >= total) return undefined;
      return allPages.length + 1;
    },
    enabled: Boolean(resolvedShopId),
  });

  const products = useMemo(() => {
    const pages = productsInfinite?.pages || [];
    const seen = new Set();
    const list = [];
    for (const p of pages) {
      for (const item of p?.items || []) {
        const key = String(item?.id || '');
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        list.push(item);
      }
    }
    return list;
  }, [productsInfinite]);

  const flatCategories = useMemo(
    () => flattenCategoryTree(categories),
    [categories]
  );

  const shopCategories = useMemo(() => {
    const cachedShopEntries = resolvedShopId
      ? queryClient.getQueriesData({
          queryKey: ['shop', 'products', resolvedShopId],
        })
      : [];
    const knownCategoryIds = new Set();
    for (const [, cached] of cachedShopEntries) {
      const pages = cached?.pages || [];
      for (const page of pages) {
        for (const item of page?.items || []) {
          if (item?.categoryId) knownCategoryIds.add(String(item.categoryId));
        }
      }
    }
    for (const item of products) {
      if (item?.categoryId) knownCategoryIds.add(String(item.categoryId));
    }
    if (knownCategoryIds.size === 0) return categories.slice(0, 12);
    const matched = flatCategories.filter((c) => knownCategoryIds.has(String(c.id)));
    return matched.length > 0 ? matched : categories.slice(0, 12);
  }, [categories, flatCategories, queryClient, resolvedShopId, products]);

  const totalProducts = Number(
    productsInfinite?.pages?.[productsInfinite.pages.length - 1]?.total ??
      products.length
  );

  const followMutation = useMutation({
    mutationFn: (currentlyFollowing) =>
      currentlyFollowing
        ? catalogApi.unfollowShop(shop.id)
        : catalogApi.followShop(shop.id),
    onSuccess: (_, wasFollowing) => {
      queryClient.invalidateQueries({ queryKey: ['shop', 'profile', shopId] });
      queryClient.invalidateQueries({ queryKey: ['account', 'following-shops'] });
      setNotice(
        wasFollowing
          ? `Đã bỏ theo dõi ${shop?.name}.`
          : `Đã theo dõi ${shop?.name}.`
      );
    },
    onError: (err) => {
      setNotice({
        type: 'error',
        text: getSafeErrorMessage(
          err,
          'Không thể cập nhật trạng thái theo dõi cửa hàng. Vui lòng thử lại.'
        ),
      });
    },
  });

  const handleToggleFollow = () => {
    if (!shop) return;
    requireAuth(
      () => {
        followMutation.mutate(Boolean(shop.is_following));
      },
      {
        heading: 'Đăng nhập để theo dõi cửa hàng',
        title: shop.name,
        subtitle: 'Nhận thông báo sớm về voucher độc quyền và sản phẩm mới',
      }
    );
  };

  const handleChatShop = () => {
    if (!shop || openingChat) return;
    requireAuth(
      async () => {
        if (openingChat) return;
        setOpeningChat(true);
        try {
          const shopIdStr = String(shop.id || shopId || '');
          const conv = await mobileMessageApi.createOrGetConversation(
            {
              type: 'BUYER_SELLER',
              participant_user_ids: [
                resolveShopConversationParticipantId({
                  shopId: shopIdStr,
                  sellerUserId: shop.owner_user_id || shop.seller_user_id,
                }),
              ],
              shop_id: shopIdStr,
              shop_name: shop.name || 'Gian hàng Taca',
              context_type: 'SHOP',
              context_id: shopIdStr,
              context_label: shop.name || 'Gian hàng Taca',
            },
            { idempotencyKey: generateMessageIdempotencyKey('conv') }
          );
          if (conv?.conversation_id) {
            router.push({
              pathname: '/messages/[id]',
              params: { id: conv.conversation_id, title: shop.name || 'Gian hàng Taca' },
            });
            return;
          }
          setNotice('Không thể mở cuộc trò chuyện lúc này. Vui lòng thử lại.');
        } catch (err) {
          setNotice(getSafeErrorMessage(err, 'Không thể mở cuộc trò chuyện lúc này.'));
        } finally {
          setOpeningChat(false);
        }
      },
      {
        heading: 'Đăng nhập để nhắn tin với Shop',
        title: shop.name,
        subtitle: 'Trao đổi trực tiếp về sản phẩm và chính sách bảo hành',
      }
    );
  };

  const handleSaveVoucher = async (voucher) => {
    if (!isMockMode()) {
      const code = String(voucher.code || '').trim();
      if (!code) return;
      try {
        await Clipboard.setStringAsync(code);
        setSavedVouchers((prev) => {
          const next = new Set(prev);
          next.add(voucher.id);
          return next;
        });
        setNotice(
          `Đã sao chép mã ${code}. Dán mã này tại màn hình Thanh toán để áp dụng ưu đãi của gian hàng.`
        );
      } catch {
        setNotice(
          `Không thể tự động sao chép. Vui lòng nhập thủ công mã ${code} ở bước Thanh toán.`
        );
      }
      return;
    }
    requireAuth(
      () => {
        setSavedVouchers((prev) => {
          const next = new Set(prev);
          next.add(voucher.id);
          return next;
        });
        setNotice(`Đã lưu mã giảm giá ${voucher.code} (${voucher.title}).`);
      },
      {
        heading: 'Đăng nhập để lưu Voucher của Shop',
        title: `${voucher.code} · ${voucher.title}`,
        subtitle: voucher.subtitle,
      }
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-buyer" edges={['top', 'bottom']}>
      {/* Brand Blue Shop Header matching Penpot 10 - Shop Storefront */}
      <View className="bg-taca-buyer px-3 pb-4 pt-2">
        <View className="flex-row items-center justify-between">
          <Pressable
            onPress={() => safeGoBack(router)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#FFFFFF" />
          </Pressable>

          <Text
            numberOfLines={1}
            className="flex-1 px-2 text-center text-sm font-bold text-white"
          >
            {shop?.is_official ? 'Gian hàng chính hãng' : shop?.name || 'Gian hàng'}
          </Text>

          <Pressable
            onPress={() =>
              router.push({
                pathname: '/search',
                params: {
                  shopId: String(shop?.id || shopId || ''),
                  shopName: shop?.name || '',
                },
              })
            }
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Tìm trong shop"
            className="h-11 w-11 items-center justify-center rounded-control"
          >
            <Search size={19} color="#FFFFFF" />
          </Pressable>
        </View>

        {shop ? (
          <View className="mt-2 px-1">
            <View className="flex-row items-center gap-3">
              <View className="h-14 w-14 items-center justify-center overflow-hidden rounded-full border-2 border-white/40 bg-white">
                {shop.logo_url && failedLogoUrl !== shop.logo_url ? (
                  <Image
                    source={{ uri: shop.logo_url }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                    cachePolicy="memory-disk"
                    onError={() => setFailedLogoUrl(shop.logo_url)}
                  />
                ) : (
                  <Text className="text-base font-bold text-taca-buyer">
                    {shop.initials || 'TC'}
                  </Text>
                )}
              </View>

              <View className="flex-1">
                <View className="flex-row flex-wrap items-center gap-1.5">
                  <Text
                    numberOfLines={1}
                    className="text-base font-bold text-white"
                  >
                    {shop.name}
                  </Text>
                  {shop.is_official ? (
                    <Badge
                      label="Taca Mall"
                      className="bg-white/25"
                      textClassName="text-white"
                    />
                  ) : null}
                </View>

                <View className="mt-1 flex-row flex-wrap items-center gap-2.5">
                  {Number(shop.rating) > 0 ? (
                    <View className="flex-row items-center gap-1">
                      <Star size={12} color="#FDE047" fill="#FDE047" />
                      <Text className="text-xs font-semibold text-white">
                        {Number(shop.rating).toFixed(1)}
                      </Text>
                    </View>
                  ) : (
                    <Text className="text-xs text-sky-100">Chưa có đánh giá</Text>
                  )}
                  <Text className="text-xs text-sky-100">
                    {formatCompactNumber(shop.followers_count)} người theo dõi
                  </Text>
                  {shop.response_rate ? (
                    <Text className="text-xs text-sky-100">
                      Phản hồi {shop.response_rate}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>

            {/* Follow & Chat CTAs */}
            <View className="mt-3.5 flex-row gap-2.5">
              <Pressable
                onPress={handleToggleFollow}
                disabled={followMutation.isPending}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel={
                  shop.is_following ? 'Bỏ theo dõi cửa hàng' : 'Theo dõi cửa hàng'
                }
                accessibilityState={{ selected: Boolean(shop.is_following) }}
                className={`h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-control ${
                  shop.is_following
                    ? 'border border-white/50 bg-white/15'
                    : 'bg-white'
                }`}
              >
                {shop.is_following ? (
                  <Check size={15} color="#FFFFFF" />
                ) : (
                  <UserPlus size={15} color="#0068A0" />
                )}
                <Text
                  className={`text-xs font-bold ${
                    shop.is_following ? 'text-white' : 'text-taca-buyer'
                  }`}
                >
                  {shop.is_following ? 'Đang theo dõi' : 'Theo dõi Shop'}
                </Text>
              </Pressable>

              <Pressable
                onPress={handleChatShop}
                disabled={openingChat}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityLabel="Chat với cửa hàng"
                className="h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-control border border-white/50 bg-white/10"
              >
                <MessageCircle size={15} color="#FFFFFF" />
                <Text className="text-xs font-bold text-white">
                  {openingChat ? 'Đang mở...' : 'Chat ngay'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : null}
      </View>

      <View className="flex-1 bg-taca-surface">
      {isLoadingShop ? (
        <LoadingState message="Đang tải gian hàng..." />
      ) : isShopError || !shop ? (
        <ErrorState
          title="Không thể tải thông tin cửa hàng"
          message={getSafeErrorMessage(
            shopError,
            'Vui lòng kiểm tra kết nối mạng và thử lại.'
          )}
          onRetry={refetchShop}
        />
      ) : (
        <>
          {/* Shop Tabs */}
          <View
            accessibilityRole="tablist"
            className="flex-row border-b border-taca-border bg-white px-4"
          >
            <Pressable
              onPress={() => setActiveTab('products')}
              accessibilityRole="tab"
              accessibilityLabel="Sản phẩm của gian hàng"
              accessibilityState={{ selected: activeTab === 'products' }}
              className={`mr-6 border-b-2 py-3 active:opacity-75 ${
                activeTab === 'products'
                  ? 'border-taca-buyer'
                  : 'border-transparent'
              }`}
            >
              <Text
                className={`text-sm font-bold ${
                  activeTab === 'products'
                    ? 'text-taca-buyer'
                    : 'text-taca-text-muted'
                }`}
              >
                {isLoadingProducts ? 'Sản phẩm' : `Sản phẩm (${totalProducts})`}
              </Text>
            </Pressable>

            <Pressable
              onPress={() => setActiveTab('about')}
              accessibilityRole="tab"
              accessibilityLabel="Giới thiệu gian hàng"
              accessibilityState={{ selected: activeTab === 'about' }}
              className={`border-b-2 py-3 active:opacity-75 ${
                activeTab === 'about'
                  ? 'border-taca-buyer'
                  : 'border-transparent'
              }`}
            >
              <Text
                className={`text-sm font-bold ${
                  activeTab === 'about'
                    ? 'text-taca-buyer'
                    : 'text-taca-text-muted'
                }`}
              >
                Giới thiệu
              </Text>
            </Pressable>
          </View>

          {notice ? (
            <View
              className={`mx-4 mt-3 flex-row items-center justify-between rounded-card border px-3.5 py-2.5 ${
                typeof notice === 'object' && notice.type === 'error'
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-taca-buyer-border bg-taca-buyer-light'
              }`}
            >
              <Text
                className={`flex-1 pr-2 text-xs font-medium ${
                  typeof notice === 'object' && notice.type === 'error'
                    ? 'text-taca-sale'
                    : 'text-taca-buyer'
                }`}
              >
                {typeof notice === 'object' ? notice.text : notice}
              </Text>
              <Pressable
                onPress={() => setNotice('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Đóng thông báo"
              >
                <Text
                  className={`text-xs font-bold ${
                    typeof notice === 'object' && notice.type === 'error'
                      ? 'text-taca-sale'
                      : 'text-taca-buyer'
                  }`}
                >
                  Đóng
                </Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView
            className="flex-1"
            contentContainerStyle={{ padding: 16, paddingBottom: 32, flexGrow: 1 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefetching || isRefetchingShop || isRefetchingVouchers}
                onRefresh={() => {
                  refetchShop();
                  refetchProducts();
                  if (!isMockMode()) refetchShopVouchers();
                }}
                tintColor="#0068A0"
                colors={['#0068A0']}
              />
            }
          >

            {/* Shop Vouchers */}
            {shopVouchers.length > 0 ? (
              <View className="mb-4">
                <View className="mb-2 flex-row items-center gap-1.5">
                  <Ticket size={15} color="#0068A0" />
                  <Text className="text-sm font-bold text-taca-text-main">
                    Voucher của Shop
                  </Text>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 10 }}
                >
                  {shopVouchers.map((voucher) => {
                    const isSaved = savedVouchers.has(voucher.id);
                    return (
                      <View
                        key={voucher.id}
                        className="w-60 flex-row items-center justify-between rounded-card border border-taca-buyer-border bg-taca-buyer-light p-3"
                      >
                        <View className="flex-1 pr-2">
                          <Text className="text-xs font-bold text-taca-buyer">
                            {voucher.title}
                          </Text>
                          <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                            {voucher.subtitle}
                          </Text>
                          <Text className="mt-1 text-[10px] font-bold text-taca-text-main">
                            Mã: {voucher.code}
                          </Text>
                        </View>

                        <Pressable
                          onPress={() => handleSaveVoucher(voucher)}
                          disabled={isSaved && isMockMode()}
                          className={`rounded-control px-3 py-1.5 ${
                            isSaved ? 'bg-slate-200' : 'bg-taca-buyer'
                          }`}
                        >
                          <Text
                            className={`text-[11px] font-bold ${
                              isSaved ? 'text-slate-600' : 'text-white'
                            }`}
                          >
                            {isSaved
                              ? isMockMode()
                                ? 'Đã lưu'
                                : 'Đã chép'
                              : isMockMode()
                                ? 'Lưu'
                                : 'Chép mã'}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            {activeTab === 'products' ? (
              <View>
                {/* Sort Pills */}
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="mb-3"
                  contentContainerStyle={{ gap: 8 }}
                >
                  {SHOP_SORT_OPTIONS.map((opt) => {
                    const active = sort === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        onPress={() => setSort(opt.id)}
                        className={`rounded-pill border px-3.5 py-1.5 ${
                          active
                            ? 'border-taca-buyer bg-taca-buyer-light'
                            : 'border-taca-border bg-white'
                        }`}
                      >
                        <Text
                          className={`text-xs font-semibold ${
                            active ? 'text-taca-buyer' : 'text-taca-text-muted'
                          }`}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>

                {categories.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    className="mb-3"
                    contentContainerStyle={{ gap: 8 }}
                  >
                    <Pressable
                      onPress={() => setSelectedCategoryId('')}
                      className={`rounded-pill border px-3 py-1.5 ${
                        !selectedCategoryId
                          ? 'border-taca-buyer bg-taca-buyer-light'
                          : 'border-taca-border bg-white'
                      }`}
                    >
                      <Text
                        className={`text-xs font-semibold ${
                          !selectedCategoryId ? 'text-taca-buyer' : 'text-taca-text-muted'
                        }`}
                      >
                        Tất cả danh mục
                      </Text>
                    </Pressable>
                    {shopCategories.slice(0, 12).map((cat) => {
                      const active = selectedCategoryId === cat.id;
                      return (
                        <Pressable
                          key={cat.id}
                          onPress={() => setSelectedCategoryId(active ? '' : cat.id)}
                          className={`rounded-pill border px-3 py-1.5 ${
                            active
                              ? 'border-taca-buyer bg-taca-buyer-light'
                              : 'border-taca-border bg-white'
                          }`}
                        >
                          <Text
                            className={`text-xs font-semibold ${
                              active ? 'text-taca-buyer' : 'text-taca-text-muted'
                            }`}
                          >
                            {cat.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {isLoadingProducts ? (
                  <LoadingState message="Đang tải sản phẩm của Shop..." />
                ) : isProductsError ? (
                  <ErrorState
                    title="Không thể tải sản phẩm của Shop"
                    message={getSafeErrorMessage(
                      productsError,
                      'Kết nối không ổn định. Vui lòng thử lại.'
                    )}
                    onRetry={refetchProducts}
                  />
                ) : products.length === 0 ? (
                  <EmptyState
                    icon={<Package size={26} color="#0068A0" />}
                    title={
                      selectedCategoryId
                        ? 'Không có sản phẩm thuộc danh mục này'
                        : 'Shop chưa có sản phẩm nào'
                    }
                    description={
                      selectedCategoryId
                        ? 'Thử chọn danh mục khác hoặc xem toàn bộ sản phẩm hiện có của gian hàng.'
                        : 'Quay lại sau để khám phá các mặt hàng mới từ gian hàng này.'
                    }
                    actionLabel={
                      selectedCategoryId
                        ? 'Xem tất cả sản phẩm của Shop'
                        : 'Khám phá sản phẩm khác'
                    }
                    onAction={() =>
                      selectedCategoryId
                        ? setSelectedCategoryId('')
                        : router.replace('/(tabs)')
                    }
                  />
                ) : (
                  <View>
                    <View className="flex-row flex-wrap justify-between gap-y-3">
                      {products.map((product) => (
                        <ProductCard
                          key={product.id}
                          product={product}
                          isLiked={isLiked(product.id)}
                          onPress={(p) => router.push(`/product/${p.id}`)}
                          onToggleWishlist={toggleWishlist}
                        />
                      ))}
                    </View>
                    {hasMoreProducts ? (
                      <View className="mt-4">
                        <Button
                          title={
                            isLoadingMoreProducts
                              ? 'Đang tải thêm...'
                              : `Xem thêm sản phẩm (${products.length}/${totalProducts})`
                          }
                          variant="outline"
                          disabled={isLoadingMoreProducts}
                          onPress={() => fetchMoreProducts()}
                        />
                      </View>
                    ) : null}
                  </View>
                )}
              </View>
            ) : (
              /* About Shop Tab */
              <View className="gap-3">
                <View className="rounded-card border border-taca-border bg-white p-4">
                  <Text className="text-sm font-bold text-taca-text-main">
                    Giới thiệu gian hàng
                  </Text>
                  <Text className="mt-2 text-xs leading-5 text-slate-600">
                    {shop.description ||
                      'Gian hàng đối tác chính thức trên hệ thống thương mại điện tử Taca.'}
                  </Text>
                </View>

                <View className="gap-3 rounded-card border border-taca-border bg-white p-4">
                  <Text className="text-sm font-bold text-taca-text-main">
                    Thông tin hoạt động
                  </Text>

                  <View className="flex-row items-start gap-2.5">
                    <MapPin size={15} color="#0068A0" style={{ marginTop: 1 }} />
                    <Text className="flex-1 text-xs leading-4 text-slate-700">
                      Kho giao hàng: <Text className="font-semibold">{shop.location || 'Chưa cập nhật'}</Text>
                    </Text>
                  </View>

                  <View className="flex-row items-start gap-2.5">
                    <Clock size={15} color="#0068A0" style={{ marginTop: 1 }} />
                    <Text className="flex-1 text-xs leading-4 text-slate-700">
                      Trạng thái: <Text className="font-semibold">{shop.response_time || 'Hoạt động gần đây'}</Text>
                    </Text>
                  </View>

                  <View className="flex-row items-start gap-2.5">
                    <ShieldCheck size={15} color="#10A048" style={{ marginTop: 1 }} />
                    <Text className="flex-1 text-xs leading-4 text-slate-700">
                      Đơn vị vận hành:{' '}
                      <Text className="font-semibold">
                        {shop.business_name || shop.name}
                      </Text>
                    </Text>
                  </View>
                </View>
              </View>
            )}
          </ScrollView>
        </>
      )}
      </View>
    </SafeAreaView>
  );
}
