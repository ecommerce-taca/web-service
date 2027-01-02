import { useMemo, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Check,
  ChevronRight,
  LogIn,
  Minus,
  Package,
  Plus,
  ShoppingCart,
  Store,
  Trash2,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { useCart } from '../../src/features/cart/hooks/useCart';
import { calculateSelectedTotals } from '../../src/features/cart/services/cart-mapper';
import { MobileRecommendationSection } from '../../src/features/recommendations/components/MobileRecommendationSection';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatCurrencyVnd, formatPriceVnd } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';

function Checkbox({ checked, disabled, onPress, label }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={12}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={label}
      className={`h-5 w-5 items-center justify-center rounded border ${
        checked
          ? 'border-taca-buyer bg-taca-buyer'
          : 'border-slate-300 bg-white'
      } ${disabled ? 'opacity-40' : ''}`}
    >
      {checked ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
    </Pressable>
  );
}

export default function CartScreen() {
  const router = useRouter();
  const { isAuthenticated, user, requireAuth } = useAuth();
  const userScopeKey = String(user?.id || user?.user_id || user?.email || 'anon');
  const {
    items,
    groups,
    totalBadgeCount,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
    syncNotice,
    syncNoticeCanRetry,
    clearSyncNotice,
    isSyncingGuestCart,
    retryGuestSync,
    updateQuantity,
    removeItem,
  } = useCart();

  const [deselectedState, setDeselectedState] = useState({ scope: '', ids: new Set() });
  const [busyItemIds, setBusyItemIds] = useState(() => new Set());
  const busyItemIdsRef = useRef(new Set());
  const [bannerState, setBannerState] = useState({ scope: '', type: '', text: '' });

  const deselectedIds = useMemo(
    () => (deselectedState.scope === userScopeKey ? deselectedState.ids : new Set()),
    [deselectedState, userScopeKey]
  );
  const setDeselectedIds = (updater) => {
    setDeselectedState((prev) => {
      const base = prev.scope === userScopeKey ? prev.ids : new Set();
      const nextIds = typeof updater === 'function' ? updater(base) : updater;
      return { scope: userScopeKey, ids: nextIds };
    });
  };
  const banner =
    bannerState.scope === userScopeKey
      ? { type: bannerState.type, text: bannerState.text }
      : { type: '', text: '' };
  const setBanner = (next) => {
    setBannerState({ scope: userScopeKey, type: next?.type || '', text: next?.text || '' });
  };

  const markItemBusy = (itemKey, busy) => {
    if (busy) busyItemIdsRef.current.add(itemKey);
    else busyItemIdsRef.current.delete(itemKey);
    setBusyItemIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(itemKey);
      else next.delete(itemKey);
      return next;
    });
  };

  const selectableItems = useMemo(
    () => items.filter((item) => item.available),
    [items]
  );

  // Mặc định chọn tất cả sản phẩm khả dụng trừ những món người dùng bỏ chọn
  const selectedIds = useMemo(() => {
    const next = new Set();
    for (const item of selectableItems) {
      if (!deselectedIds.has(item.id)) {
        next.add(item.id);
      }
    }
    return next;
  }, [selectableItems, deselectedIds]);

  const allSelected =
    selectableItems.length > 0 &&
    selectableItems.every((item) => selectedIds.has(item.id));

  const totals = useMemo(
    () => calculateSelectedTotals(items, selectedIds),
    [items, selectedIds]
  );

  const cartRecSkus = useMemo(
    () => items.map((item) => item.skuId).filter(Boolean),
    [items]
  );
  const cartRecProductIds = useMemo(
    () => items.map((item) => item.productId).filter(Boolean),
    [items]
  );

  const toggleItem = (itemId) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const toggleShop = (shopItems) => {
    const eligible = shopItems.filter((item) => item.available);
    if (eligible.length === 0) return;
    const shopAllSelected = eligible.every((item) => selectedIds.has(item.id));
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      eligible.forEach((item) => {
        if (shopAllSelected) {
          next.add(item.id);
        } else {
          next.delete(item.id);
        }
      });
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setDeselectedIds(new Set(selectableItems.map((item) => item.id)));
    } else {
      setDeselectedIds(new Set());
    }
  };

  const handleChangeQuantity = async (item, nextQty) => {
    if (busyItemIdsRef.current.has(item.id)) return;
    setBanner({ type: '', text: '' });
    if (nextQty < 1) {
      confirmDelete(item);
      return;
    }
    if (nextQty > 999) return;
    try {
      markItemBusy(item.id, true);
      await updateQuantity({ itemId: item.itemId, quantity: nextQty });
    } catch (err) {
      setBanner({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể cập nhật số lượng sản phẩm.'),
      });
    } finally {
      markItemBusy(item.id, false);
    }
  };

  const confirmDelete = (item) => {
    const executeRemove = async () => {
      setBanner({ type: '', text: '' });
      try {
        markItemBusy(item.id, true);
        await removeItem(item.itemId);
        setDeselectedIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      } catch (err) {
        setBanner({
          type: 'error',
          text: getSafeErrorMessage(err, 'Không thể xóa sản phẩm khỏi giỏ hàng.'),
        });
      } finally {
        markItemBusy(item.id, false);
      }
    };

    const confirmText = `Bạn muốn bỏ "${item.name}" ra khỏi giỏ hàng?`;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && typeof window.confirm === 'function') {
      if (window.confirm(confirmText)) {
        executeRemove();
      }
      return;
    }

    Alert.alert(
      'Xóa sản phẩm khỏi giỏ hàng',
      confirmText,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Xóa',
          style: 'destructive',
          onPress: executeRemove,
        },
      ]
    );
  };

  const handleProceedCheckout = () => {
    setBanner({ type: '', text: '' });
    if (totals.selectedCount === 0) {
      setBanner({
        type: 'error',
        text: 'Vui lòng chọn ít nhất 1 sản phẩm khả dụng để tiếp tục đặt hàng.',
      });
      return;
    }
    if (totals.unavailableSelectedCount > 0) {
      setBanner({
        type: 'error',
        text: 'Vui lòng bỏ chọn các sản phẩm đã hết hàng hoặc ngừng kinh doanh.',
      });
      return;
    }
    if (!isAuthenticated) {
      requireAuth(
        () => router.push('/(tabs)/cart'),
        {
          heading: 'Đăng nhập để đồng bộ giỏ hàng & thanh toán',
          title: `${totals.selectedCount} sản phẩm đã chọn`,
          subtitle: `Tạm tính ${formatCurrencyVnd(totals.subtotal)}`,
        }
      );
      return;
    }
    router.push({
      pathname: '/checkout',
      params: { itemIds: Array.from(selectedIds).join(',') },
    });
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Header */}
      <View className="flex-row items-center justify-between border-b border-taca-border bg-white px-4 py-3.5">
        <View className="flex-row items-center gap-2">
          <Text className="text-lg font-bold text-taca-text-main">Giỏ hàng</Text>
          {totalBadgeCount > 0 ? (
            <Badge label={`${totalBadgeCount} món`} variant="info" />
          ) : null}
        </View>
        {!isAuthenticated ? (
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Đăng nhập để đồng bộ giỏ hàng"
            className="flex-row items-center gap-1 rounded-pill bg-taca-buyer-light px-3 py-1.5"
          >
            <LogIn size={13} color="#0068A0" />
            <Text className="text-xs font-bold text-taca-buyer">Đăng nhập</Text>
          </Pressable>
        ) : null}
      </View>

      {!isAuthenticated && items.length > 0 ? (
        <View className="flex-row items-center justify-between gap-2 border-b border-sky-200 bg-sky-50 px-4 py-2.5">
          <Text className="flex-1 text-xs leading-4 text-taca-buyer">
            Giỏ hàng tạm sẽ tự động đồng bộ vào tài khoản khi bạn đăng nhập.
          </Text>
          <Pressable
            onPress={() => router.push('/(auth)/login')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Đăng nhập ngay"
          >
            <Text className="text-xs font-bold text-taca-buyer underline">Đăng nhập</Text>
          </Pressable>
        </View>
      ) : null}

      {syncNotice ? (
        <View className="flex-row items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5">
          <Text className="flex-1 text-xs leading-4 text-amber-800">{syncNotice}</Text>
          <View className="flex-row items-center gap-1.5">
            {syncNoticeCanRetry ? (
              <Pressable
                onPress={() => retryGuestSync()}
                disabled={isSyncingGuestCart}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Thử đồng bộ lại giỏ hàng"
                className="rounded-control bg-amber-600 px-2.5 py-1"
              >
                <Text className="text-[11px] font-bold text-white">
                  {isSyncingGuestCart ? 'Đang đồng bộ...' : 'Thử lại'}
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              onPress={clearSyncNotice}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Đóng thông báo đồng bộ giỏ hàng"
              className="rounded-control border border-amber-300 bg-white px-2 py-1"
            >
              <Text className="text-[11px] font-bold text-amber-800">Đóng</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {isLoading ? (
        <LoadingState message="Đang đồng bộ giỏ hàng của bạn..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải giỏ hàng"
          message={getSafeErrorMessage(
            error,
            'Vui lòng kiểm tra kết nối mạng và thử lại.'
          )}
          onRetry={refetch}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<ShoppingCart size={26} color="#0068A0" />}
          title="Giỏ hàng đang trống"
          description="Khám phá sản phẩm nổi bật trên Taca và thêm vào giỏ hàng để đặt mua nhanh chóng."
          actionLabel="Khám phá ngay"
          onAction={() => router.replace('/(tabs)')}
        />
      ) : (
        <>
          <ScrollView
            className="flex-1"
            contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 24 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefetching}
                onRefresh={refetch}
                tintColor="#0068A0"
                colors={['#0068A0']}
              />
            }
          >
            {banner.text ? (
              <View
                className={`flex-row items-start justify-between gap-2 rounded-card border px-3.5 py-2.5 ${
                  banner.type === 'error'
                    ? 'border-rose-200 bg-rose-50'
                    : 'border-sky-200 bg-sky-50'
                }`}
              >
                <AlertCircle
                  size={16}
                  color={banner.type === 'error' ? '#E11D48' : '#0068A0'}
                />
                <Text
                  className={`flex-1 text-xs leading-5 ${
                    banner.type === 'error' ? 'text-taca-sale' : 'text-taca-buyer'
                  }`}
                >
                  {banner.text}
                </Text>
                <Pressable onPress={() => setBanner({ type: '', text: '' })} hitSlop={8}>
                  <Text
                    className={`text-xs font-bold ${
                      banner.type === 'error' ? 'text-taca-sale' : 'text-taca-buyer'
                    }`}
                  >
                    Đóng
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {groups.map((group) => {
              const eligible = group.items.filter((item) => item.available);
              const shopChecked =
                eligible.length > 0 &&
                eligible.every((item) => selectedIds.has(item.id));

              return (
                <View
                  key={group.shopId}
                  className="overflow-hidden rounded-card border border-taca-border bg-white"
                >
                  {/* Shop Header */}
                  <View className="flex-row items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                    <View className="flex-1 flex-row items-center gap-2.5">
                      <Checkbox
                        checked={shopChecked}
                        disabled={eligible.length === 0}
                        onPress={() => toggleShop(group.items)}
                        label={`Chọn tất cả sản phẩm của ${group.shopName}`}
                      />
                      <Pressable
                        onPress={() =>
                          group.shopId &&
                          group.shopId !== 'shop-unknown' &&
                          group.shopId !== 'shop-guest' &&
                          router.push(`/shop/${group.shopId}`)
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Xem gian hàng ${group.shopName}`}
                        className="flex-1 flex-row items-center gap-1.5"
                      >
                        <Store size={15} color="#0068A0" />
                        <Text
                          numberOfLines={1}
                          className="text-[13px] font-bold text-taca-text-main"
                        >
                          {group.shopName}
                        </Text>
                        <ChevronRight size={14} color="#94A3B8" />
                      </Pressable>
                    </View>
                  </View>

                  {/* Cart Items */}
                  {group.items.map((item, idx) => {
                    const isBusy = busyItemIds.has(item.id);
                    const checked = selectedIds.has(item.id);
                    return (
                      <View
                        key={item.id}
                        className={`px-3.5 py-3 ${
                          idx > 0 ? 'border-t border-slate-100' : ''
                        } ${!item.available ? 'bg-slate-50/70' : ''}`}
                      >
                        <View className="flex-row items-start gap-2.5">
                          <View className="pt-6">
                            <Checkbox
                              checked={checked}
                              disabled={!item.available}
                              onPress={() => toggleItem(item.id)}
                              label={`Chọn ${item.name}`}
                            />
                          </View>

                          <Pressable
                            onPress={() =>
                              item.productId && router.push(`/product/${item.productId}`)
                            }
                            className="h-20 w-20 items-center justify-center overflow-hidden rounded-control border border-slate-100 bg-taca-surface"
                          >
                            {item.image ? (
                              <Image
                                source={{ uri: item.image }}
                                contentFit="cover"
                                style={{ width: '100%', height: '100%' }}
                              />
                            ) : (
                              <Package size={24} color="#94A3B8" />
                            )}
                          </Pressable>

                          <View className="flex-1">
                            <View className="flex-row items-start justify-between gap-2">
                              <Pressable
                                className="flex-1"
                                onPress={() =>
                                  item.productId &&
                                  router.push(`/product/${item.productId}`)
                                }
                              >
                                <Text
                                  numberOfLines={2}
                                  className="text-[13px] font-semibold leading-4 text-taca-text-main"
                                >
                                  {item.name}
                                </Text>
                              </Pressable>
                              <Pressable
                                onPress={() => confirmDelete(item)}
                                disabled={isBusy}
                                hitSlop={10}
                                accessibilityRole="button"
                                accessibilityLabel={`Xóa ${item.name}`}
                                accessibilityState={{ disabled: isBusy, busy: isBusy }}
                                className={`h-8 w-8 items-center justify-center rounded-control ${isBusy ? 'opacity-40' : 'active:opacity-70'}`}
                              >
                                <Trash2 size={16} color="#94A3B8" />
                              </Pressable>
                            </View>

                            <View className="mt-1 self-start rounded bg-taca-surface px-2 py-0.5">
                              <Text
                                numberOfLines={1}
                                className="text-[11px] text-taca-text-muted"
                              >
                                {item.variant}
                              </Text>
                            </View>

                            {item.availabilityMessage ? (
                              <View className="mt-1.5">
                                <Badge
                                  label={item.availabilityMessage}
                                  variant={item.available ? 'warning' : 'danger'}
                                />
                              </View>
                            ) : null}

                            <View className="mt-2.5 flex-row items-center justify-between">
                              <Text className="text-sm font-bold text-taca-sale">
                                {formatCurrencyVnd(item.price)}
                              </Text>

                              {/* Quantity Stepper */}
                              <View className="flex-row items-center rounded-control border border-taca-border bg-white">
                                <Pressable
                                  onPress={() =>
                                    handleChangeQuantity(item, item.quantity - 1)
                                  }
                                  disabled={
                                    isBusy ||
                                    item.availabilityStatus === 'PRODUCT_UNAVAILABLE'
                                  }
                                  hitSlop={6}
                                  accessibilityRole="button"
                                  accessibilityLabel="Giảm số lượng"
                                  accessibilityState={{
                                    disabled:
                                      isBusy ||
                                      item.availabilityStatus === 'PRODUCT_UNAVAILABLE',
                                    busy: isBusy,
                                  }}
                                  className={`h-8 w-8 items-center justify-center ${
                                    isBusy ||
                                    item.availabilityStatus === 'PRODUCT_UNAVAILABLE'
                                      ? 'opacity-30'
                                      : 'active:opacity-70'
                                  }`}
                                >
                                  <Minus size={14} color="#0F172A" />
                                </Pressable>
                                <View className="min-w-[30px] items-center border-x border-taca-border px-1.5 py-1">
                                  <Text className="text-xs font-bold text-taca-text-main">
                                    {item.quantity}
                                  </Text>
                                </View>
                                <Pressable
                                  onPress={() =>
                                    handleChangeQuantity(item, item.quantity + 1)
                                  }
                                  disabled={isBusy || !item.available || item.quantity >= 999}
                                  hitSlop={6}
                                  accessibilityRole="button"
                                  accessibilityLabel="Tăng số lượng"
                                  accessibilityState={{
                                    disabled: isBusy || !item.available || item.quantity >= 999,
                                    busy: isBusy,
                                  }}
                                  className={`h-8 w-8 items-center justify-center ${
                                    isBusy || !item.available || item.quantity >= 999
                                      ? 'opacity-30'
                                      : 'active:opacity-70'
                                  }`}
                                >
                                  <Plus size={14} color="#0F172A" />
                                </Pressable>
                              </View>
                            </View>
                          </View>
                        </View>
                      </View>
                    );
                  })}
                </View>
              );
            })}

            <MobileRecommendationSection
              placement="CART"
              title="Gợi ý mua thêm"
              cartSkus={cartRecSkus}
              excludeProductIds={cartRecProductIds}
              limit={6}
              onPressProduct={(p) => router.push(`/product/${p.id}`)}
            />
          </ScrollView>

          {/* Sticky Checkout Bar */}
          <View className="border-t border-taca-border bg-white px-4 py-3">
            <View className="flex-row items-center justify-between gap-3">
              <Pressable
                onPress={toggleAll}
                disabled={selectableItems.length === 0}
                hitSlop={8}
                accessibilityRole="checkbox"
                accessibilityLabel="Chọn tất cả sản phẩm"
                accessibilityState={{
                  checked: allSelected,
                  disabled: selectableItems.length === 0,
                }}
                className="min-h-[40px] flex-row items-center gap-2 active:opacity-75"
              >
                <View
                  className={`h-5 w-5 items-center justify-center rounded-md border ${
                    selectableItems.length === 0
                      ? 'border-slate-200 bg-slate-100'
                      : allSelected
                        ? 'border-taca-buyer bg-taca-buyer'
                        : 'border-slate-300 bg-white'
                  }`}
                >
                  {allSelected ? <Check size={13} color="#FFFFFF" strokeWidth={3} /> : null}
                </View>
                <Text className="text-xs font-semibold text-taca-text-main">
                  Tất cả
                </Text>
              </Pressable>

              <View className="flex-1 items-end">
                <Text className="text-[11px] text-taca-text-muted">Tạm tính</Text>
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  className="text-base font-bold text-taca-sale"
                >
                  {totals.subtotal > 0 ? formatPriceVnd(totals.subtotal) : '0đ'}
                </Text>
              </View>

              <View className="w-36">
                <Button
                  title={`Đặt hàng (${totals.totalQuantity})`}
                  size="sm"
                  onPress={handleProceedCheckout}
                  disabled={totals.selectedCount === 0}
                />
              </View>
            </View>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}
