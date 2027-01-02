import { useCallback, useEffect, useMemo, useState } from 'react';
import { Keyboard } from 'react-native';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { catalogApi } from '../../home/services/catalog.api';
import {
  flattenCategoryTree,
  resolveCategoryIdFromTree,
} from '../../home/services/catalog-mapper';
import { useWishlist } from '../../products/hooks/useWishlist';
import { EMPTY_FILTERS } from '../components/FilterBottomSheet';
import { recentSearchStorage } from '../../../lib/storage';

const PAGE_SIZE = 12;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function useMobileSearch() {
  const router = useRouter();
  const params = useLocalSearchParams();
  const { isLiked, toggleWishlist } = useWishlist();

  const initialCategory = typeof params.category === 'string' ? params.category : '';
  const initialQuery = typeof params.q === 'string' ? params.q : '';
  const initialShopId = typeof params.shopId === 'string' ? params.shopId : '';
  const initialShopName = typeof params.shopName === 'string' ? params.shopName : '';
  const shouldOpenFilterOnMount = params.openFilter === '1';
  const shouldStartWithResults = Boolean(
    initialCategory || initialQuery || initialShopId || shouldOpenFilterOnMount
  );

  const [keyword, setKeyword] = useState(initialQuery);
  const [debouncedKeyword, setDebouncedKeyword] = useState(initialQuery);
  const [submittedQuery, setSubmittedQuery] = useState(initialQuery);
  const [isShowingResults, setIsShowingResults] = useState(shouldStartWithResults);
  const [sort, setSort] = useState(initialQuery.trim() ? 'relevance' : 'newest');
  const [filters, setFilters] = useState({
    ...EMPTY_FILTERS,
    category: initialCategory,
    shopId: initialShopId,
    shopName: initialShopName,
  });
  const [filterSheetOpen, setFilterSheetOpen] = useState(shouldOpenFilterOnMount);
  const [recentSearches, setRecentSearches] = useState([]);

  useEffect(() => {
    recentSearchStorage.getAll().then(setRecentSearches).catch(() => {});
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedKeyword(keyword.trim().slice(0, 100));
    }, 180);
    return () => clearTimeout(timer);
  }, [keyword]);

  const { data: categories = [], isLoading: isCategoriesLoading } = useQuery({
    queryKey: ['catalog', 'categories'],
    queryFn: () => catalogApi.getCategories(),
  });

  const flatCategories = useMemo(
    () => flattenCategoryTree(categories),
    [categories]
  );

  const resolvedCategoryId = useMemo(
    () => resolveCategoryIdFromTree(categories, filters.category),
    [categories, filters.category]
  );

  const hasUnresolvedCategorySlug = Boolean(
    filters.category && !UUID_RE.test(String(filters.category).trim())
  );
  const safeSearchCategoryId =
    resolvedCategoryId && UUID_RE.test(String(resolvedCategoryId).trim())
      ? String(resolvedCategoryId).trim()
      : undefined;
  const isWaitingForCategoryTree =
    hasUnresolvedCategorySlug && !safeSearchCategoryId && isCategoriesLoading;

  const {
    data: suggestions,
    isLoading: isSuggestionsLoading,
    isError: isSuggestionsError,
    refetch: refetchSuggestions,
  } = useQuery({
    queryKey: ['search', 'suggest', debouncedKeyword],
    queryFn: ({ signal }) =>
      catalogApi.getSearchSuggestions(debouncedKeyword, { signal }),
    enabled: !isShowingResults && debouncedKeyword.length >= 2,
  });

  const effectiveSort =
    !submittedQuery.trim() && sort === 'relevance' ? 'newest' : sort;

  const {
    data: infiniteResult,
    isLoading: isSearchingRaw,
    isRefetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError,
    error,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['search', 'products', submittedQuery, effectiveSort, filters, safeSearchCategoryId],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      catalogApi.searchProducts(
        {
          q: submittedQuery,
          category: safeSearchCategoryId,
          shopId: filters.shopId || undefined,
          brand: filters.brand || undefined,
          minPrice: filters.minPrice || undefined,
          maxPrice: filters.maxPrice || undefined,
          attributes: filters.attributes,
          sort: effectiveSort,
          page: pageParam,
          size: PAGE_SIZE,
        },
        { signal }
      ),
    getNextPageParam: (lastPage, allPages) => {
      const loadedCount = allPages.reduce((sum, p) => sum + (p?.items?.length || 0), 0);
      const total = lastPage?.total ?? 0;
      const lastCount = lastPage?.items?.length || 0;
      const nextPage = allPages.length + 1;
      if (lastCount < PAGE_SIZE || loadedCount >= total || nextPage * PAGE_SIZE > 10000) {
        return undefined;
      }
      return nextPage;
    },
    enabled: isShowingResults && !isWaitingForCategoryTree,
  });
  const isSearching = isSearchingRaw || isWaitingForCategoryTree;

  const setPage = useCallback(() => {
    // Kept for backwards compatibility; useInfiniteQuery resets automatically on queryKey change.
  }, []);

  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const products = useMemo(() => {
    const pages = infiniteResult?.pages || [];
    const seen = new Set();
    const merged = [];
    for (const p of pages) {
      for (const item of p?.items || []) {
        const key = item?.id ?? item?.product_id;
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }, [infiniteResult]);

  const searchResult = useMemo(() => {
    const firstPage = infiniteResult?.pages?.[0];
    const lastPage = infiniteResult?.pages?.[infiniteResult.pages.length - 1];
    if (!firstPage) return undefined;
    return {
      ...lastPage,
      facets: firstPage?.facets ?? lastPage?.facets ?? null,
      items: products,
      total: lastPage?.total ?? firstPage?.total ?? products.length,
    };
  }, [infiniteResult, products]);

  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (filters.category) count += 1;
    if (filters.shopId) count += 1;
    if (filters.brand) count += 1;
    if (filters.minPrice || filters.maxPrice) count += 1;
    if (filters.attributes && typeof filters.attributes === 'object') {
      count += Object.values(filters.attributes).filter((v) => String(v || '').trim()).length;
    }
    return count;
  }, [filters]);

  const executeSearch = async (nextQuery, nextFilters = filters) => {
    Keyboard.dismiss();
    const clean = String(nextQuery || '').trim();
    const hadQuery = Boolean(submittedQuery.trim());
    setKeyword(clean);
    setSubmittedQuery(clean);
    if (clean && !hadQuery && sort === 'newest') {
      setSort('relevance');
    } else if (!clean && sort === 'relevance') {
      setSort('newest');
    }
    setFilters(nextFilters);
    setPage(1);
    setIsShowingResults(true);
    if (clean) {
      const updated = await recentSearchStorage.add(clean);
      setRecentSearches(updated);
    }
  };

  const handleSelectCategory = (catId) => {
    Keyboard.dismiss();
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
    flatCategories.forEach((cat) => {
      map.set(cat.id, cat.name);
      if (cat.slug) map.set(cat.slug, cat.name);
    });
    return map;
  }, [flatCategories]);

  return {
    categories,
    flatCategories,
    searchResult,
    isSearching,
    isRefetching,
    isFetchingNextPage,
    hasMore: Boolean(hasNextPage),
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
    sort: effectiveSort,
    rawSort: sort,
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
  };
}

export default useMobileSearch;
