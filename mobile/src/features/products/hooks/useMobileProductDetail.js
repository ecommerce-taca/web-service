import { useMemo, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCart } from '../../cart/hooks/useCart';
import { catalogApi } from '../../home/services/catalog.api';
import { isStockUnavailable } from '../../home/services/catalog-mapper';
import { findMatchingSku } from '../components/SkuBottomSheet';
import { useWishlist } from './useWishlist';
import { getSafeErrorMessage } from '../../../lib/api';
import { formatPriceVnd } from '../../../lib/format';
import { useAuth } from '../../../providers/AuthProvider';

export function useMobileProductDetail() {
  const router = useRouter();
  const { id } = useLocalSearchParams();
  const productId = Array.isArray(id) ? id[0] : id;
  const { requireAuth } = useAuth();

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [attrOverridesByProduct, setAttrOverridesByProduct] = useState({});
  const [qtyByProduct, setQtyByProduct] = useState({});
  const [skuSheetState, setSkuSheetState] = useState({
    visible: false,
    mode: 'cart',
  });
  const { isLiked: checkIsLiked, toggleWishlist } = useWishlist();
  const { addItem, totalBadgeCount } = useCart();
  const [reviewFilter, setReviewFilter] = useState('all');
  const [actionToast, setActionToast] = useState({ type: 'success', text: '', showCartLink: false });

  const {
    data: product,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['product', 'detail', productId],
    queryFn: () => catalogApi.getProductDetail(productId),
    enabled: Boolean(productId),
  });

  const REVIEWS_PAGE_SIZE = 10;
  const parsedRatingFilter = ['1', '2', '3', '4', '5'].includes(reviewFilter)
    ? Number(reviewFilter)
    : undefined;

  const {
    data: reviewsInfinite,
    isLoading: isReviewsLoading,
    isError: isReviewsError,
    error: reviewsError,
    refetch: refetchReviews,
    hasNextPage: hasMoreReviews,
    fetchNextPage: fetchMoreReviews,
    isFetchingNextPage: isLoadingMoreReviews,
  } = useInfiniteQuery({
    queryKey: ['product', 'reviews', productId, reviewFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      catalogApi.getProductReviews(productId, {
        withMedia: reviewFilter === 'media',
        rating: parsedRatingFilter,
        page: pageParam,
        size: REVIEWS_PAGE_SIZE,
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + (p?.reviews?.length || 0), 0);
      const total = Number(lastPage?.total ?? lastPage?.aggregate?.count ?? loaded);
      const lastLen = lastPage?.reviews?.length || 0;
      if (lastLen < REVIEWS_PAGE_SIZE || loaded >= total) return undefined;
      return allPages.length + 1;
    },
    enabled: Boolean(productId),
  });

  const reviewData = useMemo(() => {
    const pages = reviewsInfinite?.pages || [];
    if (pages.length === 0) return undefined;
    const seen = new Set();
    const reviews = [];
    for (const p of pages) {
      for (const rv of p?.reviews || []) {
        const key = String(rv?.id || '');
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        reviews.push(rv);
      }
    }
    return {
      aggregate: pages[0]?.aggregate || { avg: 0, count: reviews.length },
      reviews,
      total: Number(pages[pages.length - 1]?.total ?? pages[0]?.aggregate?.count ?? reviews.length),
    };
  }, [reviewsInfinite]);

  const loadMoreReviews = () => {
    if (hasMoreReviews && !isLoadingMoreReviews) {
      fetchMoreReviews();
    }
  };

  const skusList = product?.skus;
  const defaultSku =
    Array.isArray(skusList) && skusList.length > 0
      ? skusList.find((sku) => !isStockUnavailable(sku)) || skusList[0]
      : null;
  const defaultAttrs = defaultSku?.attributes || {};

  const activeProductKey = String(product?.id || productId || '');
  const selectedAttrs =
    attrOverridesByProduct[activeProductKey] ?? defaultAttrs;
  const quantity = qtyByProduct[activeProductKey] ?? 1;

  const handleChangeAttrs = (nextAttrs) => {
    setAttrOverridesByProduct((prev) => ({
      ...prev,
      [activeProductKey]: nextAttrs,
    }));
  };

  const handleChangeQuantity = (nextQty) => {
    setQtyByProduct((prev) => ({
      ...prev,
      [activeProductKey]: nextQty,
    }));
  };

  const matchedSku = product ? findMatchingSku(product.skus, selectedAttrs) : null;
  const activePrice = matchedSku?.price ?? product?.price ?? 0;
  const activeOriginalPrice =
    matchedSku?.original_price ?? product?.originalPrice ?? activePrice;
  const activeStock = matchedSku
    ? matchedSku.stock ?? null
    : product?.stock ?? null;
  const activeStockStatus = matchedSku
    ? matchedSku.stockStatus || 'UNKNOWN'
    : product?.stockStatus || 'UNKNOWN';
  const hasMissingSku =
    Array.isArray(product?.skus) && product.skus.length > 0 && !matchedSku;
  const isOutOfStock =
    hasMissingSku ||
    isStockUnavailable({ stock: activeStock, stockStatus: activeStockStatus });

  const selectedLabel =
    product?.attributeDefinitions?.length > 0
      ? product.attributeDefinitions
          .map((g) => selectedAttrs[g.key || g.name])
          .filter(Boolean)
          .join(' · ')
      : '';

  const openSkuSheet = (mode) => {
    setSkuSheetState({ visible: true, mode });
  };

  const handleConfirmSku = ({ sku, quantity: qty, mode }) => {
    setSkuSheetState((prev) => ({ ...prev, visible: false }));
    const variantDesc = selectedLabel ? ` (${selectedLabel})` : '';
    const effectiveSku = sku || matchedSku || defaultSku;
    const resolvedSkuId = String(
      effectiveSku?.sku_id || effectiveSku?.id || effectiveSku?.sku_code || ''
    ).trim();

    if (!resolvedSkuId) {
      setActionToast({
        type: 'error',
        text: 'Sản phẩm chưa có phân loại (SKU) hợp lệ để thêm vào giỏ hàng.',
        showCartLink: false,
      });
      return;
    }

    requireAuth(
      async () => {
        try {
          await addItem({
            productId: product.id,
            skuId: resolvedSkuId,
            quantity: qty,
            meta: {
              name: product.name,
              variant: selectedLabel || 'Bản tiêu chuẩn',
              price: activePrice,
              image: product.images?.[0] || product.image || '',
              shopId: product.shop?.id || '',
              shopName: product.shop?.name || 'Gian hàng Taca',
            },
          });

          if (mode === 'buy') {
            router.push('/(tabs)/cart');
            return;
          }

          setActionToast({
            type: 'success',
            text: `Đã thêm ${qty}× ${product.name}${variantDesc} vào giỏ hàng.`,
            showCartLink: true,
          });
        } catch (err) {
          setActionToast({
            type: 'error',
            text: getSafeErrorMessage(
              err,
              'Không thể thêm sản phẩm vào giỏ hàng. Vui lòng thử lại.'
            ),
            showCartLink: false,
          });
        }
      },
      {
        heading:
          mode === 'buy'
            ? 'Đăng nhập để tiến hành mua ngay'
            : 'Đăng nhập để thêm vào giỏ hàng',
        title: product.name,
        subtitle: `${qty} sản phẩm${variantDesc} · ${formatPriceVnd(activePrice * qty)}`,
      }
    );
  };

  const isLiked = product ? checkIsLiked(product.id) : false;

  const handleToggleWishlist = () => {
    if (!product) return;
    toggleWishlist(product);
  };

  const gallery =
    product?.images && product.images.length > 0
      ? product.images
      : product?.image
        ? [product.image]
        : [];


  return {
    product,
    isLoading,
    isError,
    error,
    refetch,
    router,
    id,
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
    hasMoreReviews: Boolean(hasMoreReviews),
    loadMoreReviews,
    isLoadingMoreReviews,
    selectedAttrs,
    quantity,
    handleChangeAttrs,
    handleChangeQuantity,
    activePrice,
    activeOriginalPrice,
    activeStock,
    activeStockStatus,
    isOutOfStock,
    selectedLabel,
    openSkuSheet,
    handleConfirmSku,
    isLiked,
    handleToggleWishlist,
    gallery,
  };
}

export default useMobileProductDetail;
