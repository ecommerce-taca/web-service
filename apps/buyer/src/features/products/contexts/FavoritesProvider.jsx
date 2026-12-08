import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import PropTypes from 'prop-types';
import { useToast } from '@taca/ui-components';
import { FavoritesContext } from './FavoritesContext';
import { PRODUCTS_CATALOG, productApi } from '../services/product.api';
import { useAuth } from '../../auth/hooks/useAuth';
import apiClient, { isMockMode } from '../../../../../../shared/utils/api-client';
import {
  applyOptimisticFavoriteToggle,
  executeFavoritesServerSync,
  getFavoriteItemId,
  handleFavoriteMutationError,
  reconcileMergedWithConcurrentMutations,
} from '../utils/favoritesSync';

const STORAGE_KEY = 'taca_user_favorites';
// Backend: GET /users/me/favorites trả tối đa 100/trang (docs auth-user), đủ cho danh sách yêu thích của một người
const SERVER_PAGE_SIZE = 100;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const readLocalFavorites = () => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {
    console.error('Failed to parse favorites from localStorage', e);
  }
  return [];
};

const idOf = (item) => String(item?.id || item?.product_id || '');

// Gọi thẳng API (favorites.api.js ghi kèm dữ liệu demo vào localStorage và nuốt lỗi → không dùng ở đây)
const serverFavorites = {
  list: (config = {}) =>
    apiClient.get('/users/me/favorites', { params: { page: 1, size: SERVER_PAGE_SIZE }, ...config }),
  add: (productId, config = {}) =>
    apiClient.post('/users/me/favorites', { product_id: productId }, config),
  remove: (productId, config = {}) =>
    apiClient.delete(`/users/me/favorites/${productId}`, config),
};

// Product Catalog item → shape mà ProductCard/WishlistPage đang dùng
const toFavoriteItem = (p) => ({
  ...p,
  id: p.product_id,
  product_id: p.product_id,
  name: p.title,
  price: p.price?.sale_price ?? p.price?.base_price ?? 0,
  originalPrice: p.price?.base_price,
  image: p.cover_media?.url || '',
  rating: p.rating_summary?.average_rating ?? 0,
  soldCount: p.rating_summary?.sold_count ?? 0,
});

// Lấy chi tiết (tên, giá, ảnh) cho danh sách product_id từ server; giữ thứ tự của server
const hydrate = async (productIds) => {
  if (!productIds.length) return [];
  const res = await productApi.getProducts({ product_ids: productIds, size: productIds.length });
  const items = Array.isArray(res?.data) ? res.data : (res?.data?.items || []);
  const byId = new Map(items.map((p) => [String(p.product_id), toFavoriteItem(p)]));
  return productIds.map((id) => byId.get(String(id)) || { id, product_id: id, name: `Sản phẩm #${id}`, price: 0, image: '' });
};

export const FavoritesProvider = ({ children }) => {
  const { user, isAuthenticated } = useAuth();
  const { toast } = useToast();
  const useServer = isAuthenticated && !isMockMode();
  const sessionKey = `${useServer}:${user?.id || ''}`;
  const [favorites, setFavorites] = useState(readLocalFavorites);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const favoritesRef = useRef(favorites);
  const syncRequestIdRef = useRef(0);
  const sessionGenerationRef = useRef(0);
  const sessionKeyRef = useRef(sessionKey);
  const mutationVersionRef = useRef(new Map());
  const activeAbortRef = useRef(null);

  useEffect(() => {
    favoritesRef.current = favorites;
  }, [favorites]);

  // Lưu bản sao vào localStorage: phục vụ khách chưa đăng nhập và đồng bộ giữa các tab
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(favorites));
    } catch (e) {
      console.error('Failed to save favorites to localStorage', e);
    }
  }, [favorites]);

  // Tab khác thay đổi danh sách → cập nhật tab này (sự kiện storage chỉ bắn ở các tab KHÁC)
  useEffect(() => {
    const onStorage = (e) => {
      if (e.key === STORAGE_KEY) setFavorites(readLocalFavorites());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const syncFromServer = useCallback(async () => {
    activeAbortRef.current?.abort();

    if (!useServer) {
      activeAbortRef.current = null;
      syncRequestIdRef.current += 1;
      setLoading(false);
      setError('');
      return;
    }

    const controller = new AbortController();
    activeAbortRef.current = controller;
    const requestId = ++syncRequestIdRef.current;
    const expectedSessionKey = sessionKeyRef.current;
    const expectedSessionGen = sessionGenerationRef.current;
    const mutationVersionsAtStart = new Map(mutationVersionRef.current);

    const isStale = () =>
      syncRequestIdRef.current !== requestId ||
      sessionGenerationRef.current !== expectedSessionGen ||
      sessionKeyRef.current !== expectedSessionKey;

    setLoading(true);
    setError('');

    await executeFavoritesServerSync({
      requestId,
      isStale,
      currentFavorites: favoritesRef.current,
      uuidRegex: UUID_RE,
      fetchServerList: () => serverFavorites.list({ signal: controller.signal }),
      addServerFavorite: (id) => serverFavorites.add(id, { signal: controller.signal }),
      hydrateItems: hydrate,
      onMerged: (merged) => {
        setFavorites((latestFavorites) => {
          const reconciled = reconcileMergedWithConcurrentMutations({
            mergedItems: merged,
            latestFavorites,
            mutationVersionsAtStart,
            getCurrentMutationVersion: (id) => mutationVersionRef.current.get(id),
          });
          favoritesRef.current = reconciled;
          return reconciled;
        });
      },
      onGuestSyncWarning: (msg) => {
        toast.warning(msg);
      },
      onError: (safeMessage, rawErr) => {
        console.error('Failed to load favorites from server', rawErr);
        setError(safeMessage);
      },
      onFinally: () => {
        if (!isStale()) {
          setLoading(false);
        }
      },
    });
  }, [useServer, toast]);

  // Đăng nhập / đổi user / đăng xuất: cô lập session & đẩy mục khách lên server
  const wasServer = useRef(useServer);
  useEffect(() => {
    if (sessionKeyRef.current !== sessionKey) {
      sessionKeyRef.current = sessionKey;
      sessionGenerationRef.current += 1;
      syncRequestIdRef.current += 1;
      mutationVersionRef.current.clear();
      activeAbortRef.current?.abort();
    }

    if (wasServer.current && !useServer) {
      favoritesRef.current = [];
      setFavorites([]);
      setError('');
      setLoading(false);
      wasServer.current = useServer;
      return undefined;
    }
    wasServer.current = useServer;

    syncFromServer();
    return () => {
      syncRequestIdRef.current += 1;
      activeAbortRef.current?.abort();
    };
  }, [sessionKey, useServer, syncFromServer]);

  // Check if an item is favorited
  const isFavorite = useCallback((productId) => {
    if (!productId) return false;
    const targetId = String(productId);
    return favorites.some(item => idOf(item) === targetId);
  }, [favorites]);

  const toLocalItem = (productOrId, productId) => {
    if (typeof productOrId === 'object' && productOrId.name) {
      return { ...productOrId, id: productId, product_id: productId };
    }
    const found = PRODUCTS_CATALOG.find(p => String(p.id) === String(productId));
    if (found) return { ...found, product_id: found.id };
    return { id: productId, product_id: productId, name: `Sản phẩm #${productId}`, price: 0, image: '', rating: 5.0, soldCount: 0 };
  };

  // Toggle favorite: cập nhật ngay (optimistic), đồng bộ server khi đã đăng nhập, lỗi thì hoàn tác đúng item
  const toggleFavorite = useCallback((productOrId) => {
    if (!productOrId) return false;

    const productId = typeof productOrId === 'object'
      ? productOrId.id || productOrId.product_id
      : productOrId;
    const targetId = String(productId);
    const newItem = toLocalItem(productOrId, productId);
    const optimistic = applyOptimisticFavoriteToggle(favoritesRef.current, targetId, newItem);

    favoritesRef.current = optimistic.nextList;
    setFavorites((prev) => applyOptimisticFavoriteToggle(prev, targetId, newItem).nextList);

    if (useServer) {
      const nextVersion = (mutationVersionRef.current.get(targetId) || 0) + 1;
      mutationVersionRef.current.set(targetId, nextVersion);
      const capturedSessionGen = sessionGenerationRef.current;

      const call = optimistic.wasExisting
        ? serverFavorites.remove(productId)
        : serverFavorites.add(productId);
      call.catch((e) => {
        console.error('Failed to sync favorite', e);
        handleFavoriteMutationError({
          err: e,
          targetId,
          mutationVersion: nextVersion,
          getCurrentMutationVersion: (id) => mutationVersionRef.current.get(id),
          sessionGeneration: capturedSessionGen,
          getCurrentSessionGeneration: () => sessionGenerationRef.current,
          rollbackInfo: {
            targetId,
            wasExisting: optimistic.wasExisting,
            removedItem: optimistic.removedItem,
            removedIndex: optimistic.removedIndex,
          },
          setFavorites: (updater) => {
            setFavorites((prev) => {
              const next = typeof updater === 'function' ? updater(prev) : updater;
              favoritesRef.current = next;
              return next;
            });
          },
          notifyError: toast.error,
          fallbackMessage: optimistic.wasExisting
            ? 'Không thể bỏ sản phẩm khỏi danh sách yêu thích.'
            : 'Không thể thêm sản phẩm vào danh sách yêu thích.',
        });
      });
    }
    return !optimistic.wasExisting;
  }, [useServer, toast]);

  // Remove specific item from favorites
  const removeFavorite = useCallback((productId) => {
    const targetId = String(productId);
    const removedIndex = favoritesRef.current.findIndex((item) => getFavoriteItemId(item) === targetId);
    const removedItem = removedIndex >= 0 ? favoritesRef.current[removedIndex] : null;
    const nextList = favoritesRef.current.filter((item) => getFavoriteItemId(item) !== targetId);

    favoritesRef.current = nextList;
    setFavorites((prev) => prev.filter((item) => getFavoriteItemId(item) !== targetId));

    if (useServer) {
      const nextVersion = (mutationVersionRef.current.get(targetId) || 0) + 1;
      mutationVersionRef.current.set(targetId, nextVersion);
      const capturedSessionGen = sessionGenerationRef.current;

      serverFavorites.remove(productId).catch((e) => {
        console.error('Failed to remove favorite', e);
        handleFavoriteMutationError({
          err: e,
          targetId,
          mutationVersion: nextVersion,
          getCurrentMutationVersion: (id) => mutationVersionRef.current.get(id),
          sessionGeneration: capturedSessionGen,
          getCurrentSessionGeneration: () => sessionGenerationRef.current,
          rollbackInfo: {
            targetId,
            wasExisting: Boolean(removedItem),
            removedItem,
            removedIndex,
          },
          setFavorites: (updater) => {
            setFavorites((prev) => {
              const next = typeof updater === 'function' ? updater(prev) : updater;
              favoritesRef.current = next;
              return next;
            });
          },
          notifyError: toast.error,
          fallbackMessage: 'Không thể bỏ sản phẩm khỏi danh sách yêu thích.',
        });
      });
    }
  }, [useServer, toast]);

  // Map representation for fast lookup
  const favoritesMap = useMemo(() => {
    const map = {};
    favorites.forEach(item => {
      const id = item.id || item.product_id;
      if (id) {
        map[id] = true;
        map[String(id)] = true;
      }
    });
    return map;
  }, [favorites]);

  const value = useMemo(() => ({
    favorites,
    favoritesMap,
    loading,
    error,
    retrySync: syncFromServer,
    isFavorite,
    toggleFavorite,
    removeFavorite,
  }), [favorites, favoritesMap, loading, error, syncFromServer, isFavorite, toggleFavorite, removeFavorite]);

  return (
    <FavoritesContext.Provider value={value}>
      {children}
    </FavoritesContext.Provider>
  );
};

FavoritesProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default FavoritesProvider;
