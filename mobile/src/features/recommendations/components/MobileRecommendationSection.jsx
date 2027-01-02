import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';
import { ProductCard } from '../../../components/ProductCard';
import { useWishlist } from '../../products/hooks/useWishlist';
import { useMobileRecommendations } from '../hooks/useMobileRecommendations';
import {
  trackMobileRecommendationClick,
  trackMobileRecommendationImpression,
} from '../services/telemetry';

export function MobileRecommendationSection({
  placement,
  title = 'Gợi ý dành cho bạn',
  seedSku = null,
  cartSkus = [],
  categoryId = null,
  excludeProductIds = [],
  excludeSkuIds = [],
  limit = 6,
  onPressProduct,
}) {
  const { isLiked, toggleWishlist } = useWishlist();
  const { items, requestId, source } = useMobileRecommendations({
    placement,
    seedSku,
    cartSkus,
    categoryId,
    excludeProductIds,
    excludeSkuIds,
    limit,
    fallbackToCatalog: false,
  });

  useEffect(() => {
    if (source !== 'recommendation' || !items.length) return;
    items.forEach((item, index) => {
      const meta = item?._recMeta;
      trackMobileRecommendationImpression({
        skuId: meta?.skuId || item.id,
        productId: meta?.productId || item.id,
        categoryId: meta?.categoryId || item.categoryId,
        shopId: meta?.shopId || item.shopId,
        placement,
        requestId,
        rankPosition: meta?.rankPosition || index + 1,
      });
    });
  }, [items, placement, requestId, source]);

  if (!items.length) return null;

  return (
    <View className="mt-4">
      <View className="mb-3 flex-row items-center gap-1.5 px-1">
        <Sparkles size={16} color="#0068A0" />
        <Text className="text-base font-bold text-taca-text-main">{title}</Text>
      </View>

      <View className="flex-row flex-wrap justify-between gap-y-3">
        {items.map((product, index) => (
          <ProductCard
            key={`${placement}-${product.id}`}
            product={product}
            isLiked={isLiked(product.id)}
            onPress={(p) => {
              const meta = product?._recMeta;
              if (source === 'recommendation') {
                trackMobileRecommendationClick({
                  skuId: meta?.skuId || product.id,
                  productId: meta?.productId || product.id,
                  categoryId: meta?.categoryId || product.categoryId,
                  shopId: meta?.shopId || product.shopId,
                  placement,
                  requestId,
                  rankPosition: meta?.rankPosition || index + 1,
                });
              }
              onPressProduct?.(p);
            }}
            onToggleWishlist={toggleWishlist}
          />
        ))}
      </View>
    </View>
  );
}
