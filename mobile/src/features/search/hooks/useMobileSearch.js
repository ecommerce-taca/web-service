import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { catalogApi } from '../../home/services/catalog.api';
import { useWishlist } from '../../products/hooks/useWishlist';
import { EMPTY_FILTERS } from '../components/FilterBottomSheet';
import { recentSearchStorage } from '../../../lib/storage';

const PAGE_SIZE = 12;

export function useMobileSearch() {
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


  return {
    categories,
    searchResult,
    isSearching,
    isRefetching,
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
