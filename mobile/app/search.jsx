import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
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
import { ProductCard } from '../src/components/ProductCard';
import { Button, EmptyState, ErrorState, LoadingState } from '../src/components/ui';
import { catalogApi } from '../src/features/home/services/catalog.api';
import { useWishlist } from '../src/features/products/hooks/useWishlist';
import {
  EMPTY_FILTERS,
  FilterBottomSheet,
} from '../src/features/search/components/FilterBottomSheet';
import { getSafeErrorMessage } from '../src/lib/api';
import { formatPriceVnd } from '../src/lib/format';
import { MOCK_TRENDING_SEARCHES } from '../src/lib/mock-data';
import { recentSearchStorage } from '../src/lib/storage';

const SORT_TABS = [
  { id: 'relevance', label: 'Liên quan' },
  { id: 'newest', label: 'Mới nhất' },
  { id: 'rating_desc', label: 'Đánh giá' },
  { id: 'price', label: 'Giá' },
];

const PAGE_SIZE = 12;

export default function SearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { isLiked, toggleWishlist } = useWishlist();

  const initialCategory = typeof params.category === 'string' ? params.category : '';
  const initialQuery = typeof params.q === 'string' ? params.q : '';
  const shouldStartWithResults = Boolean(initialCategory || initialQuery);

  const [keyword, setKeyword] = useState(initialQuery);
  const [debouncedKeyword, setDebouncedKeyword] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [isShowingResults, setIsShowingResults] = useState(shouldStartWithResults);
  const [sort, setSort] = useState('relevance');
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState({
    ...EMPTY_FILTERS,
    category: initialCategory,
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(
    params.openFilter === '1'
  );
  const [recentSearches, setRecentSearches] = useState([]);

  useEffect(() => {
    recentSearchStorage.getAll().then(setRecentSearches).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(keyword.trim());
    }, 180);
    return () => clearTimeout(timer);
  }, [keyword]);

  const { data: categories = [] } = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: () => catalogApi.getCategories(),
  });

  const { data: suggestions } = useQuery({
    queryKey: ['search', 'suggest', debouncedKeyword],
    queryFn: ({ signal }) =>
      catalogApi.getSearchSuggestions(debouncedKeyword, { signal }),
    enabled: !isShowingResults && debouncedKeyword.length >= 2,
  });

  const {
    data: searchResult,
    isLoading: isSearching,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['search', 'products', submittedQuery, sort, filters, page],
    queryFn: ({ signal }) =>
      catalogApi.searchProducts(
        {
          q: submittedQuery,
          category: filters.category,
          brand: filters.brand || undefined,
          minPrice: filters.minPrice || undefined,
          maxPrice: filters.maxPrice || undefined,
          sort,
          page: 1,
          size: page * PAGE_SIZE,
        },
        { signal }
      ),
    enabled: isShowingResults,
  });

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.category) count += 1;
    if (filters.brand) count += 1;
    if (filters.minPrice || filters.maxPrice) count += 1;
    return count;
  }, [filters]);

  const executeSearch = async (nextQuery, nextFilters = filters) => {
    const clean = String(nextQuery || '').trim();
    setKeyword(clean);
    setSubmittedQuery(clean);
    setFilters(nextFilters);
    setPage(1);
    setIsShowingResults(true);
    if (clean) {
      const updated = await recentSearchStorage.add(clean);
      setRecentSearches(updated);
    }
  };

  const handleSelectCategory = (catId) => {
    const nextFilters = { ...filters, category: catId };
    setFilters(nextFilters);
    setPage(1);
    setIsShowingResults(true);
  };

  const handleSortPress = (tabId) => {
    setPage(1);
    if (tabId === 'price') {
      setSort((prev) => (prev === 'price_asc' ? 'price_desc' : 'price_asc'));
      return;
    }
    setSort(tabId);
  };

  const handleClearAllFilters = () => {
    setFilters({ ...EMPTY_FILTERS });
    setPage(1);
  };

  const categoryNameById = useMemo(() => {
    const map = new Map();
    categories.forEach((cat) => map.set(cat.id, cat.name));
    return map;
  }, [categories]);

  const products = searchResult?.items || [];

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Sticky Search Header */}
      <View className="border-b border-taca-border bg-white px-3 py-2.5">
        <View className="flex-row items-center gap-2">
          <Pressable
            onPress={() => {
              if (isShowingResults && !shouldStartWithResults) {
                setIsShowingResults(false);
              } else {
                router.back();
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
              autoFocus={!shouldStartWithResults}
              className="ml-2 flex-1 text-sm text-taca-text-main"
            />
            {keyword ? (
              <Pressable
                onPress={() => {
                  setKeyword('');
                  setSubmittedQuery('');
                  setIsShowingResults(false);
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
        <ScrollView
          className="flex-1 bg-white"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        >
          {debouncedKeyword.length >= 2 && suggestions ? (
            <View className="gap-4">
              {/* Keyword Suggestions */}
              {suggestions.keywords.length > 0 ? (
                <View>
                  <Text className="mb-2 text-xs font-bold uppercase tracking-wide text-taca-text-muted">
                    Gợi ý từ khóa
                  </Text>
                  {suggestions.keywords.map((kw) => (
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
              ) : null}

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
                          hitSlop={6}
                          className="h-6 w-6 items-center justify-center rounded-full"
                        >
                          <X size={12} color="#94A3B8" />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {/* Trending Keywords */}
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
      ) : (
        /* VIEW 2: SEARCH RESULTS + SORT + FILTER CHIPS */
        <View className="flex-1">
          {/* Sort Bar */}
          <View className="flex-row border-b border-taca-border bg-white px-2">
            {SORT_TABS.map((tab) => {
              const isPriceTab = tab.id === 'price';
              const isActive = isPriceTab
                ? sort === 'price_asc' || sort === 'price_desc'
                : sort === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => handleSortPress(tab.id)}
                  className={`flex-1 flex-row items-center justify-center gap-1 border-b-2 py-3 ${
                    isActive ? 'border-taca-buyer' : 'border-transparent'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      isActive ? 'text-taca-buyer' : 'text-taca-text-muted'
                    }`}
                  >
                    {tab.label}
                    {isPriceTab && sort === 'price_asc'
                      ? ' ↑'
                      : isPriceTab && sort === 'price_desc'
                        ? ' ↓'
                        : ''}
                  </Text>
                  {isPriceTab && !isActive ? (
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
              className="max-h-12 border-b border-taca-border bg-white"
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
                    {categoryNameById.get(filters.category) || filters.category}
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

          <ScrollView
            className="flex-1"
            contentContainerStyle={{ padding: 16, paddingBottom: 32, flexGrow: 1 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefetching}
                onRefresh={refetch}
                tintColor="#0068A0"
                colors={['#0068A0']}
              />
            }
          >
            {isSearching ? (
              <LoadingState message="Đang tìm kiếm sản phẩm..." />
            ) : isError ? (
              <ErrorState
                title="Không thể tìm kiếm lúc này"
                message={getSafeErrorMessage(
                  error,
                  'Kết nối không ổn định. Vui lòng thử lại.'
                )}
                onRetry={refetch}
              />
            ) : products.length === 0 ? (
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
            ) : (
              <View>
                <Text className="mb-3 text-xs font-semibold text-taca-text-muted">
                  Tìm thấy {searchResult?.total ?? products.length} sản phẩm
                  {submittedQuery ? ` cho "${submittedQuery}"` : ''}
                </Text>

                <View className="flex-row flex-wrap justify-between gap-y-3">
                  {products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      isLiked={isLiked(product.id)}
                      onPress={(p) => router.push(`/product/${p.id}`)}
                      onToggleWishlist={toggleWishlist}
                    />
                  ))}
                </View>

                {products.length < (searchResult?.total ?? 0) ? (
                  <View className="mt-4">
                    <Button
                      title={`Xem thêm (${products.length}/${searchResult.total})`}
                      variant="outline"
                      onPress={() => setPage((prev) => prev + 1)}
                    />
                  </View>
                ) : null}
              </View>
            )}
          </ScrollView>
        </View>
      )}

      <FilterBottomSheet
        visible={filterSheetOpen}
        filters={filters}
        categories={categories}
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
