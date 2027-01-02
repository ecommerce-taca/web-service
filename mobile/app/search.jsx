import { useRef } from 'react';
import { Image } from 'expo-image';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpLeft,
  ChevronLeft,
  Clock,
  Search as SearchIcon,
  ShoppingBag,
  SlidersHorizontal,
  Tag,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react-native';
import { useMobileSearch } from '../src/features/search/hooks/useMobileSearch';
import { ProductCard } from '../src/components/ProductCard';
import { Button, EmptyState, ErrorState, LoadingState } from '../src/components/ui';
import { FilterBottomSheet } from '../src/features/search/components/FilterBottomSheet';
import { getSafeErrorMessage, isMockMode } from '../src/lib/api';
import { safeGoBack } from '../src/lib/navigation';
import { formatFacetAttributeLabel } from '../src/features/home/services/catalog-mapper';
import { formatPriceVnd } from '../src/lib/format';
import { MOCK_TRENDING_SEARCHES } from '../src/lib/mock-data';
import { recentSearchStorage } from '../src/lib/storage';

const SORT_TABS = [
  { id: 'relevance', label: 'Liên quan' },
  { id: 'newest', label: 'Mới nhất' },
  { id: 'rating_desc', label: 'Đánh giá' },
  { id: 'price', label: 'Giá' },
];

export default function SearchScreen() {
  const searchInputRef = useRef(null);
  const {
    categories,
    searchResult,
    isSearching,
    isRefetching,
    isFetchingNextPage,
    hasMore,
    loadMore,
    isError,
    error,
    refetch,
    router,
    isLiked,
    toggleWishlist,
    shouldStartWithResults,
    keyword,
    setKeyword,
    debouncedKeyword,
    submittedQuery,
    setSubmittedQuery,
    isShowingResults,
    setIsShowingResults,
    sort,
    setPage,
    filters,
    setFilters,
    filterSheetOpen,
    setFilterSheetOpen,
    recentSearches,
    setRecentSearches,
    suggestions,
    isSuggestionsLoading,
    isSuggestionsError,
    refetchSuggestions,
    activeFilterCount,
    executeSearch,
    handleSelectCategory,
    handleSortPress,
    handleClearAllFilters,
    categoryNameById,
    products,
  } = useMobileSearch();

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      {/* Sticky Search Header */}
      <View className="border-b border-taca-border bg-white px-3 py-2.5">
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={() => {
              if (isShowingResults && !shouldStartWithResults) {
                setIsShowingResults(false);
              } else {
                safeGoBack(router);
              }
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Quay lại"
            className="h-11 w-10 items-center justify-center rounded-control"
          >
            <ChevronLeft size={22} color="#0F172A" />
          </Pressable>

          <View className="h-11 flex-1 flex-row items-center rounded-card border border-taca-border bg-taca-surface px-3">
            <SearchIcon size={16} color="#0068A0" />
            <TextInput
              ref={searchInputRef}
              value={keyword}
              onChangeText={(text) => {
                setKeyword(text);
                if (isShowingResults) {
                  setIsShowingResults(false);
                }
              }}
              onFocus={() => {
                if (isShowingResults) {
                  setIsShowingResults(false);
                }
              }}
              onSubmitEditing={() => executeSearch(keyword)}
              placeholder="Tìm sản phẩm, thương hiệu..."
              placeholderTextColor="#94A3B8"
              returnKeyType="search"
              maxLength={200}
              accessibilityLabel="Ô tìm kiếm sản phẩm"
              autoFocus={!shouldStartWithResults}
              className="ml-2 flex-1 text-sm text-taca-text-main"
            />
            {keyword ? (
              <Pressable
                onPress={() => {
                  setKeyword('');
                  setSubmittedQuery('');
                  setIsShowingResults(false);
                  searchInputRef.current?.focus();
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Xóa từ khóa"
                className="h-7 w-7 items-center justify-center rounded-full bg-slate-200/80"
              >
                <X size={13} color="#475569" />
              </Pressable>
            ) : null}
          </View>

          {!isShowingResults ? (
            <Pressable
              onPress={() => executeSearch(keyword)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Tìm kiếm sản phẩm"
              className="h-11 items-center justify-center rounded-control bg-taca-buyer px-3.5"
            >
              <Text className="text-xs font-bold text-white">Tìm</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={() => setFilterSheetOpen(true)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Mở bộ lọc"
              className={`relative h-11 w-11 items-center justify-center rounded-control border ${
                activeFilterCount > 0
                  ? 'border-taca-buyer bg-taca-buyer-light'
                  : 'border-taca-border bg-white'
              }`}
            >
              <SlidersHorizontal
                size={18}
                color={activeFilterCount > 0 ? '#0068A0' : '#0F172A'}
              />
              {activeFilterCount > 0 ? (
                <View className="absolute -right-1 -top-1 h-4 min-w-[16px] items-center justify-center rounded-full bg-taca-sale px-1">
                  <Text className="text-[10px] font-bold text-white">
                    {activeFilterCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          )}
        </View>
      </View>

      {/* VIEW 1: TYPEAHEAD & DISCOVERY */}
      {!isShowingResults ? (
        <KeyboardAvoidingView
          className="flex-1 bg-white"
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            className="flex-1 bg-white"
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
          >
          {debouncedKeyword.length >= 2 && isSuggestionsLoading ? (
            <LoadingState message="Đang tải gợi ý tìm kiếm..." />
          ) : debouncedKeyword.length >= 2 && isSuggestionsError ? (
            <ErrorState
              title="Chưa thể tải gợi ý"
              message="Bạn vẫn có thể bấm Tìm để xem kết quả hoặc thử lại gợi ý."
              onRetry={refetchSuggestions}
            />
          ) : debouncedKeyword.length >= 2 && suggestions ? (
            <View className="gap-4">
              {/* Brand Suggestions */}
              {Array.isArray(suggestions.brands) && suggestions.brands.length > 0 ? (
                <View>
                  <Text className="mb-2 text-xs font-bold uppercase tracking-wide text-taca-text-muted">
                    Thương hiệu liên quan
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {suggestions.brands.map((brandName) => (
                      <Pressable
                        key={brandName}
                        onPress={() =>
                          executeSearch('', {
                            ...filters,
                            brand: brandName,
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Lọc theo thương hiệu ${brandName}`}
                        className="flex-row items-center gap-1.5 rounded-pill border border-slate-200 bg-taca-surface px-3 py-1.5"
                      >
                        <Text className="text-xs font-semibold text-taca-text-main">
                          {brandName}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Keyword Suggestions (loại trùng tên thương hiệu đã hiện ở cụm Thương hiệu liên quan) */}
              {(() => {
                const brandSet = new Set(
                  (Array.isArray(suggestions.brands) ? suggestions.brands : []).map((b) =>
                    String(b || '').trim().toLowerCase()
                  )
                );
                const dedupedKeywords = (Array.isArray(suggestions.keywords)
                  ? suggestions.keywords
                  : []
                ).filter((kw) => !brandSet.has(String(kw || '').trim().toLowerCase()));
                if (dedupedKeywords.length === 0) return null;
                return (
                  <View>
                    <Text className="mb-2 text-xs font-bold uppercase tracking-wide text-taca-text-muted">
                      Gợi ý từ khóa
                    </Text>
                    {dedupedKeywords.map((kw) => (
                      <Pressable
                        key={kw}
                        onPress={() => executeSearch(kw)}
                        className="flex-row items-center justify-between border-b border-slate-100 py-3"
                      >
                        <View className="flex-1 flex-row items-center gap-2.5 pr-3">
                          <SearchIcon size={15} color="#64748B" />
                          <Text
                            numberOfLines={1}
                            className="text-sm text-taca-text-main"
                          >
                            {kw}
                          </Text>
                        </View>
                        <ArrowUpLeft size={15} color="#94A3B8" />
                      </Pressable>
                    ))}
                  </View>
                );
              })()}

              {/* Matching Categories */}
              {suggestions.categories.length > 0 ? (
                <View>
                  <Text className="mb-2 text-xs font-bold uppercase tracking-wide text-taca-text-muted">
                    Danh mục liên quan
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {suggestions.categories.map((cat) => (
                      <Pressable
                        key={cat.id}
                        onPress={() => handleSelectCategory(cat.id)}
                        className="flex-row items-center gap-1.5 rounded-pill border border-taca-buyer-border bg-taca-buyer-light px-3 py-1.5"
                      >
                        <Tag size={12} color="#0068A0" />
                        <Text className="text-xs font-semibold text-taca-buyer">
                          {cat.name}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Top Product Previews */}
              {suggestions.topProducts.length > 0 ? (
                <View>
                  <Text className="mb-2 text-xs font-bold uppercase tracking-wide text-taca-text-muted">
                    Sản phẩm nổi bật
                  </Text>
                  <View className="gap-2.5">
                    {suggestions.topProducts.map((item) => (
                      <Pressable
                        key={item.id}
                        onPress={() => router.push(`/product/${item.id}`)}
                        className="flex-row items-center gap-3 rounded-card border border-taca-border bg-taca-surface p-2.5"
                      >
                        <View className="h-12 w-12 items-center justify-center overflow-hidden rounded-control bg-white">
                          {item.thumbnail ? (
                            <Image
                              source={{ uri: item.thumbnail }}
                              style={{ width: '100%', height: '100%' }}
                              contentFit="cover"
                            />
                          ) : (
                            <ShoppingBag size={18} color="#94A3B8" />
                          )}
                        </View>
                        <View className="flex-1">
                          <Text
                            numberOfLines={1}
                            className="text-xs font-semibold text-taca-text-main"
                          >
                            {item.title}
                          </Text>
                          {Number(item.price) > 0 ? (
                            <Text className="mt-0.5 text-xs font-bold text-taca-sale">
                              {formatPriceVnd(item.price)}
                            </Text>
                          ) : (
                            <Text className="mt-0.5 text-[11px] font-medium text-taca-buyer">
                              Xem chi tiết sản phẩm
                            </Text>
                          )}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : (
                <Pressable
                  onPress={() => executeSearch(keyword)}
                  className="rounded-card bg-taca-buyer-light px-4 py-3"
                >
                  <Text className="text-sm font-semibold text-taca-buyer">
                    Tìm tất cả sản phẩm cho &ldquo;{keyword.trim()}&rdquo;
                  </Text>
                </Pressable>
              )}
            </View>
          ) : (
            <View className="gap-6">
              {/* Recent Searches */}
              {recentSearches.length > 0 ? (
                <View>
                  <View className="mb-2.5 flex-row items-center justify-between">
                    <View className="flex-row items-center gap-1.5">
                      <Clock size={14} color="#64748B" />
                      <Text className="text-sm font-bold text-taca-text-main">
                        Tìm kiếm gần đây
                      </Text>
                    </View>
                    <Pressable
                      onPress={async () => {
                        await recentSearchStorage.clear();
                        setRecentSearches([]);
                      }}
                      hitSlop={8}
                      className="flex-row items-center gap-1"
                    >
                      <Trash2 size={13} color="#64748B" />
                      <Text className="text-xs font-semibold text-taca-text-muted">
                        Xóa tất cả
                      </Text>
                    </Pressable>
                  </View>

                  <View className="flex-row flex-wrap gap-2">
                    {recentSearches.map((item) => (
                      <View
                        key={item}
                        className="flex-row items-center rounded-pill border border-taca-border bg-taca-surface pl-3 pr-1.5"
                      >
                        <Pressable
                          onPress={() => executeSearch(item)}
                          className="py-1.5 pr-1.5"
                        >
                          <Text className="text-xs font-medium text-taca-text-main">
                            {item}
                          </Text>
                        </Pressable>
                        <Pressable
                          onPress={async () => {
                            const updated = await recentSearchStorage.remove(item);
                            setRecentSearches(updated);
                          }}
                          hitSlop={12}
                          accessibilityRole="button"
                          accessibilityLabel={`Xóa từ khóa ${item}`}
                          className="h-7 w-7 items-center justify-center rounded-full"
                        >
                          <X size={12} color="#94A3B8" />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Trending Keywords (chỉ hiển thị trong Mock mode để tránh rò mock ở Live mode) */}
              {isMockMode() ? (
                <View>
                  <View className="mb-2.5 flex-row items-center gap-1.5">
                    <TrendingUp size={15} color="#E11D48" />
                    <Text className="text-sm font-bold text-taca-text-main">
                      Từ khóa phổ biến
                    </Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2">
                    {MOCK_TRENDING_SEARCHES.map((term) => (
                      <Pressable
                        key={term}
                        onPress={() => executeSearch(term)}
                        className="rounded-pill border border-taca-border bg-white px-3.5 py-2"
                      >
                        <Text className="text-xs font-semibold text-taca-text-main">
                          {term}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Browse by Category */}
              <View>
                <Text className="mb-2.5 text-sm font-bold text-taca-text-main">
                  Khám phá theo danh mục
                </Text>
                <View className="flex-row flex-wrap gap-2">
                  {categories.map((cat) => (
                    <Pressable
                      key={cat.id}
                      onPress={() => handleSelectCategory(cat.id)}
                      className="rounded-card border border-taca-border bg-taca-surface px-3.5 py-2.5"
                    >
                      <Text className="text-xs font-semibold text-taca-buyer">
                        {cat.name}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            </View>
          )}
          </ScrollView>
        </KeyboardAvoidingView>
      ) : (
        /* VIEW 2: SEARCH RESULTS + SORT + FILTER CHIPS */
        <View className="flex-1">
          {/* Sort Bar */}
          <View
            accessibilityRole="tablist"
            className="flex-row border-b border-taca-border bg-white px-2"
          >
            {SORT_TABS.map((tab) => {
              const isPriceTab = tab.id === 'price';
              const isDisabledRelevance =
                tab.id === 'relevance' && !submittedQuery.trim();
              const isActive = isPriceTab
                ? sort === 'price_asc' || sort === 'price_desc'
                : sort === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  disabled={isDisabledRelevance}
                  onPress={() => handleSortPress(tab.id)}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.label}
                  accessibilityState={{
                    selected: isActive,
                    disabled: isDisabledRelevance,
                  }}
                  className={`flex-1 flex-row items-center justify-center gap-1 border-b-2 py-3 ${
                    isActive ? 'border-taca-buyer' : 'border-transparent'
                  } ${isDisabledRelevance ? 'opacity-40' : ''}`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      isActive ? 'text-taca-buyer' : 'text-taca-text-muted'
                    }`}
                  >
                    {tab.label}
                  </Text>
                  {isPriceTab && sort === 'price_asc' ? (
                    <ArrowUp size={12} color="#0068A0" />
                  ) : isPriceTab && sort === 'price_desc' ? (
                    <ArrowDown size={12} color="#0068A0" />
                  ) : isPriceTab && !isActive ? (
                    <ArrowUpDown size={12} color="#64748B" />
                  ) : null}
                </Pressable>
              );
            })}
          </View>

          {/* Active Filter Chips */}
          {activeFilterCount > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ flexGrow: 0 }}
              className="border-b border-taca-border bg-white"
              contentContainerStyle={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                gap: 8,
                alignItems: 'center',
              }}
            >
              {filters.category ? (
                <Pressable
                  onPress={() =>
                    setFilters((prev) => ({ ...prev, category: '' }))
                  }
                  className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1"
                >
                  <Text className="text-xs font-semibold text-taca-buyer">
                    {categoryNameById.get(filters.category) ||
                      (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                        String(filters.category)
                      )
                        ? 'Danh mục đã chọn'
                        : filters.category)}
                  </Text>
                  <X size={12} color="#0068A0" />
                </Pressable>
              ) : null}

              {filters.brand ? (
                <Pressable
                  onPress={() => {
                    setFilters((prev) => ({ ...prev, brand: '' }));
                    setPage(1);
                  }}
                  className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1"
                >
                  <Text className="text-xs font-semibold text-taca-buyer">
                    {filters.brand}
                  </Text>
                  <X size={12} color="#0068A0" />
                </Pressable>
              ) : null}

              {filters.shopId ? (
                <Pressable
                  onPress={() => {
                    setFilters((prev) => ({ ...prev, shopId: '', shopName: '' }));
                    setPage(1);
                  }}
                  className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1"
                >
                  <Text className="text-xs font-semibold text-taca-buyer">
                    Shop:{' '}
                    {filters.shopName ||
                      (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
                        String(filters.shopId)
                      )
                        ? 'Cửa hàng đã chọn'
                        : filters.shopId)}
                  </Text>
                  <X size={12} color="#0068A0" />
                </Pressable>
              ) : null}

              {filters.attributes && typeof filters.attributes === 'object'
                ? Object.entries(filters.attributes).map(([attrKey, attrVal]) =>
                    attrVal ? (
                      <Pressable
                        key={`chip-${attrKey}`}
                        onPress={() => {
                          setFilters((prev) => {
                            const nextAttrs = { ...(prev.attributes || {}) };
                            delete nextAttrs[attrKey];
                            return { ...prev, attributes: nextAttrs };
                          });
                          setPage(1);
                        }}
                        className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1"
                      >
                        <Text className="text-xs font-semibold text-taca-buyer">
                          {formatFacetAttributeLabel(attrKey)}: {attrVal}
                        </Text>
                        <X size={12} color="#0068A0" />
                      </Pressable>
                    ) : null
                  )
                : null}

              {filters.minPrice || filters.maxPrice ? (
                <Pressable
                  onPress={() => {
                    setFilters((prev) => ({ ...prev, minPrice: '', maxPrice: '' }));
                    setPage(1);
                  }}
                  className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1"
                >
                  <Text className="text-xs font-semibold text-taca-buyer">
                    {filters.minPrice ? formatPriceVnd(filters.minPrice) : '0đ'} –{' '}
                    {filters.maxPrice ? formatPriceVnd(filters.maxPrice) : '∞'}
                  </Text>
                  <X size={12} color="#0068A0" />
                </Pressable>
              ) : null}

              <Pressable onPress={handleClearAllFilters} className="px-2 py-1">
                <Text className="text-xs font-bold text-taca-sale">Xóa lọc</Text>
              </Pressable>
            </ScrollView>
          ) : null}

          {isSearching ? (
            <View className="flex-1 p-4">
              <LoadingState message="Đang tìm kiếm sản phẩm..." />
            </View>
          ) : isError ? (
            <View className="flex-1 p-4">
              <ErrorState
                title="Không thể tìm kiếm lúc này"
                message={getSafeErrorMessage(
                  error,
                  'Kết nối không ổn định. Vui lòng thử lại.'
                )}
                onRetry={refetch}
              />
            </View>
          ) : products.length === 0 ? (
            <View className="flex-1 p-4">
              <EmptyState
                icon={<SearchIcon size={26} color="#0068A0" />}
                title={
                  submittedQuery
                    ? `Không tìm thấy "${submittedQuery}"`
                    : 'Không có sản phẩm phù hợp'
                }
                description="Thử từ khóa khác ngắn gọn hơn hoặc xóa bớt tiêu chí lọc để xem thêm sản phẩm."
                actionLabel={
                  activeFilterCount > 0 ? 'Xóa bộ lọc' : 'Tìm từ khóa khác'
                }
                onAction={() => {
                  if (activeFilterCount > 0) {
                    handleClearAllFilters();
                  } else {
                    setIsShowingResults(false);
                  }
                }}
              />
            </View>
          ) : (
            <FlatList
              className="flex-1"
              data={products}
              numColumns={2}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              keyExtractor={(product) => String(product.id)}
              contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
              columnWrapperStyle={{ justifyContent: 'space-between', marginBottom: 12 }}
              refreshControl={
                <RefreshControl
                  refreshing={isRefetching}
                  onRefresh={refetch}
                  tintColor="#0068A0"
                  colors={['#0068A0']}
                />
              }
              ListHeaderComponent={
                <Text className="mb-3 text-xs font-semibold text-taca-text-muted">
                  Tìm thấy {searchResult?.total ?? products.length} sản phẩm
                  {submittedQuery ? ` cho "${submittedQuery}"` : ''}
                </Text>
              }
              renderItem={({ item: product }) => (
                <ProductCard
                  product={product}
                  isLiked={isLiked(product.id)}
                  onPress={(p) => router.push(`/product/${p.id}`)}
                  onToggleWishlist={toggleWishlist}
                />
              )}
              ListFooterComponent={
                hasMore ? (
                  <View className="mt-2">
                    <Button
                      title={
                        isFetchingNextPage
                          ? 'Đang tải thêm...'
                          : `Xem thêm (${products.length}/${searchResult?.total ?? products.length})`
                      }
                      variant="outline"
                      disabled={isFetchingNextPage}
                      onPress={loadMore}
                    />
                  </View>
                ) : null
              }
            />
          )}
        </View>
      )}

      <FilterBottomSheet
        visible={filterSheetOpen}
        filters={filters}
        categories={categories}
        availableBrands={
          Array.isArray(searchResult?.facets?.brand)
            ? searchResult.facets.brand.map((b) => String(b?.value || '')).filter(Boolean)
            : []
        }
        availableAttributes={
          searchResult?.facets?.attributes && typeof searchResult.facets.attributes === 'object'
            ? searchResult.facets.attributes
            : {}
        }
        onClose={() => setFilterSheetOpen(false)}
        onApply={(nextFilters) => {
          setFilters(nextFilters);
          setPage(1);
          setIsShowingResults(true);
        }}
      />
    </SafeAreaView>
  );
}
