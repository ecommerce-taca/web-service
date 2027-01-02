import { useState } from 'react';
import { Image } from 'expo-image';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AlertCircle, Minus, Plus, RefreshCw, ShoppingBag, X } from 'lucide-react-native';
import { Button } from '../../../components/ui';
import { formatPriceVnd } from '../../../lib/format';
import { isStockUnavailable } from '../../home/services/catalog-mapper';

export const formatStockLabel = ({ stock, stockStatus, isOutOfStock }) => {
  if (isOutOfStock) return 'Tạm hết hàng';
  if (stockStatus === 'LOW_STOCK') {
    return stock !== null && stock !== undefined
      ? `Sắp hết hàng (còn ${stock})`
      : 'Sắp hết hàng';
  }
  if (stockStatus === 'STALE') return 'Tồn kho đang đồng bộ';
  if (stockStatus === 'UNKNOWN') return 'Đang cập nhật tồn kho';
  if (stock !== null && stock !== undefined) return `Còn ${stock} sản phẩm`;
  return 'Còn hàng';
};

const normalizeAttrVal = (v) => String(v ?? '').trim().toLowerCase();

const getAttrValueCaseInsensitive = (attrs = {}, targetKey = '') => {
  if (!attrs || typeof attrs !== 'object') return undefined;
  if (attrs[targetKey] !== undefined) return attrs[targetKey];
  const lower = String(targetKey || '').toLowerCase();
  const matchedKey = Object.keys(attrs).find((k) => String(k).toLowerCase() === lower);
  return matchedKey !== undefined ? attrs[matchedKey] : undefined;
};

/**
 * Tách thuộc tính biến thể (có mặt trong skus[].attributes) với thuộc tính mô tả (chỉ đọc)
 * và chuẩn hóa key khớp đúng casing của SKU để tránh lệch hoa/thường.
 */
export const partitionProductAttributes = (attributeDefinitions = [], skus = []) => {
  const rawList = Array.isArray(attributeDefinitions) ? attributeDefinitions : [];
  const skuList = Array.isArray(skus) ? skus : [];
  const canonicalSkuKeyByLower = new Map();

  for (const sku of skuList) {
    if (sku?.attributes && typeof sku.attributes === 'object') {
      for (const k of Object.keys(sku.attributes)) {
        const lower = String(k).toLowerCase();
        if (!canonicalSkuKeyByLower.has(lower)) {
          canonicalSkuKeyByLower.set(lower, k);
        }
      }
    }
  }

  if (skuList.length === 0) {
    return { variantAttributes: [], specAttributes: rawList };
  }

  const variantAttributes = [];
  const specAttributes = [];

  for (const group of rawList) {
    const keyLower = String(group?.key || '').toLowerCase();
    const nameLower = String(group?.name || '').toLowerCase();
    const canonicalKey =
      (keyLower && canonicalSkuKeyByLower.get(keyLower)) ||
      (nameLower && canonicalSkuKeyByLower.get(nameLower)) ||
      null;

    if (canonicalKey) {
      variantAttributes.push({ ...group, key: canonicalKey });
    } else {
      specAttributes.push(group);
    }
  }

  return { variantAttributes, specAttributes };
};

/**
 * Tìm SKU khớp hoàn toàn với map thuộc tính đang chọn (không phân biệt hoa/thường ở key)
 */
export const findMatchingSku = (skus = [], selectedAttrs = {}) => {
  if (!Array.isArray(skus) || skus.length === 0) return null;
  const exact = skus.find((sku) => {
    const attrs = sku.attributes || {};
    const keys = Object.keys(attrs);
    if (keys.length === 0) return false;
    return keys.every(
      (k) =>
        normalizeAttrVal(getAttrValueCaseInsensitive(selectedAttrs, k)) ===
        normalizeAttrVal(attrs[k])
    );
  });
  if (exact) return exact;
  // Sản phẩm đơn biến thể (không có thuộc tính phân loại)
  const singleDefault = skus.find(
    (sku) => Object.keys(sku.attributes || {}).length === 0
  );
  return singleDefault || (skus.length === 1 ? skus[0] : null);
};

/**
 * Kiểm tra một giá trị thuộc tính có còn ít nhất 1 SKU còn hàng trên toàn bộ ma trận không
 * (tránh deadlock 2D khi người dùng đang chọn tổ hợp khác không tương thích).
 */
export const isOptionEverInStock = (skus, attrName, value) => {
  if (!Array.isArray(skus) || skus.length === 0) return true;
  const targetVal = normalizeAttrVal(value);
  return skus.some(
    (sku) =>
      normalizeAttrVal(getAttrValueCaseInsensitive(sku.attributes, attrName)) ===
        targetVal && !isStockUnavailable(sku)
  );
};

/**
 * Khi người dùng chọn một giá trị thuộc tính còn hàng ở tổ hợp khác, tự động điều chỉnh
 * các thuộc tính còn lại sang SKU còn hàng tương thích đầu tiên thay vì khóa chọn.
 */
export const resolveNextVariantSelection = (skus, selectedAttrs, groupName, value) => {
  const current = selectedAttrs[groupName];
  if (current === value) {
    return { ...selectedAttrs, [groupName]: '' };
  }
  const candidate = { ...selectedAttrs, [groupName]: value };
  if (!Array.isArray(skus) || skus.length === 0) return candidate;

  const exactMatch = findMatchingSku(skus, candidate);
  if (exactMatch && !isStockUnavailable(exactMatch)) {
    return candidate;
  }

  // Kiểm tra xem tổ hợp hiện tại còn mở rộng ra SKU còn hàng nào không
  const targetVal = normalizeAttrVal(value);
  const partialInStock = skus.some((sku) => {
    if (isStockUnavailable(sku)) return false;
    const attrs = sku.attributes || {};
    return Object.entries(candidate).every(([k, v]) => {
      if (!v) return true;
      return normalizeAttrVal(getAttrValueCaseInsensitive(attrs, k)) === normalizeAttrVal(v);
    });
  });
  if (partialInStock) {
    return candidate;
  }

  // Không có SKU còn hàng cho tổ hợp hiện tại → tự chuyển sang SKU còn hàng đầu tiên khớp giá trị mới chọn
  const fallbackSku = skus.find(
    (sku) =>
      !isStockUnavailable(sku) &&
      normalizeAttrVal(getAttrValueCaseInsensitive(sku.attributes, groupName)) === targetVal
  );
  if (fallbackSku && fallbackSku.attributes && typeof fallbackSku.attributes === 'object') {
    const switched = {};
    for (const [k, v] of Object.entries(fallbackSku.attributes)) {
      switched[k] = String(v);
    }
    return switched;
  }
  return candidate;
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
  onRefreshStock,
  isRefreshingStock = false,
}) {
  const [missingGroup, setMissingGroup] = useState('');
  const [stockNotice, setStockNotice] = useState('');
  const [failedImageUri, setFailedImageUri] = useState(null);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible && !wasVisible) {
    setWasVisible(true);
    if (missingGroup) setMissingGroup('');
    if (stockNotice) setStockNotice('');
  } else if (!visible && wasVisible) {
    setWasVisible(false);
  }
  const imageFailed = Boolean(product?.image) && failedImageUri === product.image;

  if (!product) return null;

  const skus = product.skus || [];
  const { variantAttributes: attributeGroups } = partitionProductAttributes(
    product.attributeDefinitions || [],
    skus
  );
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
  const normalizedProductStatus = String(product.status || '').trim().toUpperCase();
  const isProductUnavailable = Boolean(
    normalizedProductStatus &&
      normalizedProductStatus !== 'ACTIVE' &&
      normalizedProductStatus !== 'PUBLISHED'
  );
  const isOutOfStock =
    isProductUnavailable ||
    hasMissingSelectedSku ||
    isStockUnavailable({
      stock: maxStock,
      stockStatus: activeStockStatus,
      status: matchedSku?.status,
    });
  const stockLabel = formatStockLabel({
    stock: maxStock,
    stockStatus: activeStockStatus,
    isOutOfStock,
  });

  const handleSelectOption = (groupName, value) => {
    setMissingGroup('');
    setStockNotice('');
    const nextAttrs = resolveNextVariantSelection(
      skus,
      selectedAttrs,
      groupName,
      value
    );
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
        <Pressable
          className="flex-1"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Đóng hộp chọn phân loại"
        />

        <View className="max-h-[82%] rounded-t-[24px] bg-white">
          {/* Top SKU Summary */}
          <View className="flex-row items-start gap-3 border-b border-taca-border px-5 pb-4 pt-5">
            <View className="h-20 w-20 overflow-hidden rounded-card border border-taca-border bg-slate-100">
              {product.image && !imageFailed ? (
                <Image
                  source={{ uri: product.image }}
                  style={{ width: '100%', height: '100%' }}
                  contentFit="cover"
                  onError={() => setFailedImageUri(product.image || null)}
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

              <View className="mt-1 flex-row items-center gap-2">
                <Text
                  className={`text-xs font-semibold ${
                    isOutOfStock
                      ? 'text-taca-sale'
                      : activeStockStatus === 'LOW_STOCK' || activeStockStatus === 'STALE'
                        ? 'text-amber-600'
                        : 'text-taca-text-muted'
                  }`}
                >
                  {stockLabel}
                </Text>
                {(activeStockStatus === 'STALE' || activeStockStatus === 'UNKNOWN') &&
                typeof onRefreshStock === 'function' ? (
                  <Pressable
                    onPress={onRefreshStock}
                    disabled={isRefreshingStock}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Làm mới tồn kho"
                    className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-2 py-0.5"
                  >
                    <RefreshCw size={11} color="#0068A0" />
                    <Text className="text-[11px] font-bold text-taca-buyer">
                      {isRefreshingStock ? 'Đang tải...' : 'Làm mới'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>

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
                      const inStock = isOptionEverInStock(skus, attrKey, val);
                      const swatchHex =
                        group.value_meta?.[val]?.swatch_hex || null;

                      return (
                        <Pressable
                          key={val}
                          disabled={!inStock}
                          hitSlop={4}
                          accessibilityRole="button"
                          accessibilityLabel={`${group.name} ${val}${!inStock ? ', hết hàng' : ''}`}
                          accessibilityState={{ selected: active, disabled: !inStock }}
                          onPress={() => handleSelectOption(attrKey, val)}
                          className={`min-h-[40px] flex-row items-center gap-2 rounded-control border px-3.5 py-2.5 active:opacity-75 ${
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
          <SafeAreaView
            edges={['bottom']}
            className="border-t border-taca-border bg-white px-5 pb-4 pt-3"
          >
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
          </SafeAreaView>
        </View>
      </View>
    </Modal>
  );
}
