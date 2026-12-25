import { useState } from 'react';
import { Image } from 'expo-image';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { AlertCircle, Minus, Plus, ShoppingBag, X } from 'lucide-react-native';
import { Button } from '../../../components/ui';
import { formatPriceVnd } from '../../../lib/format';
import { isStockUnavailable } from '../../home/services/catalog-mapper';

const formatStockLabel = ({ stock, stockStatus, isOutOfStock }) => {
  if (isOutOfStock) return 'Tạm hết hàng';
  if (stockStatus === 'LOW_STOCK') {
    return stock !== null && stock !== undefined
      ? `Sắp hết hàng (còn ${stock})`
      : 'Sắp hết hàng';
  }
  if (stockStatus === 'STALE') return 'Tồn kho đang đồng bộ';
  if (stockStatus === 'UNKNOWN') return 'Đang cập nhật tồn kho';
  if (stock !== null && stock !== undefined) return `Kho: ${stock} sản phẩm`;
  return 'Còn hàng';
};

/**
 * Tìm SKU khớp hoàn toàn với map thuộc tính đang chọn
 */
export const findMatchingSku = (skus = [], selectedAttrs = {}) => {
  if (!Array.isArray(skus) || skus.length === 0) return null;
  const exact = skus.find((sku) => {
    const attrs = sku.attributes || {};
    const keys = Object.keys(attrs);
    if (keys.length === 0) return false;
    return keys.every((k) => selectedAttrs[k] === attrs[k]);
  });
  if (exact) return exact;
  // Sản phẩm đơn biến thể (không có thuộc tính phân loại)
  const singleDefault = skus.find(
    (sku) => Object.keys(sku.attributes || {}).length === 0
  );
  return singleDefault || (skus.length === 1 ? skus[0] : null);
};

/**
 * Kiểm tra một giá trị thuộc tính có còn hàng trong tổ hợp SKU tương thích không
 */
const isOptionInStock = (skus, attrName, value, selectedAttrs) => {
  if (!Array.isArray(skus) || skus.length === 0) return true;
  const matchingWithOtherSelected = skus.filter((sku) => {
    const attrs = sku.attributes || {};
    if (attrs[attrName] !== value) return false;
    return Object.entries(selectedAttrs).every(([k, v]) => {
      if (k === attrName || !v) return true;
      return attrs[k] === v;
    });
  });

  if (matchingWithOtherSelected.length > 0) {
    return matchingWithOtherSelected.some((sku) => !isStockUnavailable(sku));
  }

  return skus.some(
    (sku) => sku.attributes?.[attrName] === value && !isStockUnavailable(sku)
  );
};

export function SkuBottomSheet({
  visible,
  mode = 'cart',
  product,
  selectedAttrs,
  quantity,
  onChangeAttrs,
  onChangeQuantity,
  onClose,
  onConfirm,
}) {
  const [missingGroup, setMissingGroup] = useState('');
  const [stockNotice, setStockNotice] = useState('');

  if (!product) return null;

  const rawAttributeGroups = product.attributeDefinitions || [];
  const skus = product.skus || [];
  const skuAttrKeys = new Set();
  for (const sku of skus) {
    if (sku?.attributes && typeof sku.attributes === 'object') {
      for (const k of Object.keys(sku.attributes)) {
        skuAttrKeys.add(String(k).toLowerCase());
      }
    }
  }
  const attributeGroups =
    skus.length > 0 && skuAttrKeys.size > 0
      ? rawAttributeGroups.filter((g) => {
          const k = String(g?.key || '').toLowerCase();
          const n = String(g?.name || '').toLowerCase();
          return (k && skuAttrKeys.has(k)) || (n && skuAttrKeys.has(n));
        })
      : skus.length > 0
        ? []
        : rawAttributeGroups;
  const matchedSku = findMatchingSku(skus, selectedAttrs);

  const displayPrice = matchedSku?.price ?? product.price;
  const displayOriginalPrice =
    matchedSku?.original_price ?? product.originalPrice;
  const maxStock = matchedSku
    ? matchedSku.stock ?? null
    : product.stock ?? null;
  const activeStockStatus = matchedSku
    ? matchedSku.stockStatus || 'UNKNOWN'
    : product.stockStatus || 'UNKNOWN';
  const allGroupsSelected = attributeGroups.every(
    (g) => Boolean(selectedAttrs[g.key || g.name])
  );
  const hasMissingSelectedSku =
    skus.length > 0 && attributeGroups.length > 0 && allGroupsSelected && !matchedSku;
  const isOutOfStock =
    hasMissingSelectedSku ||
    isStockUnavailable({ stock: maxStock, stockStatus: activeStockStatus });
  const stockLabel = formatStockLabel({
    stock: maxStock,
    stockStatus: activeStockStatus,
    isOutOfStock,
  });

  const handleSelectOption = (groupName, value) => {
    setMissingGroup('');
    setStockNotice('');
    const current = selectedAttrs[groupName];
    const nextAttrs = {
      ...selectedAttrs,
      [groupName]: current === value ? '' : value,
    };
    onChangeAttrs(nextAttrs);

    const nextSku = findMatchingSku(skus, nextAttrs);
    if (
      nextSku &&
      nextSku.stock !== null &&
      nextSku.stock !== undefined &&
      nextSku.stock > 0 &&
      quantity > nextSku.stock
    ) {
      onChangeQuantity(nextSku.stock);
    }
  };

  const handleDecrease = () => {
    setStockNotice('');
    if (quantity > 1) {
      onChangeQuantity(quantity - 1);
    }
  };

  const handleIncrease = () => {
    if (maxStock !== null && maxStock !== undefined && maxStock > 0 && quantity >= maxStock) {
      setStockNotice('Đã đạt số lượng tối đa trong kho');
      return;
    }
    if (quantity >= 999) {
      setStockNotice('Số lượng tối đa mỗi lần mua là 999 sản phẩm');
      return;
    }
    setStockNotice('');
    onChangeQuantity(quantity + 1);
  };

  const handleConfirm = () => {
    for (const group of attributeGroups) {
      const attrKey = group.key || group.name;
      if (!selectedAttrs[attrKey]) {
        setMissingGroup(group.name || attrKey);
        return;
      }
    }
    if (isOutOfStock) return;
    onConfirm?.({
      sku: matchedSku,
      selectedAttrs,
      quantity,
      mode,
    });
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/45">
        <Pressable className="flex-1" onPress={onClose} />

        <View className="max-h-[82%] rounded-t-[24px] bg-white">
          {/* Top SKU Summary */}
          <View className="flex-row items-start gap-3 border-b border-taca-border px-5 pb-4 pt-5">
            <View className="h-20 w-20 overflow-hidden rounded-card border border-taca-border bg-slate-100">
              {product.image ? (
                <Image
                  source={{ uri: product.image }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                />
              ) : (
                <View className="flex-1 items-center justify-center">
                  <ShoppingBag size={24} color="#94A3B8" />
                </View>
              )}
            </View>

            <View className="flex-1 pr-2">
              <View className="flex-row items-baseline gap-2">
                <Text className="text-lg font-bold text-taca-sale">
                  {formatPriceVnd(displayPrice)}
                </Text>
                {displayOriginalPrice > displayPrice ? (
                  <Text className="text-xs text-slate-400 line-through">
                    {formatPriceVnd(displayOriginalPrice)}
                  </Text>
                ) : null}
              </View>

              <Text
                className={`mt-1 text-xs font-semibold ${
                  isOutOfStock
                    ? 'text-taca-sale'
                    : activeStockStatus === 'LOW_STOCK' || activeStockStatus === 'STALE'
                      ? 'text-amber-600'
                      : 'text-taca-text-muted'
                }`}
              >
                {stockLabel}
              </Text>

              {attributeGroups.length > 0 ? (
                <Text
                  numberOfLines={1}
                  className="mt-1 text-xs text-taca-text-main"
                >
                  Đã chọn:{' '}
                  {attributeGroups
                    .map((g) => {
                      const attrKey = g.key || g.name;
                      return selectedAttrs[attrKey] || `Chưa chọn ${g.name}`;
                    })
                    .join(' · ')}
                </Text>
              ) : null}
            </View>

            <Pressable
              onPress={onClose}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel="Đóng chọn phân loại"
              className="h-9 w-9 items-center justify-center rounded-full bg-taca-surface"
            >
              <X size={18} color="#475569" />
            </Pressable>
          </View>

          <ScrollView
            className="px-5"
            contentContainerStyle={{ paddingVertical: 16, gap: 18 }}
            showsVerticalScrollIndicator={false}
          >
            {/* Attribute Groups */}
            {attributeGroups.map((group) => {
              const attrKey = group.key || group.name;
              const isMissing = missingGroup === (group.name || attrKey);
              const isColorSwatch = group.display_as === 'COLOR_SWATCH';
              return (
                <View
                  key={attrKey}
                  className={
                    isMissing
                      ? 'rounded-card border border-rose-200 bg-rose-50/60 p-3'
                      : ''
                  }
                >
                  <View className="mb-2.5 flex-row items-center justify-between">
                    <Text className="text-sm font-bold text-taca-text-main">
                      {group.name}
                    </Text>
                    {isMissing ? (
                      <Text className="text-xs font-semibold text-taca-sale">
                        Bắt buộc chọn
                      </Text>
                    ) : null}
                  </View>

                  <View className="flex-row flex-wrap gap-2">
                    {(group.values || []).map((val) => {
                      const active = selectedAttrs[attrKey] === val;
                      const inStock = isOptionInStock(
                        skus,
                        attrKey,
                        val,
                        selectedAttrs
                      );
                      const swatchHex =
                        group.value_meta?.[val]?.swatch_hex || null;

                      return (
                        <Pressable
                          key={val}
                          disabled={!inStock}
                          onPress={() => handleSelectOption(attrKey, val)}
                          className={`flex-row items-center gap-2 rounded-control border px-3.5 py-2.5 ${
                            !inStock
                              ? 'border-slate-200 bg-slate-100 opacity-50'
                              : active
                                ? 'border-taca-buyer bg-taca-buyer-light'
                                : 'border-taca-border bg-white'
                          }`}
                        >
                          {isColorSwatch && swatchHex ? (
                            <View
                              className="h-3.5 w-3.5 rounded-full border border-slate-300"
                              style={{ backgroundColor: swatchHex }}
                            />
                          ) : null}
                          <Text
                            className={`text-xs font-semibold ${
                              !inStock
                                ? 'text-slate-400'
                                : active
                                  ? 'text-taca-buyer'
                                  : 'text-taca-text-main'
                            }`}
                          >
                            {val}
                            {!inStock ? ' (Hết hàng)' : ''}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}

            {missingGroup ? (
              <View className="flex-row items-center gap-2 rounded-control bg-rose-50 px-3 py-2">
                <AlertCircle size={15} color="#E11D48" />
                <Text className="flex-1 text-xs font-medium text-taca-sale">
                  Vui lòng chọn đầy đủ {missingGroup} trước khi tiếp tục.
                </Text>
              </View>
            ) : null}

            {/* Quantity Stepper */}
            <View className="flex-row items-center justify-between border-t border-taca-border pt-4">
              <View>
                <Text className="text-sm font-bold text-taca-text-main">
                  Số lượng
                </Text>
                {stockNotice ? (
                  <Text className="mt-0.5 text-[11px] font-medium text-taca-sale">
                    {stockNotice}
                  </Text>
                ) : null}
              </View>

              <View className="flex-row items-center gap-2">
                <Pressable
                  onPress={handleDecrease}
                  disabled={quantity <= 1}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Giảm số lượng"
                  className={`h-10 w-10 items-center justify-center rounded-control border ${
                    quantity <= 1
                      ? 'border-slate-200 bg-slate-100'
                      : 'border-taca-border bg-white'
                  }`}
                >
                  <Minus
                    size={16}
                    color={quantity <= 1 ? '#CBD5E1' : '#0F172A'}
                  />
                </Pressable>

                <View className="min-w-[40px] items-center justify-center">
                  <Text className="text-sm font-bold text-taca-text-main">
                    {quantity}
                  </Text>
                </View>

                <Pressable
                  onPress={handleIncrease}
                  disabled={isOutOfStock}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel="Tăng số lượng"
                  className={`h-10 w-10 items-center justify-center rounded-control border ${
                    isOutOfStock ||
                    (maxStock !== null && maxStock !== undefined && maxStock > 0 && quantity >= maxStock) ||
                    quantity >= 999
                      ? 'border-slate-200 bg-slate-100'
                      : 'border-taca-buyer bg-taca-buyer-light'
                  }`}
                >
                  <Plus
                    size={16}
                    color={
                      isOutOfStock ||
                      (maxStock !== null && maxStock !== undefined && maxStock > 0 && quantity >= maxStock) ||
                      quantity >= 999
                        ? '#94A3B8'
                        : '#0068A0'
                    }
                  />
                </Pressable>
              </View>
            </View>
          </ScrollView>

          {/* Confirm CTA */}
          <View className="border-t border-taca-border bg-white px-5 pb-6 pt-3">
            <Button
              title={
                isOutOfStock
                  ? 'Tạm hết hàng'
                  : mode === 'buy'
                    ? `Mua ngay · ${formatPriceVnd(displayPrice * quantity)}`
                    : `Thêm vào giỏ · ${formatPriceVnd(displayPrice * quantity)}`
              }
              disabled={isOutOfStock}
              onPress={handleConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
