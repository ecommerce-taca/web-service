import { useEffect, useState } from 'react';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Heart,
  MessageCircle,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Star,
  Store,
  Truck,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { useMobileProductDetail } from '../../src/features/products/hooks/useMobileProductDetail';
import { MobileRecommendationSection } from '../../src/features/recommendations/components/MobileRecommendationSection';
import {
  generateMessageIdempotencyKey,
  mobileMessageApi,
  resolveShopConversationParticipantId,
} from '../../src/features/messages/services/message.api';
import { useAuth } from '../../src/providers/AuthProvider';
import {
  formatStockLabel,
  SkuBottomSheet,
} from '../../src/features/products/components/SkuBottomSheet';
import { getSafeErrorMessage } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import {
  formatCompactNumber,
  formatDateVi,
  formatPriceVnd,
  formatSoldCount,
} from '../../src/lib/format';

const REVIEW_FILTERS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'media', label: 'Có hình ảnh' },
  { id: '5', label: '5 sao' },
  { id: '4', label: '4 sao' },
  { id: '3', label: '3 sao' },
  { id: '2', label: '2 sao' },
  { id: '1', label: '1 sao' },
];

export default function ProductDetailScreen() {
  const { width: screenWidth } = useWindowDimensions();
  const { requireAuth } = useAuth();
  const [openingChat, setOpeningChat] = useState(false);
  const [previewReviewImage, setPreviewReviewImage] = useState('');
  const [failedImages, setFailedImages] = useState({});
  const {
    product,
    defaultSku,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
    router,
    activeImageIndex,
    setActiveImageIndex,
    skuSheetState,
    setSkuSheetState,
    totalBadgeCount,
    reviewFilter,
    setReviewFilter,
    actionToast,
    setActionToast,
    reviewData,
    isReviewsLoading,
    isReviewsError,
    reviewsError,
    refetchReviews,
    hasMoreReviews,
    loadMoreReviews,
    isLoadingMoreReviews,
    selectedAttrs,
    quantity,
    handleChangeAttrs,
    handleChangeQuantity,
    activePrice,
    activeOriginalPrice,
    activeDiscountPercent,
    variantAttributes,
    specAttributes,
    activeStock,
    activeStockStatus,
    isOutOfStock,
    selectedLabel,
    openSkuSheet,
    handleConfirmSku,
    isLiked,
    handleToggleWishlist,
    gallery,
  } = useMobileProductDetail();

  useEffect(() => {
    if (!actionToast?.text) return undefined;
    const timer = setTimeout(() => {
      setActionToast({ type: 'success', text: '', showCartLink: false });
    }, 4500);
    return () => clearTimeout(timer);
  }, [actionToast?.text, setActionToast]);

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Sticky Top Header */}
      <View className="flex-row items-center justify-between border-b border-taca-border bg-white px-3 py-2">
        <Pressable
          onPress={() => safeGoBack(router)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>

        <Text
          numberOfLines={1}
          className="flex-1 px-2 text-center text-sm font-bold text-taca-text-main"
        >
          Chi tiết sản phẩm
        </Text>

        <View className="flex-row items-center gap-1">
          <Pressable
            onPress={() => router.push('/search')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Tìm kiếm"
            className="h-10 w-10 items-center justify-center rounded-control"
          >
            <Search size={19} color="#0F172A" />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/cart')}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Giỏ hàng"
            className="relative h-10 w-10 items-center justify-center rounded-control"
          >
            <ShoppingCart size={19} color="#0F172A" />
            {totalBadgeCount > 0 ? (
              <View className="absolute right-1 top-1 min-w-[16px] items-center justify-center rounded-full bg-taca-sale px-1 py-0.5">
                <Text className="text-[9px] font-bold text-white">
                  {totalBadgeCount > 99 ? '99+' : totalBadgeCount}
                </Text>
              </View>
            ) : null}
          </Pressable>
        </View>
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải thông tin sản phẩm..." />
      ) : isError || !product ? (
        <ErrorState
          title="Không thể tải thông tin sản phẩm"
          message={getSafeErrorMessage(
            error,
            'Vui lòng kiểm tra kết nối mạng và thử lại.'
          )}
          onRetry={refetch}
        />
      ) : (
        <>
          {actionToast.text ? (
            <View
              className={`mx-4 mt-2 flex-row items-start justify-between gap-2 rounded-card border px-3.5 py-2.5 ${
                actionToast.type === 'error'
                  ? 'border-rose-200 bg-rose-50'
                  : 'border-emerald-200 bg-emerald-50'
              }`}
            >
              {actionToast.type === 'error' ? (
                <AlertCircle size={16} color="#E11D48" />
              ) : (
                <CheckCircle2 size={16} color="#10A048" />
              )}
              <View className="flex-1">
                <Text
                  className={`text-xs leading-5 ${
                    actionToast.type === 'error'
                      ? 'text-taca-sale'
                      : 'text-emerald-800'
                  }`}
                >
                  {actionToast.text}
                </Text>
                {actionToast.showCartLink ? (
                  <Pressable
                    onPress={() => router.push('/(tabs)/cart')}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Xem giỏ hàng ngay"
                    className="mt-1 self-start active:opacity-70"
                  >
                    <Text className="text-xs font-bold text-taca-buyer underline">
                      Xem giỏ hàng ngay
                    </Text>
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                onPress={() =>
                  setActionToast({ type: 'success', text: '', showCartLink: false })
                }
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Đóng thông báo"
                className="active:opacity-70"
              >
                <Text
                  className={`text-xs font-bold ${
                    actionToast.type === 'error'
                      ? 'text-taca-sale'
                      : 'text-emerald-700'
                  }`}
                >
                  Đóng
                </Text>
              </Pressable>
            </View>
          ) : null}

          <ScrollView
            className="flex-1"
            contentContainerStyle={{ paddingBottom: 24 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefetching}
                onRefresh={() => {
                  refetch();
                  refetchReviews();
                }}
                tintColor="#0068A0"
                colors={['#0068A0']}
              />
            }
          >

            {/* Swipeable Image Gallery */}
            <View className="relative bg-white">
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                scrollEventThrottle={16}
                onScroll={(event) => {
                  const idx = Math.round(
                    event.nativeEvent.contentOffset.x / Math.max(screenWidth, 1)
                  );
                  if (idx !== activeImageIndex && idx >= 0 && idx < gallery.length) {
                    setActiveImageIndex(idx);
                  }
                }}
                onMomentumScrollEnd={(event) => {
                  const idx = Math.round(
                    event.nativeEvent.contentOffset.x / Math.max(screenWidth, 1)
                  );
                  setActiveImageIndex(idx);
                }}
              >
                {gallery.length > 0 ? (
                  gallery.map((uri, index) => (
                    <View
                      key={`${uri}-${index}`}
                      style={{ width: screenWidth, height: 320 }}
                      className="bg-slate-100"
                    >
                      {!failedImages[uri] ? (
                        <Image
                          source={{ uri }}
                          style={{ width: '100%', height: '100%' }}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [uri]: true }))
                          }
                        />
                      ) : (
                        <View className="flex-1 items-center justify-center">
                          <ShoppingBag size={42} color="#94A3B8" />
                        </View>
                      )}
                    </View>
                  ))
                ) : (
                  <View
                    style={{ width: screenWidth, height: 320 }}
                    className="items-center justify-center bg-slate-100"
                  >
                    <ShoppingBag size={42} color="#94A3B8" />
                  </View>
                )}
              </ScrollView>

              {gallery.length > 1 ? (
                <View className="absolute bottom-3 right-3 rounded-pill bg-black/55 px-2.5 py-1">
                  <Text className="text-[11px] font-bold text-white">
                    {activeImageIndex + 1} / {gallery.length}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Price & Core Info */}
            <View className="border-b border-taca-border bg-white px-4 pb-4 pt-4">
              <View className="flex-row items-center justify-between">
                <View className="flex-row flex-wrap items-baseline gap-2">
                  <Text className="text-2xl font-bold text-taca-sale">
                    {formatPriceVnd(activePrice)}
                  </Text>
                  {activeOriginalPrice > activePrice ? (
                    <Text className="text-sm text-slate-400 line-through">
                      {formatPriceVnd(activeOriginalPrice)}
                    </Text>
                  ) : null}
                  {activeDiscountPercent > 0 ? (
                    <Badge
                      label={`-${activeDiscountPercent}%`}
                      variant="sale"
                    />
                  ) : null}
                </View>

                <Pressable
                  onPress={handleToggleWishlist}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={isLiked ? 'Bỏ yêu thích' : 'Lưu yêu thích'}
                  accessibilityState={{ selected: isLiked }}
                  className="h-10 w-10 items-center justify-center rounded-full bg-taca-surface active:opacity-75"
                >
                  <Heart
                    size={20}
                    color={isLiked ? '#E11D48' : '#64748B'}
                    fill={isLiked ? '#E11D48' : 'none'}
                  />
                </Pressable>
              </View>

              <View className="mt-2.5 flex-row flex-wrap items-center gap-1.5">
                {product.isOfficial ? (
                  <Badge label="Taca Mall" variant="brand" />
                ) : null}
                {product.brand ? (
                  <Badge label={product.brand} variant="neutral" />
                ) : null}
                {product.taxRateBps !== null && product.taxRateBps !== undefined ? (
                  <Badge
                    label={`Đã gồm VAT ${Number((product.taxRateBps / 100).toFixed(1))}%`}
                    variant="info"
                  />
                ) : null}
              </View>

              <Text className="mt-2 text-base font-bold leading-6 text-taca-text-main">
                {product.name}
              </Text>

              <View className="mt-2.5 flex-row items-center gap-3">
                {Number(product.rating) > 0 ? (
                  <View className="flex-row items-center gap-1">
                    <Star size={14} color="#D97706" fill="#D97706" />
                    <Text className="text-xs font-bold text-taca-text-main">
                      {Number(product.rating).toFixed(1)}
                    </Text>
                    <Text className="text-xs text-taca-text-muted">
                      ({product.reviewCount || 0} đánh giá)
                    </Text>
                  </View>
                ) : (
                  <Text className="text-xs text-taca-text-muted">
                    Chưa có đánh giá
                  </Text>
                )}
                <View className="h-3 w-[1px] bg-slate-200" />
                <Text className="text-xs font-medium text-taca-text-muted">
                  {formatSoldCount(product.soldCount)}
                </Text>
              </View>
            </View>

            {/* SKU Selector Row / Stock Status Bar */}
            {variantAttributes.length > 0 ? (
              <Pressable
                onPress={() => openSkuSheet('cart')}
                className="mt-2.5 flex-row items-center justify-between border-y border-taca-border bg-white px-4 py-3.5"
              >
                <View className="flex-1 pr-3">
                  <Text className="text-xs font-semibold text-taca-text-muted">
                    Phân loại đang chọn
                  </Text>
                  <Text
                    numberOfLines={1}
                    className="mt-0.5 text-sm font-bold text-taca-text-main"
                  >
                    {selectedLabel || 'Chọn phân loại sản phẩm'}
                  </Text>
                  <Text
                    className={`mt-0.5 text-xs font-medium ${
                      isOutOfStock
                        ? 'text-taca-sale'
                        : activeStockStatus === 'LOW_STOCK' ||
                            activeStockStatus === 'STALE'
                          ? 'text-amber-600'
                          : activeStockStatus === 'UNKNOWN'
                            ? 'text-taca-text-muted'
                            : 'text-taca-success'
                    }`}
                  >
                    {formatStockLabel({
                      stock: activeStock,
                      stockStatus: activeStockStatus,
                      isOutOfStock,
                    })}
                    {!isOutOfStock ? ` · Số lượng: ${quantity}` : ''}
                  </Text>
                </View>
                <View className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1.5">
                  <Text className="text-xs font-bold text-taca-buyer">Đổi</Text>
                  <ChevronRight size={14} color="#0068A0" />
                </View>
              </Pressable>
            ) : (
              <View className="mt-2.5 flex-row items-center justify-between border-y border-taca-border bg-white px-4 py-3">
                <Text className="text-xs font-semibold text-taca-text-muted">
                  Tình trạng kho
                </Text>
                <View className="flex-row items-center gap-2">
                  <Text
                    className={`text-xs font-bold ${
                      isOutOfStock
                        ? 'text-taca-sale'
                        : activeStockStatus === 'LOW_STOCK' ||
                            activeStockStatus === 'STALE'
                          ? 'text-amber-600'
                          : activeStockStatus === 'UNKNOWN'
                            ? 'text-taca-text-muted'
                            : 'text-taca-success'
                    }`}
                  >
                    {formatStockLabel({
                      stock: activeStock,
                      stockStatus: activeStockStatus,
                      isOutOfStock,
                    })}
                  </Text>
                  {activeStockStatus === 'STALE' || activeStockStatus === 'UNKNOWN' ? (
                    <Pressable
                      onPress={() => refetch()}
                      disabled={isRefetching}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel="Làm mới tồn kho"
                      className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-2.5 py-1"
                    >
                      <RefreshCw size={12} color="#0068A0" />
                      <Text className="text-[11px] font-bold text-taca-buyer">
                        {isRefetching ? 'Đang tải...' : 'Làm mới'}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            )}

            {specAttributes.length > 0 ? (
              <View className="mt-2.5 border-y border-taca-border bg-white px-4 py-3.5">
                <Text className="mb-2 text-xs font-bold text-taca-text-main">
                  Thông số kỹ thuật
                </Text>
                <View className="gap-1.5">
                  {specAttributes.map((spec) => (
                    <View
                      key={spec.key || spec.name}
                      className="flex-row justify-between gap-3"
                    >
                      <Text className="text-xs text-taca-text-muted">
                        {spec.name || spec.key}
                      </Text>
                      <Text className="flex-1 text-right text-xs font-semibold text-taca-text-main">
                        {Array.isArray(spec.values) && spec.values.length > 0
                          ? spec.values.join(', ')
                          : Array.isArray(spec.options)
                            ? spec.options.join(', ')
                            : String(spec.value || '')}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            {/* Shipping & Trust Bar */}
            <View className="mt-2.5 gap-2.5 border-y border-taca-border bg-white px-4 py-3.5">
              <View className="flex-row items-center gap-2.5">
                <Truck size={16} color="#0068A0" />
                <Text className="flex-1 text-xs text-taca-text-main">
                  <Text className="font-bold">Giao hàng toàn quốc</Text> · Tính
                  phí vận chuyển chính xác tại bước Thanh toán
                </Text>
              </View>
              <View className="flex-row items-center gap-2.5">
                <RotateCcw size={16} color="#10A048" />
                <Text className="flex-1 text-xs text-taca-text-main">
                  Đổi trả miễn phí trong 15 ngày · Kiểm tra hàng trước khi nhận
                </Text>
              </View>
              <View className="flex-row items-center gap-2.5">
                <ShieldCheck size={16} color="#10A048" />
                <Text className="flex-1 text-xs text-taca-text-main">
                  100% chính hãng · Bảo hành điện tử chính hãng toàn quốc
                </Text>
              </View>
            </View>

            {/* Shop Summary Card */}
            {product.shop ? (
              <View className="mt-2.5 border-y border-taca-border bg-white px-4 py-4">
                <View className="flex-row items-center justify-between gap-3">
                  <View className="flex-1 flex-row items-center gap-3">
                    <View className="h-12 w-12 items-center justify-center overflow-hidden rounded-full bg-taca-buyer">
                      {product.shop.logo_url ? (
                        <Image
                          source={{ uri: product.shop.logo_url }}
                          contentFit="cover"
                          style={{ width: '100%', height: '100%' }}
                        />
                      ) : (
                        <Text className="text-sm font-bold text-white">
                          {product.shop.initials || (product.shop.name || 'TC').slice(0, 2).toUpperCase()}
                        </Text>
                      )}
                    </View>
                    <View className="flex-1">
                      <View className="flex-row items-center gap-1.5">
                        <Text
                          numberOfLines={1}
                          className="text-sm font-bold text-taca-text-main"
                        >
                          {product.shop.name}
                        </Text>
                      </View>
                      {Number(product.shop.rating) > 0 ||
                      Number(product.shop.followers_count) > 0 ||
                      product.shop.response_rate ? (
                        <View className="mt-0.5 flex-row flex-wrap items-center gap-1">
                          {Number(product.shop.rating) > 0 ? (
                            <>
                              <Star size={11} color="#D97706" fill="#D97706" />
                              <Text className="text-xs text-taca-text-muted">
                                {Number(product.shop.rating).toFixed(1)}
                              </Text>
                            </>
                          ) : null}
                          {Number(product.shop.followers_count) > 0 ? (
                            <Text className="text-xs text-taca-text-muted">
                              {Number(product.shop.rating) > 0 ? '· ' : ''}
                              {formatCompactNumber(product.shop.followers_count)} theo dõi
                            </Text>
                          ) : null}
                          {product.shop.response_rate ? (
                            <Text className="text-xs text-taca-text-muted">
                              {Number(product.shop.rating) > 0 || Number(product.shop.followers_count) > 0
                                ? '· '
                                : ''}
                              Phản hồi {product.shop.response_rate}
                            </Text>
                          ) : null}
                        </View>
                      ) : (
                        <Text className="mt-0.5 text-xs text-taca-text-muted">
                          Gian hàng đối tác Taca
                        </Text>
                      )}
                    </View>
                  </View>

                  <Pressable
                    onPress={() => router.push(`/shop/${product.shop.id}`)}
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Xem gian hàng ${product.shop.name || ''}`}
                    className="min-h-[38px] flex-row items-center gap-1 rounded-control border border-taca-buyer px-3 py-2 active:opacity-75"
                  >
                    <Store size={14} color="#0068A0" />
                    <Text className="text-xs font-bold text-taca-buyer">
                      Xem Shop
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            {/* Description & Highlights */}
            {product.description || product.highlights?.length > 0 ? (
            <View className="mt-2.5 border-y border-taca-border bg-white px-4 py-4">
              <Text className="text-sm font-bold text-taca-text-main">
                Mô tả sản phẩm
              </Text>
              {product.description ? (
                <Text className="mt-2 text-xs leading-5 text-slate-600">
                  {product.description}
                </Text>
              ) : null}

              {product.highlights?.length > 0 ? (
                <View className="mt-3 gap-2 rounded-card bg-taca-surface p-3">
                  <Text className="text-xs font-bold text-taca-text-main">
                    Điểm nổi bật
                  </Text>
                  {product.highlights.map((bullet, idx) => (
                    <View key={idx} className="flex-row items-start gap-2">
                      <View className="mt-1.5 h-1.5 w-1.5 rounded-full bg-taca-buyer" />
                      <Text className="flex-1 text-xs leading-5 text-slate-600">
                        {bullet}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
            ) : null}

            {/* Reviews Section */}
            <View className="mt-2.5 border-y border-taca-border bg-white px-4 py-4">
              <View className="flex-row items-center justify-between">
                <Text className="text-sm font-bold text-taca-text-main">
                  Đánh giá sản phẩm
                </Text>
                <View className="flex-row items-center gap-1">
                  {Number(reviewData?.aggregate?.avg || product.rating) > 0 ? (
                    <>
                      <Star size={14} color="#D97706" fill="#D97706" />
                      <Text className="text-xs font-bold text-taca-text-main">
                        {Number(reviewData?.aggregate?.avg || product.rating).toFixed(1)}/5
                      </Text>
                      <Text className="text-xs text-taca-text-muted">
                        ({reviewData?.aggregate?.count ?? 0})
                      </Text>
                    </>
                  ) : (
                    <Text className="text-xs text-taca-text-muted">
                      Chưa có đánh giá
                    </Text>
                  )}
                </View>
              </View>

              {/* Review Filter Pills */}
              <View className="mt-3 flex-row flex-wrap gap-2">
                {REVIEW_FILTERS.map((f) => {
                  const active = reviewFilter === f.id;
                  return (
                    <Pressable
                      key={f.id}
                      onPress={() => setReviewFilter(f.id)}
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
                        {f.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {/* Review Cards */}
              {isReviewsLoading ? (
                <View className="mt-3 py-6">
                  <LoadingState message="Đang tải đánh giá sản phẩm..." />
                </View>
              ) : isReviewsError ? (
                <View className="mt-3">
                  <ErrorState
                    title="Không thể tải đánh giá"
                    message={getSafeErrorMessage(reviewsError, 'Không thể tải danh sách đánh giá lúc này.')}
                    onRetry={refetchReviews}
                  />
                </View>
              ) : !reviewData?.reviews || reviewData.reviews.length === 0 ? (
                <View className="mt-3">
                  <EmptyState
                    icon={<Star size={22} color="#94A3B8" />}
                    title={
                      reviewFilter !== 'all'
                        ? 'Chưa có đánh giá khớp bộ lọc'
                        : 'Sản phẩm chưa có đánh giá'
                    }
                    description={
                      reviewFilter !== 'all'
                        ? 'Thử bỏ lọc để xem tất cả nhận xét từ người mua.'
                        : 'Hãy là người đầu tiên chia sẻ cảm nhận sau khi mua hàng.'
                    }
                    actionLabel={reviewFilter !== 'all' ? 'Xem tất cả đánh giá' : undefined}
                    onAction={
                      reviewFilter !== 'all' ? () => setReviewFilter('all') : undefined
                    }
                  />
                </View>
              ) : (
                <View className="mt-4 gap-4">
                  {reviewData.reviews.map((rv) => (
                    <View
                      key={rv.id}
                      className="border-b border-slate-100 pb-4 last:border-b-0 last:pb-0"
                    >
                      <View className="flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-taca-text-main">
                          {rv.author_name}
                        </Text>
                        <Text className="text-[11px] text-taca-text-muted">
                          {formatDateVi(rv.created_at)}
                        </Text>
                      </View>

                      <View className="mt-1 flex-row items-center gap-2">
                        <View className="flex-row gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              size={11}
                              color={star <= rv.rating ? '#D97706' : '#CBD5E1'}
                              fill={star <= rv.rating ? '#D97706' : 'none'}
                            />
                          ))}
                        </View>
                        {rv.is_verified_purchase ? (
                          <Text className="text-[10px] font-semibold text-taca-success">
                            Đã mua hàng
                          </Text>
                        ) : null}
                      </View>

                      {rv.variant_label ? (
                        <Text className="mt-1 text-[11px] text-taca-text-muted">
                          Phân loại: {rv.variant_label}
                        </Text>
                      ) : null}

                      <Text className="mt-1.5 text-xs leading-5 text-slate-700">
                        {rv.comment}
                      </Text>

                      {Array.isArray(rv.media) && rv.media.length > 0 ? (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          className="mt-2"
                          contentContainerStyle={{ gap: 8 }}
                        >
                          {rv.media.map((uri, idx) => (
                            <Pressable
                              key={`${uri}-${idx}`}
                              onPress={() => setPreviewReviewImage(String(uri))}
                              accessibilityRole="button"
                              accessibilityLabel={`Xem ảnh đánh giá ${idx + 1}`}
                              className="h-16 w-16 overflow-hidden rounded-control bg-slate-100 active:opacity-80"
                            >
                              <Image
                                source={{ uri }}
                                style={{ width: '100%', height: '100%' }}
                                contentFit="cover"
                              />
                            </Pressable>
                          ))}
                        </ScrollView>
                      ) : null}

                      {rv.seller_reply ? (
                        <View className="mt-2.5 rounded-control bg-taca-surface p-2.5">
                          <View className="flex-row items-center justify-between gap-2">
                            <Text className="text-[11px] font-bold text-taca-buyer">
                              Phản hồi của Shop
                            </Text>
                            {rv.seller_reply_at ? (
                              <Text className="text-[10px] text-taca-text-muted">
                                {formatDateVi(rv.seller_reply_at)}
                              </Text>
                            ) : null}
                          </View>
                          <Text className="mt-0.5 text-xs leading-4 text-slate-600">
                            {rv.seller_reply}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ))}
                  {hasMoreReviews ? (
                    <Button
                      title={
                        isLoadingMoreReviews
                          ? 'Đang tải thêm...'
                          : `Xem thêm đánh giá (${reviewData.reviews.length}/${reviewData.total ?? reviewData.reviews.length})`
                      }
                      variant="outline"
                      disabled={isLoadingMoreReviews}
                      onPress={loadMoreReviews}
                    />
                  ) : null}
                </View>
              )}
            </View>

            <View className="px-4 pb-4">
              <MobileRecommendationSection
                placement="PDP"
                title="Có thể bạn sẽ thích"
                seedSku={
                  defaultSku?.sku_id ||
                  defaultSku?.id ||
                  product.skus?.[0]?.sku_id ||
                  product.skus?.[0]?.id ||
                  product.id
                }
                excludeProductIds={[product.id]}
                excludeSkuIds={(product.skus || [])
                  .map((s) => s?.sku_id || s?.id)
                  .filter(Boolean)}
                limit={6}
                onPressProduct={(p) => router.push(`/product/${p.id}`)}
              />
            </View>
          </ScrollView>

          {/* Sticky Bottom Buy Bar (PDP-01 synced price & stock) */}
          <SafeAreaView
            edges={['bottom']}
            className="border-t border-taca-border bg-white px-3 py-2.5"
          >
            <View className="flex-row items-center gap-2">
              {product.shop?.id ? (
                <>
                  <Pressable
                    onPress={() => router.push(`/shop/${product.shop.id}`)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Xem gian hàng"
                    className="h-11 w-11 items-center justify-center rounded-control border border-taca-border bg-taca-surface active:opacity-75"
                  >
                    <Store size={19} color="#0068A0" />
                  </Pressable>
                  <Pressable
                    disabled={openingChat}
                    onPress={() =>
                      requireAuth(
                        async () => {
                          if (openingChat) return;
                          setOpeningChat(true);
                          try {
                            const conv = await mobileMessageApi.createOrGetConversation(
                              {
                                type: 'BUYER_SELLER',
                                participant_user_ids: [
                                  resolveShopConversationParticipantId({
                                    shopId: product.shop.id,
                                    sellerUserId:
                                      product.shop.owner_user_id || product.shop.seller_user_id,
                                  }),
                                ],
                                shop_id: String(product.shop.id),
                                shop_name: product.shop.name || 'Gian hàng Taca',
                                context_type: 'PRODUCT',
                                context_id: String(product.id),
                                context_label: product.name,
                              },
                              { idempotencyKey: generateMessageIdempotencyKey('conv') }
                            );
                            if (conv?.conversation_id) {
                              router.push({
                                pathname: '/messages/[id]',
                                params: {
                                  id: conv.conversation_id,
                                  title: product.shop.name || 'Gian hàng Taca',
                                },
                              });
                              return;
                            }
                            setActionToast?.({
                              type: 'error',
                              text: 'Không thể mở cuộc trò chuyện lúc này. Vui lòng thử lại.',
                              showCartLink: false,
                            });
                          } catch (err) {
                            setActionToast?.({
                              type: 'error',
                              text: getSafeErrorMessage(err, 'Không thể mở cuộc trò chuyện với cửa hàng.'),
                              showCartLink: false,
                            });
                          } finally {
                            setOpeningChat(false);
                          }
                        },
                        {
                          heading: 'Đăng nhập để nhắn tin với gian hàng',
                          title: product.shop.name || 'Gian hàng Taca',
                          subtitle: product.name,
                        }
                      )
                    }
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel="Chat với gian hàng"
                    className="h-11 w-11 items-center justify-center rounded-control border border-taca-border bg-taca-surface active:opacity-75"
                  >
                    {openingChat ? (
                      <ActivityIndicator size="small" color="#0068A0" />
                    ) : (
                      <MessageCircle size={19} color="#0068A0" />
                    )}
                  </Pressable>
                </>
              ) : null}

              <View className="flex-1">
                <Button
                  title="Thêm giỏ"
                  variant="outline"
                  disabled={isOutOfStock}
                  className="px-2"
                  onPress={() => openSkuSheet('cart')}
                />
              </View>

              <View className="flex-[1.15]">
                <Button
                  title={isOutOfStock ? 'Hết hàng' : 'Mua ngay'}
                  disabled={isOutOfStock}
                  className="px-2"
                  onPress={() => openSkuSheet('buy')}
                />
              </View>
            </View>
          </SafeAreaView>

          <Modal
            visible={Boolean(previewReviewImage)}
            transparent
            animationType="fade"
            onRequestClose={() => setPreviewReviewImage('')}
          >
            <View className="flex-1 items-center justify-center bg-black/90 px-4 py-8">
              <SafeAreaView className="w-full flex-row justify-end" edges={['top']}>
                <Pressable
                  onPress={() => setPreviewReviewImage('')}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Đóng ảnh đánh giá"
                  className="h-11 w-11 items-center justify-center rounded-full bg-white/15"
                >
                  <X size={22} color="#FFFFFF" />
                </Pressable>
              </SafeAreaView>
              <View className="w-full flex-1 items-center justify-center">
                {previewReviewImage ? (
                  <Image
                    source={{ uri: previewReviewImage }}
                    style={{ width: '100%', height: '80%' }}
                    contentFit="contain"
                  />
                ) : null}
              </View>
            </View>
          </Modal>

          <SkuBottomSheet
            visible={skuSheetState.visible}
            mode={skuSheetState.mode}
            product={product}
            selectedAttrs={selectedAttrs}
            quantity={quantity}
            onChangeAttrs={handleChangeAttrs}
            onChangeQuantity={handleChangeQuantity}
            onRefreshStock={() => refetch()}
            isRefreshingStock={isRefetching}
            onClose={() =>
              setSkuSheetState((prev) => ({ ...prev, visible: false }))
            }
            onConfirm={handleConfirmSku}
          />
        </>
      )}
    </SafeAreaView>
  );
}
