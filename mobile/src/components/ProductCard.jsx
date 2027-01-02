import { useState } from 'react';
import { Image } from 'expo-image';
import { Pressable, Text, View } from 'react-native';
import { Heart, ShoppingBag, Star } from 'lucide-react-native';
import {
  formatPriceVnd,
  formatSoldCount,
  getProductTagBg,
} from '../lib/format';
import { isStockUnavailable } from '../features/home/services/catalog-mapper';

export function ProductCard({
  product,
  isLiked = false,
  onPress,
  onToggleWishlist,
}) {
  const [failedImageUri, setFailedImageUri] = useState(null);
  const imageFailed = Boolean(product.image) && failedImageUri === product.image;
  const hasOriginalPrice =
    Number(product.originalPrice) > Number(product.price);
  const normalizedStatus = String(product.status || '').trim().toUpperCase();
  const isProductDiscontinued = Boolean(
    normalizedStatus && normalizedStatus !== 'ACTIVE' && normalizedStatus !== 'PUBLISHED'
  );
  const stockStatus = String(product.stockStatus || '').toUpperCase();
  const isOutOfStock =
    !isProductDiscontinued &&
    isStockUnavailable({
      stock: product.stock,
      stockStatus,
    });
  const isLowStock = !isProductDiscontinued && !isOutOfStock && stockStatus === 'LOW_STOCK';

  return (
    <View className="w-[48.5%] overflow-hidden rounded-card border border-taca-border bg-white">
      <View className="relative h-36 w-full bg-slate-100">
        <Pressable
          onPress={() => onPress?.(product)}
          accessibilityRole="button"
          accessibilityLabel={`Xem ${product.name}`}
          className="flex-1 active:opacity-90"
        >
          {product.image && !imageFailed ? (
            <Image
              source={{ uri: product.image }}
              style={{ width: '100%', height: '100%' }}
              contentFit="cover"
              cachePolicy="memory-disk"
              onError={() => setFailedImageUri(product.image || null)}
            />
          ) : (
            <View className="flex-1 items-center justify-center">
              <ShoppingBag size={28} color="#94A3B8" />
            </View>
          )}
        </Pressable>

        {isProductDiscontinued || isOutOfStock ? (
          <View
            pointerEvents="none"
            className="absolute inset-0 items-center justify-center bg-slate-900/45"
          >
            <View className="rounded-pill bg-slate-900/80 px-2.5 py-1">
              <Text className="text-[10px] font-bold text-white">
                {isProductDiscontinued ? 'Ngừng bán' : 'Hết hàng'}
              </Text>
            </View>
          </View>
        ) : isLowStock ? (
          <View
            pointerEvents="none"
            className="absolute bottom-1.5 left-1.5 rounded bg-amber-500/95 px-1.5 py-0.5"
          >
            <Text className="text-[10px] font-bold text-white">Sắp hết hàng</Text>
          </View>
        ) : null}

        {product.tag ? (
          <View
            pointerEvents="none"
            className={`absolute left-2 top-2 rounded-md px-1.5 py-0.5 ${getProductTagBg(product.tag)}`}
          >
            <Text className="text-[10px] font-bold text-white">
              {product.tag}
            </Text>
          </View>
        ) : null}

        {onToggleWishlist ? (
          <Pressable
            onPress={() => onToggleWishlist(product)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={isLiked ? 'Bỏ yêu thích' : 'Lưu yêu thích'}
            className="absolute right-2 top-2 h-8 w-8 items-center justify-center rounded-full bg-white/90"
          >
            <Heart
              size={15}
              color={isLiked ? '#E11D48' : '#64748B'}
              fill={isLiked ? '#E11D48' : 'none'}
            />
          </Pressable>
        ) : null}
      </View>

      <Pressable
        onPress={() => onPress?.(product)}
        accessibilityRole="button"
        accessibilityLabel={product.name}
        className="p-2.5 active:opacity-80"
      >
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

        <View className="mt-1.5 flex-row items-center justify-between gap-1.5">
          {Number(product.rating) > 0 ? (
            <View className="flex-row items-center gap-0.5 shrink-0">
              <Star size={11} color="#D97706" fill="#D97706" />
              <Text className="text-[11px] font-semibold text-taca-text-main">
                {Number(product.rating).toFixed(1)}
              </Text>
            </View>
          ) : (
            <Text
              numberOfLines={1}
              className="flex-1 text-[10px] text-taca-text-muted"
            >
              Chưa đánh giá
            </Text>
          )}
          <Text
            numberOfLines={1}
            className="shrink-0 text-[10px] text-taca-text-muted"
          >
            {formatSoldCount(product.soldCount)}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}
