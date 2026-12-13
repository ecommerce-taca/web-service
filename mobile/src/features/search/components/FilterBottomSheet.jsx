import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { Button } from '../../../components/ui';
import { MOCK_BRANDS } from '../../../lib/mock-data';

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
});

function FilterBottomSheetContent({
  initialFilters,
  categories,
  onClose,
  onApply,
}) {
  const [draft, setDraft] = useState(() => ({
    ...EMPTY_FILTERS,
    ...initialFilters,
  }));

  const applyPresetPrice = (preset) => {
    const isSame =
      String(draft.minPrice) === preset.min &&
      String(draft.maxPrice) === preset.max;
    setDraft((prev) => ({
      ...prev,
      minPrice: isSame ? '' : preset.min,
      maxPrice: isSame ? '' : preset.max,
    }));
  };

  const handleReset = () => {
    setDraft({ ...EMPTY_FILTERS });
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
            {categories.map((cat) => {
              const active = draft.category === cat.id;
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
                    {cat.name}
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
          <View className="mb-3 flex-row items-center gap-2.5">
            <TextInput
              value={String(draft.minPrice || '')}
              onChangeText={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  minPrice: val.replace(/[^0-9]/g, ''),
                }))
              }
              placeholder="Từ (VD: 500000)"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              className="h-11 flex-1 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-medium text-taca-text-main"
            />
            <Text className="text-slate-400">–</Text>
            <TextInput
              value={String(draft.maxPrice || '')}
              onChangeText={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  maxPrice: val.replace(/[^0-9]/g, ''),
                }))
              }
              placeholder="Đến (VD: 5000000)"
              placeholderTextColor="#94A3B8"
              keyboardType="numeric"
              className="h-11 flex-1 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-medium text-taca-text-main"
            />
          </View>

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
          <View className="flex-row flex-wrap gap-2">
            {MOCK_BRANDS.map((brand) => {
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
        </View>
      </ScrollView>

      {/* Footer Actions */}
      <View className="flex-row gap-3 border-t border-taca-border bg-white px-5 pb-6 pt-3">
        <View className="flex-1">
          <Button title="Đặt lại" variant="outline" onPress={handleReset} />
        </View>
        <View className="flex-[1.5]">
          <Button
            title="Áp dụng"
            onPress={() => {
              onApply(draft);
              onClose();
            }}
          />
        </View>
      </View>
    </View>
  );
}

export function FilterBottomSheet({
  visible,
  filters,
  categories = [],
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
      <View className="flex-1 justify-end bg-black/45">
        <Pressable className="flex-1" onPress={onClose} />
        {visible ? (
          <FilterBottomSheetContent
            initialFilters={filters}
            categories={categories}
            onClose={onClose}
            onApply={onApply}
          />
        ) : null}
      </View>
    </Modal>
  );
}
