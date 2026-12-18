import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCart } from '../../cart/hooks/useCart';
import { catalogApi } from '../../home/services/catalog.api';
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

  const { data: reviewData } = useQuery({
    queryKey: ['product', 'reviews', productId, reviewFilter],
    queryFn: () =>
      catalogApi.getProductReviews(productId, {
        withMedia: reviewFilter === 'media',
        rating:
          reviewFilter === '5' ? 5 : reviewFilter === '4' ? 4 : undefined,
      }),
    enabled: Boolean(productId),
  });

  const skusList = product?.skus;
  const defaultSku =
    Array.isArray(skusList) && skusList.length > 0
      ? skusList.find((sku) => Number(sku.stock) > 0) || skusList[0]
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
    ? Number(matchedSku.stock)
    : Number(product?.stock ?? 0);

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

  const handleChatShop = () => {
    if (!product) return;
    requireAuth(
      () => {
        setActionToast({
          type: 'success',
          text: `Đã gửi yêu cầu kết nối trò chuyện với ${product.shop?.name}.`,
          showCartLink: false,
        });
      },
      {
        heading: 'Đăng nhập để nhắn tin với Shop',
        title: product.shop?.name || 'Gian hàng Taca',
        subtitle: `Hỏi nhanh về ${product.name}`,
      }
    );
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
    selectedAttrs,
    quantity,
    handleChangeAttrs,
    handleChangeQuantity,
    activePrice,
    activeOriginalPrice,
    activeStock,
    selectedLabel,
    openSkuSheet,
    handleConfirmSku,
    isLiked,
    handleToggleWishlist,
    handleChatShop,
    gallery,
  };
}

export default useMobileProductDetail;
