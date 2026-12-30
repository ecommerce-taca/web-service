import { useState, useEffect, useMemo, useCallback, useRef, useContext } from 'react';
import PropTypes from 'prop-types';
import { CartContext } from './CartContext';
import { clearCheckoutIntent } from '../../checkout/utils/checkoutIntent';
import { AuthContext } from '../../auth/contexts/AuthContext';
import {
  isRawUuidSkuLabel,
  isUuidString,
} from '../services/cart.adapter';
import {
  cartApi,
  clearPendingBuyNow,
  createCartIdempotencyKey,
  extractProductImageUrl,
  getPendingBuyNow,
  getStoredCartId,
  getStoredGuestCart,
  getStoredLocalCart,
  saveStoredGuestCart,
  saveStoredLocalCart,
  saveItemMeta,
  savePendingBuyNow,
} from '../services/cart.api';
import {
  createCartSessionCoordinator,
  deriveCartAuthIdentity,
  PENDING_BUY_NOW_STATUS,
} from '../utils/guestCartSync';
import {
  CHECKOUT_INTENT_MODES,
  saveCheckoutIntent,
} from '../../checkout/utils/checkoutIntent';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';

const DEMO_MOCK_ITEMS = [
  {
    id: '1-IP16PM-256-NAT',
    itemId: '1-IP16PM-256-NAT',
    productId: '1',
    skuId: 'IP16PM-256-NAT',
    sku: 'IP16PM-256-NAT',
    shopId: 'shop-apple',
    name: 'iPhone 16 Pro Max 256GB',
    variant: 'Titan tự nhiên - SKU IP16PM-256-NAT',
    price: 29490000,
    lineTotal: 29490000,
    quantity: 1,
    available: true,
    availabilityStatus: 'AVAILABLE',
    image: 'https://images.unsplash.com/photo-1510557880182-3d4d3cba35a5?w=300&auto=format&fit=crop&q=80',
    shopName: 'Taca Apple Flagship Store',
  },
  {
    id: '2-SONY-XM5-BLK',
    itemId: '2-SONY-XM5-BLK',
    productId: '2',
    skuId: 'SONY-XM5-BLK',
    sku: 'SONY-XM5-BLK',
    shopId: 'shop-sony',
    name: 'Sony WH-1000XM5',
    variant: 'Đen - SKU SONY-XM5-BLK',
    price: 7490000,
    lineTotal: 7490000,
    quantity: 1,
    available: true,
    availabilityStatus: 'AVAILABLE',
    image: 'https://images.unsplash.com/photo-1618366712010-f4ae9c647dcb?w=300&auto=format&fit=crop&q=80',
    shopName: 'Sony Official Store',
  },
];

const hasAccessToken = () =>
  typeof window !== 'undefined' && Boolean(localStorage.getItem('taca_access_token'));

const mapGuestStoredItemToUiItem = (entry) => {
  const productId = entry.product_id;
  const skuId = entry.sku_id;
  const localItemId = `${productId}-${skuId}`;
  const price = Number(entry.price || 0);
  const qty = Math.max(1, Math.min(999, Number(entry.quantity || 1)));
  return {
    id: localItemId,
    itemId: localItemId,
    productId,
    skuId,
    sku: skuId,
    shopId: entry.shopId || null,
    name: entry.name || 'Sản phẩm',
    variant: entry.variant || '',
    price,
    lineTotal: price * qty,
    quantity: qty,
    available: true,
    availabilityStatus: 'AVAILABLE',
    image: entry.image || '',
    shopName: entry.shopName || '',
  };
};

const getInitialCart = () => {
  if (!isMockMode()) {
    if (!hasAccessToken()) {
      const guestStored = getStoredGuestCart();
      return Array.isArray(guestStored) && guestStored.length > 0
        ? guestStored.map(mapGuestStoredItemToUiItem)
        : [];
    }
    return [];
  }
  const stored = getStoredLocalCart();
  if (stored !== null) {
    return stored;
  }
  return DEMO_MOCK_ITEMS;
};

export const CartProvider = ({ children }) => {
  const authContext = useContext(AuthContext);
  const hasAuthContext = Boolean(authContext);
  const authIdentity = deriveCartAuthIdentity(authContext, hasAccessToken());
  const authOwnerKey = authIdentity.ownerKey;
  const authEmail = authIdentity.email;
  const authIsUserId = authIdentity.isUserId;

  const [initialCartSnapshot] = useState(() => {
    const initialItems = getInitialCart();
    return {
      items: initialItems,
      selectedIds: initialItems
        .filter((i) => i.available !== false)
        .map((i) => i.id),
    };
  });

  const [items, setItems] = useState(initialCartSnapshot.items);
  const [cartId, setCartId] = useState(getStoredCartId);
  const [selectedIds, setSelectedIds] = useState(initialCartSnapshot.selectedIds);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [cartSyncError, setCartSyncError] = useState(null);

  const debounceTimersRef = useRef({});
  const refreshAbortRef = useRef(null);
  const updateAbortControllersRef = useRef({});
  const updateSeqRef = useRef({});
  const inFlightAddKeysRef = useRef(new Set());
  const pendingAddIdempotencyRef = useRef(new Map());
  const itemsRef = useRef(items);
  const isMountedRef = useRef(true);
  const coordinatorRef = useRef(null);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    isMountedRef.current = true;
    const timers = debounceTimersRef.current;
    const updateControllers = updateAbortControllersRef.current;
    return () => {
      isMountedRef.current = false;
      Object.values(timers).forEach((timerId) => clearTimeout(timerId));
      const activeRefreshCtrl = refreshAbortRef.current;
      const hadInFlightRefresh = Boolean(activeRefreshCtrl && !activeRefreshCtrl.signal.aborted);
      activeRefreshCtrl?.abort();
      if (hadInFlightRefresh) {
        coordinatorRef.current?.markSyncInterrupted?.();
      }
      Object.values(updateControllers).forEach((ctrl) => ctrl?.abort());
    };
  }, []);

  const refreshCart = useCallback(async (expectedEpoch, expectedOwner) => {
    if (isMockMode() || !hasAccessToken()) {
      return;
    }
    const coord = coordinatorRef.current;
    const validExpectedEpoch =
      typeof expectedEpoch === 'number' && Number.isFinite(expectedEpoch)
        ? expectedEpoch
        : undefined;
    const validExpectedOwner =
      typeof expectedOwner === 'string' && expectedOwner.trim()
        ? expectedOwner
        : undefined;
    const guardEpoch = validExpectedEpoch ?? coord?.getEpoch();
    const guardOwner = validExpectedOwner ?? coord?.getActiveOwnerKey();
    const isStillValid = () =>
      isMountedRef.current &&
      (!coord || coord.isSessionActive(guardEpoch, guardOwner));

    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const res = await cartApi.getCart({ signal: controller.signal });
      if (!isStillValid() || controller.signal.aborted) {
        return { stale: !isStillValid(), canceled: controller.signal.aborted };
      }
      const remoteItems = res?.data?.items || [];
      setCartId(res?.data?.cart_id || null);
      setItems(remoteItems);
      setSelectedIds((prev) => {
        const availableSet = new Set(
          remoteItems.filter((i) => i.available !== false).map((i) => i.id)
        );
        if (prev.length === 0) {
          return Array.from(availableSet);
        }
        return prev.filter((id) => availableSet.has(id));
      });
      return { ok: true };
    } catch (err) {
      if (!isStillValid()) {
        return { stale: true, canceled: isCancellation(err) };
      }
      if (isCancellation(err)) {
        return { stale: false, canceled: true };
      }
      const errCode = err?.response?.data?.error?.code || err?.normalizedError?.code;
      const isCartGateway401 = errCode === 'CART_UNAUTHENTICATED';
      if (err?.status !== 401 || isCartGateway401) {
        setError(getSafeErrorMessage(err, 'Không thể tải giỏ hàng từ hệ thống.'));
      }
      return { ok: false, error: err };
    } finally {
      if (refreshAbortRef.current === controller) {
        refreshAbortRef.current = null;
        if (isStillValid()) {
          setLoading(false);
        }
      }
    }
  }, []);

  const getCoordinator = useCallback(() => {
    if (!coordinatorRef.current) {
      coordinatorRef.current = createCartSessionCoordinator({
        cartApi,
        refreshCart,
        setCartId,
        setItems,
        setSelectedIds,
        setError,
        setCartSyncError,
        clearDebounceTimers: () => {
          Object.values(debounceTimersRef.current).forEach((t) => clearTimeout(t));
          debounceTimersRef.current = {};
        },
        isMounted: () => isMountedRef.current,
      });
    }
    return coordinatorRef.current;
  }, [refreshCart]);

  const runLoginCartSync = useCallback(() => {
    if (isMockMode() || !hasAccessToken()) {
      return Promise.resolve({ synced: false, hasPending: false });
    }
    return getCoordinator().syncCurrentSession();
  }, [getCoordinator]);

  // Nguồn sự thật chính: theo dõi chuyển đổi authOwnerKey từ AuthProvider
  useEffect(() => {
    if (isMockMode()) return;
    getCoordinator().handleAuthTransition(authOwnerKey, {
      email: authEmail,
      isUserId: authIsUserId,
    });
  }, [authOwnerKey, authEmail, authIsUserId, getCoordinator]);

  // Fallback chỉ nghe event window khi không có AuthProvider bọc ngoài (hoặc luôn nghe auth:logout toàn cục)
  useEffect(() => {
    const coordinator = getCoordinator();

    const handleAuthLogin = () => {
      if (hasAuthContext || isMockMode() || !hasAccessToken()) return;
      coordinator.handleAuthTransition('__token__');
    };

    const handleAuthLogout = () => {
      coordinator.handleAuthLogoutEvent();
    };

    const handleInventoryChanged = (event) => {
      if (event?.detail?.action === 'ORDER_CANCELLED' && !isMockMode() && hasAccessToken()) {
        refreshCart();
      }
    };

    window.addEventListener('auth:login', handleAuthLogin);
    window.addEventListener('auth:logout', handleAuthLogout);
    window.addEventListener('taca:inventory-changed', handleInventoryChanged);
    return () => {
      window.removeEventListener('auth:login', handleAuthLogin);
      window.removeEventListener('auth:logout', handleAuthLogout);
      window.removeEventListener('taca:inventory-changed', handleInventoryChanged);
    };
  }, [getCoordinator, hasAuthContext, refreshCart]);

  // Chỉ lưu localStorage trong Mock mode để tránh rò rỉ giỏ Live giữa các tài khoản
  useEffect(() => {
    if (isMockMode()) {
      saveStoredLocalCart(items);
    }
  }, [items]);

  // Giữ selectedIds chỉ chứa các item còn tồn tại và khả dụng
  useEffect(() => {
    const validIds = new Set(
      items.filter((i) => i.available !== false).map((i) => i.id)
    );
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [items]);

  const clearError = useCallback(() => setError(null), []);

  const addToCart = useCallback(async (product, quantity = 1, options = {}) => {
    const productId = String(product?.product_id || product?.productId || product?.id || '').trim();
    const skuId = String(options?.sku_id || product?.sku_id || options?.sku || product?.sku || '').trim();
    const qty = Math.max(1, Math.min(999, Math.trunc(Number(quantity) || 1)));

    if (!productId || !skuId) {
      setError('Không xác định được mã sản phẩm hoặc phân loại (SKU).');
      return false;
    }

    const rawSkuCode = String(options?.sku || product?.sku || '').trim();
    const readableSkuCode = rawSkuCode && !isUuidString(rawSkuCode) ? rawSkuCode : '';
    const rawVariantCandidate =
      options?.variant ||
      product?.variant ||
      (options?.selectedAttributes && Object.values(options.selectedAttributes).filter(Boolean).join(' · ')) ||
      '';
    const variant =
      rawVariantCandidate && !isRawUuidSkuLabel(rawVariantCandidate)
        ? rawVariantCandidate
        : readableSkuCode
          ? `SKU: ${readableSkuCode}`
          : 'Tiêu chuẩn';
    const unitPrice = Number(product?.price ?? 0);
    const image = extractProductImageUrl(product);
    const shopName = product?.shop?.name || product?.shopName || '';
    const shopId = String(product?.shop?.id || product?.shop_id || product?.shopId || '');

    saveItemMeta(skuId, {
      image,
      shopName,
      variant: variant !== 'Tiêu chuẩn' ? variant : '',
      ...(readableSkuCode ? { skuCode: readableSkuCode } : {}),
    });
    setError(null);

    if (!isMockMode() && hasAccessToken()) {
      const coord = getCoordinator();
      const requestEpoch = coord.getEpoch();
      const requestOwner = coord.getActiveOwnerKey();
      const isSameSession = () =>
        isMountedRef.current && coord.isSessionActive(requestEpoch, requestOwner);

      const addSignature = `${requestOwner || 'auth'}:${productId}:${skuId}:${qty}`;
      if (inFlightAddKeysRef.current.has(addSignature)) {
        return false;
      }
      inFlightAddKeysRef.current.add(addSignature);
      const idempotencyKey =
        pendingAddIdempotencyRef.current.get(addSignature) || createCartIdempotencyKey();
      pendingAddIdempotencyRef.current.set(addSignature, idempotencyKey);

      try {
        const res = await cartApi.addItem(
          {
            product_id: productId,
            sku_id: skuId,
            quantity: qty,
            price: unitPrice,
          },
          idempotencyKey
        );
        pendingAddIdempotencyRef.current.delete(addSignature);
        if (!isSameSession()) return false;

        const data = res?.data || {};
        const realItemId = String(data.item_id || `${productId}-${skuId}`);
        const realCartId = data.cart_id || null;
        const realQty = Number(data.quantity) || qty;
        const realLineTotal = Number(data.line_total ?? unitPrice * realQty);

        if (realCartId) {
          setCartId(realCartId);
        }

        setItems((prevItems) => {
          const existingIndex = prevItems.findIndex(
            (i) => i.id === realItemId || (i.productId === productId && i.skuId === skuId)
          );
          if (existingIndex > -1) {
            const next = [...prevItems];
            const existing = next[existingIndex];
            next[existingIndex] = {
              ...existing,
              id: realItemId,
              itemId: realItemId,
              quantity: realQty,
              lineTotal: realLineTotal,
              price: realQty > 0 ? Math.round(realLineTotal / realQty) : existing.price,
              available: true,
              availabilityStatus: 'AVAILABLE',
            };
            return next;
          }

          return [
            ...prevItems,
            {
              id: realItemId,
              itemId: realItemId,
              productId,
              skuId,
              sku: skuId,
              shopId,
              name: product?.name || product?.title || 'Sản phẩm',
              variant,
              price: realQty > 0 ? Math.round(realLineTotal / realQty) : unitPrice,
              lineTotal: realLineTotal,
              quantity: realQty,
              available: true,
              availabilityStatus: 'AVAILABLE',
              image,
              shopName,
            },
          ];
        });

        if (options?.buyNow) {
          saveCheckoutIntent({
            mode: CHECKOUT_INTENT_MODES.BUY_NOW,
            items: [
              {
                itemId: realItemId,
                productId,
                skuId,
                shopId,
                quantity: qty,
                name: product?.name || product?.title || 'Sản phẩm',
                variant,
                price: realQty > 0 ? Math.round(realLineTotal / realQty) : unitPrice,
                image,
                shopName,
              },
            ],
            ownerKey: requestOwner,
          });
          setSelectedIds([realItemId]);
        } else {
          setSelectedIds((prev) => (prev.includes(realItemId) ? prev : [...prev, realItemId]));
        }
        return true;
      } catch (err) {
        const status = Number(err?.status ?? err?.response?.status ?? 0);
        const isRetryable = status === 0 || status === 408 || status === 429 || status >= 500;
        if (!isRetryable) {
          pendingAddIdempotencyRef.current.delete(addSignature);
        }
        if (!isSameSession()) return false;
        if (!isCancellation(err)) {
          setError(getSafeErrorMessage(err, 'Không thể thêm sản phẩm vào giỏ hàng.'));
        }
        if (err?.code === 'CART_VERSION_CONFLICT') {
          refreshCart(requestEpoch, requestOwner);
        }
        return false;
      } finally {
        inFlightAddKeysRef.current.delete(addSignature);
      }
    }

    // Guest / Mock mode local cart
    const localItemId = `${productId}-${skuId}`;
    let isDuplicatePendingBuyNow = false;
    if (!isMockMode() && !hasAccessToken()) {
      const guestItems = getStoredGuestCart();
      const existingGuestIdx = guestItems.findIndex(
        (entry) => entry.product_id === productId && entry.sku_id === skuId
      );
      const existingPendingBuyNow = options?.buyNow ? getPendingBuyNow() : null;
      isDuplicatePendingBuyNow = Boolean(
        options?.buyNow &&
        existingPendingBuyNow &&
        existingPendingBuyNow.status === PENDING_BUY_NOW_STATUS.PENDING_ADD &&
        !existingPendingBuyNow.ownerKey &&
        String(existingPendingBuyNow.product_id) === productId &&
        String(existingPendingBuyNow.sku_id) === skuId
      );
        if (isDuplicatePendingBuyNow) {
          // Repeated guest Mua ngay click for the same SKU before login: reuse pending intent instead of doubling quantity
          savePendingBuyNow({
            ...existingPendingBuyNow,
            quantity: qty,
            price: unitPrice,
            name: product?.name || product?.title || existingPendingBuyNow.name || 'Sản phẩm',
            variant: variant || existingPendingBuyNow.variant || '',
            image: image || existingPendingBuyNow.image || '',
            shopName: shopName || existingPendingBuyNow.shopName || '',
          });
        } else {
          if (existingGuestIdx > -1) {
            const nextGuest = [...guestItems];
            const nextQty = Math.min(999, Number(nextGuest[existingGuestIdx].quantity || 0) + qty);
            nextGuest[existingGuestIdx] = {
              ...nextGuest[existingGuestIdx],
              quantity: nextQty,
              price: unitPrice,
              name: product?.name || product?.title || nextGuest[existingGuestIdx].name || 'Sản phẩm',
              variant: variant || nextGuest[existingGuestIdx].variant || '',
              image: image || nextGuest[existingGuestIdx].image || '',
              shopName: shopName || nextGuest[existingGuestIdx].shopName || '',
              shopId: shopId || nextGuest[existingGuestIdx].shopId || null,
              status: 'PENDING_ADD',
              ownerKey: null,
              syncedItemId: null,
              idempotencyKey: createCartIdempotencyKey(),
            };
            saveStoredGuestCart(nextGuest);
          } else if (guestItems.length < 100) {
            saveStoredGuestCart([
              ...guestItems,
              {
                product_id: productId,
                sku_id: skuId,
                quantity: qty,
                price: unitPrice,
                name: product?.name || product?.title || 'Sản phẩm',
                variant,
                image,
                shopName,
                shopId,
                status: 'PENDING_ADD',
                ownerKey: null,
                syncedItemId: null,
                idempotencyKey: createCartIdempotencyKey(),
              },
            ]);
          }

          if (options?.buyNow) {
            savePendingBuyNow({
              status: PENDING_BUY_NOW_STATUS.PENDING_ADD,
              ownerKey: null,
              product_id: productId,
              sku_id: skuId,
              quantity: qty,
              name: product?.name || product?.title || 'Sản phẩm',
              variant,
              price: unitPrice,
              image,
              shopName,
              syncedCartId: null,
              syncedItemId: null,
              idempotencyKey: createCartIdempotencyKey(),
            });
          }
        }
    }
    if (!isDuplicatePendingBuyNow) {
      setItems((prevItems) => {
        const existingIndex = prevItems.findIndex((i) => i.id === localItemId);
        if (existingIndex > -1) {
          const next = [...prevItems];
          const nextQty = Math.min(999, next[existingIndex].quantity + qty);
          next[existingIndex] = {
            ...next[existingIndex],
            quantity: nextQty,
            lineTotal: next[existingIndex].price * nextQty,
          };
          return next;
        }

        if (prevItems.length >= 100) {
          setError('Giỏ hàng đã đạt giới hạn tối đa 100 sản phẩm.');
          return prevItems;
        }

        return [
          ...prevItems,
          {
            id: localItemId,
            itemId: localItemId,
            productId,
            skuId,
            sku: skuId,
            shopId,
            name: product?.name || product?.title || 'Sản phẩm',
            variant,
            price: unitPrice,
            lineTotal: unitPrice * qty,
            quantity: qty,
            available: true,
            availabilityStatus: 'AVAILABLE',
            image,
            shopName,
          },
        ];
      });
    }

    if (options?.buyNow) {
      saveCheckoutIntent({
        mode: CHECKOUT_INTENT_MODES.BUY_NOW,
        items: [
          {
            itemId: localItemId,
            productId,
            skuId,
            shopId,
            quantity: qty,
            name: product?.name || product?.title || 'Sản phẩm',
            variant,
            price: unitPrice,
            image,
            shopName,
          },
        ],
        ownerKey: null,
      });
      setSelectedIds([localItemId]);
    } else {
      setSelectedIds((prev) => (prev.includes(localItemId) ? prev : [...prev, localItemId]));
    }
    return true;
  }, [getCoordinator, refreshCart]);

  const removeFromCart = useCallback(async (itemId) => {
    if (debounceTimersRef.current[itemId]) {
      clearTimeout(debounceTimersRef.current[itemId]);
      delete debounceTimersRef.current[itemId];
    }
    if (updateAbortControllersRef.current[itemId]) {
      updateAbortControllersRef.current[itemId].abort();
      delete updateAbortControllersRef.current[itemId];
    }

    setError(null);
    setItems((prev) => prev.filter((i) => i.id !== itemId));

    if (!isMockMode() && hasAccessToken()) {
      const coord = getCoordinator();
      const requestEpoch = coord.getEpoch();
      const requestOwner = coord.getActiveOwnerKey();
      try {
        await cartApi.removeItem(itemId);
      } catch (err) {
        if (!coord.isSessionActive(requestEpoch, requestOwner)) return;
        if (err?.code !== 'CART_ITEM_NOT_FOUND' && !isCancellation(err)) {
          setError(getSafeErrorMessage(err, 'Không thể xóa sản phẩm khỏi giỏ hàng.'));
          refreshCart(requestEpoch, requestOwner);
        }
      }
    } else if (!isMockMode()) {
      const guestItems = getStoredGuestCart();
      if (guestItems.length > 0) {
        saveStoredGuestCart(
          guestItems.filter((entry) => `${entry.product_id}-${entry.sku_id}` !== itemId)
        );
      }
      const pendingBuyNow = getPendingBuyNow();
      if (pendingBuyNow && `${pendingBuyNow.product_id}-${pendingBuyNow.sku_id}` === itemId) {
        clearPendingBuyNow();
      }
    }
  }, [getCoordinator, refreshCart]);

  const updateQuantity = useCallback((itemId, newQuantity) => {
    const targetQty = Math.trunc(Number(newQuantity));
    if (!Number.isFinite(targetQty) || targetQty < 1) {
      return;
    }

    const currentItem = itemsRef.current.find((i) => i.id === itemId);
    if (!currentItem) {
      return;
    }

    const clampedQty = Math.min(999, targetQty);
    setError(null);

    const shouldRehydrateAfterUpdate =
      currentItem.availabilityStatus && currentItem.availabilityStatus !== 'AVAILABLE';

    setItems((prev) =>
      prev.map((i) =>
        i.id === itemId
          ? { ...i, quantity: clampedQty, lineTotal: i.price * clampedQty }
          : i
      )
    );

    if (!isMockMode() && hasAccessToken()) {
      if (debounceTimersRef.current[itemId]) {
        clearTimeout(debounceTimersRef.current[itemId]);
      }

      const coord = getCoordinator();
      const requestEpoch = coord.getEpoch();
      const requestOwner = coord.getActiveOwnerKey();
      const nextSeq = (updateSeqRef.current[itemId] || 0) + 1;
      updateSeqRef.current[itemId] = nextSeq;

      debounceTimersRef.current[itemId] = setTimeout(async () => {
        delete debounceTimersRef.current[itemId];
        if (!coord.isSessionActive(requestEpoch, requestOwner)) return;
        if (updateSeqRef.current[itemId] !== nextSeq) return;

        updateAbortControllersRef.current[itemId]?.abort();
        const controller = new AbortController();
        updateAbortControllersRef.current[itemId] = controller;

        try {
          const res = await cartApi.updateItemQuantity(itemId, clampedQty, {
            signal: controller.signal,
          });
          if (
            !coord.isSessionActive(requestEpoch, requestOwner) ||
            controller.signal.aborted ||
            updateSeqRef.current[itemId] !== nextSeq
          ) {
            return;
          }
          const data = res?.data;
          if (data && typeof data.quantity === 'number') {
            if (shouldRehydrateAfterUpdate) {
              refreshCart(requestEpoch, requestOwner);
              return;
            }
            setItems((prev) =>
              prev.map((i) =>
                i.id === itemId
                  ? {
                      ...i,
                      quantity: data.quantity,
                      lineTotal: Number(data.line_total ?? i.price * data.quantity),
                    }
                  : i
              )
            );
          }
        } catch (err) {
          if (
            !coord.isSessionActive(requestEpoch, requestOwner) ||
            controller.signal.aborted ||
            updateSeqRef.current[itemId] !== nextSeq
          ) {
            return;
          }
          if (!isCancellation(err)) {
            setError(getSafeErrorMessage(err, 'Không thể cập nhật số lượng sản phẩm.'));
            refreshCart(requestEpoch, requestOwner);
          }
        } finally {
          if (updateAbortControllersRef.current[itemId] === controller) {
            delete updateAbortControllersRef.current[itemId];
          }
        }
      }, 350);
    } else if (!isMockMode()) {
      const guestItems = getStoredGuestCart();
      if (guestItems.length > 0) {
        saveStoredGuestCart(
          guestItems.map((entry) =>
            `${entry.product_id}-${entry.sku_id}` === itemId
              ? {
                  ...entry,
                  quantity: clampedQty,
                  status: 'PENDING_ADD',
                  ownerKey: null,
                  syncedItemId: null,
                  idempotencyKey: createCartIdempotencyKey(),
                }
              : entry
          )
        );
      }
      const pendingBuyNow = getPendingBuyNow();
      if (pendingBuyNow && `${pendingBuyNow.product_id}-${pendingBuyNow.sku_id}` === itemId) {
        savePendingBuyNow({
          ...pendingBuyNow,
          quantity: clampedQty,
        });
      }
    }
  }, [refreshCart, getCoordinator]);

  const clearCart = useCallback(() => {
    Object.values(debounceTimersRef.current).forEach((t) => clearTimeout(t));
    debounceTimersRef.current = {};
    setItems([]);
    setSelectedIds([]);
    setCartId(null);
    setError(null);
    setCartSyncError(null);
    clearCheckoutIntent();
    cartApi.clearCart().catch(() => {});
  }, []);

  const toggleSelectItem = useCallback((itemId) => {
    setSelectedIds((prev) =>
      prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]
    );
  }, []);

  const selectAll = useCallback(() => {
    setSelectedIds(itemsRef.current.filter((i) => i.available !== false).map((i) => i.id));
  }, []);

  const deselectAll = useCallback(() => {
    setSelectedIds([]);
  }, []);

  const cartCount = useMemo(() => {
    return items.reduce((sum, item) => sum + item.quantity, 0);
  }, [items]);

  const selectedItems = useMemo(() => {
    return items.filter((item) => selectedIds.includes(item.id) && item.available !== false);
  }, [items, selectedIds]);

  const selectedSubtotal = useMemo(() => {
    return selectedItems.reduce((sum, item) => {
      const line = Number(item.lineTotal);
      if (Number.isFinite(line) && line >= 0) return sum + line;
      const price = Number(item.price) || 0;
      const qty = Number(item.quantity) || 0;
      return sum + price * qty;
    }, 0);
  }, [selectedItems]);

  const value = useMemo(() => ({
    cartId,
    items,
    loading,
    error,
    cartSyncError,
    cartCount,
    selectedIds,
    selectedItems,
    selectedSubtotal,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    refreshCart,
    retryCartSync: runLoginCartSync,
    clearError,
    toggleSelectItem,
    selectAll,
    deselectAll,
  }), [
    cartId,
    items,
    loading,
    error,
    cartSyncError,
    cartCount,
    selectedIds,
    selectedItems,
    selectedSubtotal,
    addToCart,
    updateQuantity,
    removeFromCart,
    clearCart,
    refreshCart,
    runLoginCartSync,
    clearError,
    toggleSelectItem,
    selectAll,
    deselectAll,
  ]);

  return (
    <CartContext.Provider value={value}>
      {children}
    </CartContext.Provider>
  );
};

CartProvider.propTypes = {
  children: PropTypes.node.isRequired,
};

export default CartProvider;
