import { useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { X } from 'lucide-react-native';
import { Button } from '../../../components/ui';
import {
  flattenCategoryTree,
  formatFacetAttributeLabel,
  resolveCategoryIdFromTree,
} from '../../home/services/catalog-mapper';
import { isMockMode } from '../../../lib/api';
import { formatPriceVnd } from '../../../lib/format';
import { MOCK_BRANDS } from '../../../lib/mock-data';

const MAX_SEARCH_PRICE = 1_000_000_000_000;

const PRICE_PRESETS = [
  { label: 'Dưới 1 triệu', min: '', max: '1000000' },
  { label: '1 - 3 triệu', min: '1000000', max: '3000000' },
  { label: '3 - 6 triệu', min: '3000000', max: '6000000' },
  { label: 'Trên 6 triệu', min: '6000000', max: '' },
];

/**
 * Bộ lọc khớp 100% với contract Backend:
 * - category (category_id)
 * - brand (Search Service: scalar brand)
 * - minPrice / maxPrice (min_price / max_price)
 */
export const EMPTY_FILTERS = Object.freeze({
  category: '',
  brand: '',
  minPrice: '',
  maxPrice: '',
  shopId: '',
  shopName: '',
  attributes: {},
});

function FilterBottomSheetContent({
  initialFilters,
  categories,
  availableBrands = [],
  availableAttributes = {},
  onClose,
  onApply,
}) {
  const isMock = isMockMode();
  const maxPriceRef = useRef(null);
  const [draft, setDraft] = useState(() => ({
    ...EMPTY_FILTERS,
    ...initialFilters,
    attributes: { ...(initialFilters?.attributes || {}) },
  }));
  const [priceError, setPriceError] = useState('');

  const baseBrandChips =
    availableBrands.length > 0
      ? availableBrands
      : isMock
        ? MOCK_BRANDS
        : [];
  const brandChips =
    draft.brand && !baseBrandChips.includes(draft.brand)
      ? [draft.brand, ...baseBrandChips]
      : baseBrandChips;
  const resolvedDraftCategoryId =
    resolveCategoryIdFromTree(categories, draft.category) || draft.category;

  const applyPresetPrice = (preset) => {
    const isSame =
      String(draft.minPrice) === preset.min &&
      String(draft.maxPrice) === preset.max;
    setPriceError('');
    setDraft((prev) => ({
      ...prev,
      minPrice: isSame ? '' : preset.min,
      maxPrice: isSame ? '' : preset.max,
    }));
  };

  const handleReset = () => {
    setPriceError('');
    setDraft({ ...EMPTY_FILTERS });
  };

  const handleApply = () => {
    const hasMin = String(draft.minPrice || '').trim() !== '';
    const hasMax = String(draft.maxPrice || '').trim() !== '';
    const minVal = hasMin ? Number(draft.minPrice) : null;
    const maxVal = hasMax ? Number(draft.maxPrice) : null;
    if ((minVal !== null && minVal > MAX_SEARCH_PRICE) || (maxVal !== null && maxVal > MAX_SEARCH_PRICE)) {
      setPriceError('Mức giá tối đa hợp lệ là 1.000 tỷ đ.');
      return;
    }
    if (minVal !== null && maxVal !== null && minVal > maxVal) {
      setPriceError('Giá tối thiểu không được lớn hơn giá tối đa.');
      return;
    }
    setPriceError('');
    onApply(draft);
    onClose();
  };

  return (
    <View className="max-h-[85%] rounded-t-[24px] bg-white">
      {/* Sheet Header */}
      <View className="flex-row items-center justify-between border-b border-taca-border px-5 py-4">
        <Text className="text-base font-bold text-taca-text-main">
          Bộ lọc tìm kiếm
        </Text>
        <Pressable
          onPress={onClose}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Đóng bộ lọc"
          className="h-9 w-9 items-center justify-center rounded-full bg-taca-surface"
        >
          <X size={18} color="#475569" />
        </Pressable>
      </View>

      <ScrollView
        className="px-5"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingVertical: 16, gap: 20 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Category */}
        <View>
          <Text className="mb-2.5 text-sm font-bold text-taca-text-main">
            Danh mục
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Pressable
              onPress={() => setDraft((prev) => ({ ...prev, category: '' }))}
              className={`rounded-pill border px-3.5 py-2 ${
                !draft.category
                  ? 'border-taca-buyer bg-taca-buyer-light'
                  : 'border-taca-border bg-white'
              }`}
            >
              <Text
                className={`text-xs font-semibold ${
                  !draft.category ? 'text-taca-buyer' : 'text-taca-text-main'
                }`}
              >
                Tất cả
              </Text>
            </Pressable>
            {flattenCategoryTree(categories).map((cat) => {
              const active =
                resolvedDraftCategoryId === cat.id ||
                (Boolean(cat.slug) && draft.category === cat.slug);
              const prefix = cat.depth > 0 ? `${'› '.repeat(Math.min(cat.depth, 3))}` : '';
              return (
                <Pressable
                  key={cat.id}
                  onPress={() =>
                    setDraft((prev) => ({
                      ...prev,
                      category: active ? '' : cat.id,
                    }))
                  }
                  className={`rounded-pill border px-3.5 py-2 ${
                    active
                      ? 'border-taca-buyer bg-taca-buyer-light'
                      : 'border-taca-border bg-white'
                  }`}
                >
                  <Text
                    className={`text-xs font-semibold ${
                      active ? 'text-taca-buyer' : 'text-taca-text-main'
                    }`}
                  >
                    {prefix}{cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Price Range */}
        <View>
          <Text className="mb-2.5 text-sm font-bold text-taca-text-main">
            Khoảng giá (đ)
          </Text>
          <View className="mb-1.5 flex-row items-center gap-2.5">
            <TextInput
              value={String(draft.minPrice || '')}
              onChangeText={(val) => {
                setPriceError('');
                setDraft((prev) => ({
                  ...prev,
                  minPrice: val.replace(/[^0-9]/g, '').slice(0, 13),
                }));
              }}
              placeholder="Từ (VD: 500000)"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              returnKeyType="next"
              onSubmitEditing={() => maxPriceRef.current?.focus()}
              accessibilityLabel="Giá tối thiểu"
              className="h-11 flex-1 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-medium text-taca-text-main"
            />
            <Text className="text-slate-400">–</Text>
            <TextInput
              ref={maxPriceRef}
              value={String(draft.maxPrice || '')}
              onChangeText={(val) => {
                setPriceError('');
                setDraft((prev) => ({
                  ...prev,
                  maxPrice: val.replace(/[^0-9]/g, '').slice(0, 13),
                }));
              }}
              placeholder="Đến (VD: 5000000)"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              returnKeyType="done"
              accessibilityLabel="Giá tối đa"
              className="h-11 flex-1 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-medium text-taca-text-main"
            />
          </View>
          {draft.minPrice || draft.maxPrice ? (
            <Text className="mb-2 text-[11px] font-medium text-taca-buyer">
              {draft.minPrice ? `Từ ${formatPriceVnd(Number(draft.minPrice))}` : 'Từ 0đ'}
              {' – '}
              {draft.maxPrice ? formatPriceVnd(Number(draft.maxPrice)) : 'Không giới hạn'}
            </Text>
          ) : (
            <View className="mb-2" />
          )}
          {priceError ? (
            <Text className="mb-2.5 text-xs font-medium text-rose-600">
              {priceError}
            </Text>
          ) : null}

          <View className="flex-row flex-wrap gap-2">
            {PRICE_PRESETS.map((preset) => {
              const active =
                String(draft.minPrice) === preset.min &&
                String(draft.maxPrice) === preset.max;
              return (
                <Pressable
                  key={preset.label}
                  onPress={() => applyPresetPrice(preset)}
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
                    {preset.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {/* Brand (Single-select matching Search Service scalar brand param) */}
        <View>
          <Text className="mb-2.5 text-sm font-bold text-taca-text-main">
            Thương hiệu
          </Text>
          {brandChips.length > 0 ? (
            <View className="flex-row flex-wrap gap-2">
              {brandChips.map((brand) => {
                const active = draft.brand === brand;
                return (
                  <Pressable
                    key={brand}
                    onPress={() =>
                      setDraft((prev) => ({
                        ...prev,
                        brand: active ? '' : brand,
                      }))
                    }
                    className={`rounded-pill border px-3.5 py-2 ${
                      active
                        ? 'border-taca-buyer bg-taca-buyer-light'
                        : 'border-taca-border bg-white'
                    }`}
                  >
                    <Text
                      className={`text-xs font-semibold ${
                        active ? 'text-taca-buyer' : 'text-taca-text-main'
                      }`}
                    >
                      {brand}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <TextInput
              value={String(draft.brand || '')}
              onChangeText={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  brand: val.slice(0, 120),
                }))
              }
              placeholder="Nhập tên thương hiệu (VD: Apple, Sony...)"
              placeholderTextColor="#94A3B8"
              className="h-11 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-medium text-taca-text-main"
            />
          )}
        </View>

        {/* Dynamic Attributes from Search Service facets.attributes */}
        {availableAttributes &&
        typeof availableAttributes === 'object' &&
        Object.keys(availableAttributes).length > 0
          ? Object.entries(availableAttributes).map(([attrKey, buckets]) => {
              if (!Array.isArray(buckets) || buckets.length === 0) return null;
              const selectedVal = draft.attributes?.[attrKey] || '';
              return (
                <View key={attrKey}>
                  <Text className="mb-2.5 text-sm font-bold text-taca-text-main">
                    {formatFacetAttributeLabel(attrKey)}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {buckets.slice(0, 12).map((bucket) => {
                      const val = String(bucket?.value || bucket || '');
                      if (!val) return null;
                      const active = selectedVal === val;
                      return (
                        <Pressable
                          key={`${attrKey}-${val}`}
                          onPress={() =>
                            setDraft((prev) => {
                              const nextAttrs = { ...(prev.attributes || {}) };
                              if (active) delete nextAttrs[attrKey];
                              else nextAttrs[attrKey] = val;
                              return { ...prev, attributes: nextAttrs };
                            })
                          }
                          className={`rounded-pill border px-3.5 py-2 ${
                            active
                              ? 'border-taca-buyer bg-taca-buyer-light'
                              : 'border-taca-border bg-white'
                          }`}
                        >
                          <Text
                            className={`text-xs font-semibold ${
                              active ? 'text-taca-buyer' : 'text-taca-text-main'
                            }`}
                          >
                            {val}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })
          : null}
      </ScrollView>

      {/* Footer Actions */}
      <SafeAreaView
        edges={['bottom']}
        className="flex-row gap-3 border-t border-taca-border bg-white px-5 pb-4 pt-3"
      >
        <View className="flex-1">
          <Button title="Đặt lại" variant="outline" onPress={handleReset} />
        </View>
        <View className="flex-[1.5]">
          <Button
            title="Áp dụng"
            onPress={handleApply}
          />
        </View>
      </SafeAreaView>
    </View>
  );
}

export function FilterBottomSheet({
  visible,
  filters,
  categories = [],
  availableBrands = [],
  availableAttributes = {},
  onClose,
  onApply,
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        className="flex-1 justify-end bg-black/45"
      >
        <Pressable
          className="flex-1"
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Đóng bộ lọc"
        />
        {visible ? (
          <FilterBottomSheetContent
            initialFilters={filters}
            categories={categories}
            availableBrands={availableBrands}
            availableAttributes={availableAttributes}
            onClose={onClose}
            onApply={onApply}
          />
        ) : null}
      </KeyboardAvoidingView>
    </Modal>
  );
}
