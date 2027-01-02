import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import {
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ChevronRight,
  CreditCard,
  LogIn,
  Package,
  Star,
  Store,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { orderApi } from '../../src/features/orders/services/order.api';
import {
  canPayOrderWithVnpay,
  getOrderStatusMeta,
  getPaymentStatusMeta,
  isDeliveredStatus,
  ORDER_STATUS_TABS,
} from '../../src/features/orders/services/order-mapper';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatCurrencyVnd, formatDateVi } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';

const ORDERS_PAGE_SIZE = 20;

export default function OrdersScreen() {
  const router = useRouter();
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  const [activeStatus, setActiveStatus] = useState('ALL');

  const {
    data,
    isLoading,
    isRefetching,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    isError,
    error,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['orders', 'list', userScopeKey, activeStatus],
    initialPageParam: 1,
    queryFn: ({ pageParam }) =>
      orderApi.getOrders({
        status: activeStatus,
        page: pageParam,
        size: ORDERS_PAGE_SIZE,
      }),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + (p?.items?.length || 0), 0);
      const total = Number(lastPage?.total ?? loaded);
      const lastLen = lastPage?.items?.length || 0;
      if (lastLen < ORDERS_PAGE_SIZE || loaded >= total) return undefined;
      return allPages.length + 1;
    },
    enabled: isAuthenticated,
  });

  const orders = useMemo(() => {
    const pages = data?.pages || [];
    const seen = new Set();
    const merged = [];
    for (const p of pages) {
      for (const item of p?.items || []) {
        const key = String(item?.id || item?.orderNumber || '');
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        merged.push(item);
      }
    }
    return merged;
  }, [data]);
  const totalOrders = Number(
    data?.pages?.[data.pages.length - 1]?.total ?? orders.length
  );
  const hasMoreOrders = Boolean(hasNextPage);

  if (!isAuthenticated) {
    return (
      <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
        <View className="border-b border-taca-border bg-white px-4 py-3.5">
          <Text className="text-lg font-bold text-taca-text-main">
            Đơn hàng của tôi
          </Text>
        </View>
        <EmptyState
          icon={<LogIn size={26} color="#0068A0" />}
          title="Đăng nhập để theo dõi đơn hàng"
          description="Xem trạng thái đơn hàng, hành trình vận chuyển và thanh toán VNPAY trực tiếp trên ứng dụng."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="border-b border-taca-border bg-white px-4 py-3.5">
        <Text className="text-lg font-bold text-taca-text-main">
          Đơn hàng của tôi
        </Text>
      </View>

      {/* Status Tabs (ORD-01) */}
      <View className="border-b border-taca-border bg-white px-3 py-2.5">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {ORDER_STATUS_TABS.map((tab) => {
            const active = activeStatus === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => {
                  setActiveStatus(tab.id);
                }}
                hitSlop={6}
                accessibilityRole="tab"
                accessibilityLabel={`Lọc đơn hàng ${tab.label}`}
                accessibilityState={{ selected: active }}
                className={`min-h-[36px] justify-center rounded-pill border px-3.5 py-1.5 ${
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
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải danh sách đơn hàng..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải đơn hàng"
          message={getSafeErrorMessage(
            error,
            'Dịch vụ đơn hàng tạm thời chưa phản hồi. Vui lòng thử lại sau.'
          )}
          onRetry={refetch}
        />
      ) : orders.length === 0 ? (
        <EmptyState
          icon={<Package size={26} color="#0068A0" />}
          title="Chưa có đơn hàng nào"
          description={
            activeStatus === 'ALL'
              ? 'Khám phá sản phẩm nổi bật và đặt đơn hàng đầu tiên ngay hôm nay.'
              : 'Không có đơn hàng nào ở trạng thái này.'
          }
          actionLabel={activeStatus === 'ALL' ? 'Mua sắm ngay' : 'Xem tất cả đơn'}
          onAction={() =>
            activeStatus === 'ALL'
              ? router.replace('/(tabs)')
              : setActiveStatus('ALL')
          }
        />
      ) : (
        <FlatList
          className="flex-1"
          data={orders}
          keyExtractor={(order) => String(order.id)}
          contentContainerStyle={{ padding: 14, gap: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
          renderItem={({ item: order }) => {
            const statusMeta = getOrderStatusMeta(order.status);
            const paymentMeta = getPaymentStatusMeta(order.payment?.status, order.payment?.method);
            const firstItem = order.items[0];
            const extraCount = Math.max(0, order.items.length - 1);
            const showSummaryLayout = order.isSummaryOnly || order.items.length === 0;
            const showPayVnpay = canPayOrderWithVnpay(order);
            const showReview = isDeliveredStatus(order.status);
            const orderDisplayTitle = order.hasShopName
              ? order.shopName
              : order.orderNumber
                ? `Đơn hàng #${order.orderNumber}`
                : 'Đơn hàng Taca';

            return (
              <Pressable
                onPress={() => router.push(`/account/order/${order.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Xem chi tiết ${orderDisplayTitle}, trạng thái ${statusMeta.label}`}
                className="overflow-hidden rounded-card border border-taca-border bg-white p-4 active:opacity-90"
              >
                {/* Top Header + Status */}
                <View className="flex-row items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                  <View className="flex-1 flex-row items-center gap-1.5">
                    {order.hasShopName ? (
                      <Store size={14} color="#0068A0" />
                    ) : (
                      <Package size={14} color="#0068A0" />
                    )}
                    <Text
                      numberOfLines={1}
                      className="flex-1 text-xs font-bold text-taca-text-main"
                    >
                      {orderDisplayTitle}
                    </Text>
                  </View>
                  <Badge label={statusMeta.label} variant={statusMeta.variant} />
                </View>

                {/* Summary or First Item Preview */}
                {showSummaryLayout ? (
                  <View className="mt-3 flex-row items-center justify-between gap-2 rounded-control bg-taca-surface p-3">
                    <View className="flex-1 gap-1">
                      <Text className="text-xs font-semibold text-taca-text-main">
                        {order.payment?.method === 'VNPAY'
                          ? 'Thanh toán VNPAY QR'
                          : 'Thanh toán khi nhận hàng (COD)'}
                      </Text>
                      <Text className="text-[11px] text-taca-text-muted">
                        Chạm để xem chi tiết sản phẩm & vận đơn
                      </Text>
                    </View>
                    <Badge label={paymentMeta.label} variant={paymentMeta.variant} />
                  </View>
                ) : (
                  <View className="mt-3 flex-row items-center gap-3">
                    <View className="h-16 w-16 items-center justify-center overflow-hidden rounded-control border border-slate-100 bg-taca-surface">
                      {firstItem.image ? (
                        <Image
                          source={{ uri: firstItem.image }}
                          contentFit="cover"
                          style={{ width: '100%', height: '100%' }}
                        />
                      ) : (
                        <Package size={20} color="#94A3B8" />
                      )}
                    </View>
                    <View className="flex-1">
                      <Text
                        numberOfLines={2}
                        className="text-xs font-semibold leading-4 text-taca-text-main"
                      >
                        {firstItem.name}
                      </Text>
                      {firstItem.variant ? (
                        <Text className="mt-0.5 text-[11px] text-taca-text-muted">
                          {firstItem.variant}
                        </Text>
                      ) : null}
                      <View className="mt-1 flex-row items-center justify-between">
                        <Text className="text-xs font-bold text-taca-text-main">
                          {formatCurrencyVnd(firstItem.unitPrice)}
                        </Text>
                        <Text className="text-xs text-taca-text-muted">
                          ×{firstItem.quantity}
                        </Text>
                      </View>
                    </View>
                  </View>
                )}

                {extraCount > 0 ? (
                  <Text className="mt-2 text-[11px] text-taca-text-muted">
                    + {extraCount} sản phẩm khác trong đơn
                  </Text>
                ) : null}

                {/* Footer Total & Actions */}
                <View className="mt-3 gap-2 border-t border-slate-100 pt-2.5">
                  {order.amounts?.hasSubtotal || order.amounts?.hasShippingFee ? (
                    <View className="flex-row flex-wrap items-center gap-x-3 gap-y-0.5">
                      {order.amounts?.hasSubtotal ? (
                        <Text className="text-[11px] text-taca-text-muted">
                          Tiền hàng: {formatCurrencyVnd(order.amounts.subtotal)}
                        </Text>
                      ) : null}
                      {order.amounts?.hasShippingFee ? (
                        <Text className="text-[11px] text-taca-text-muted">
                          Phí vận chuyển:{' '}
                          <Text
                            className={
                              order.amounts.netShippingFee === 0
                                ? 'font-semibold text-emerald-600'
                                : 'font-semibold text-taca-text-main'
                            }
                          >
                            {order.amounts.netShippingFee === 0
                              ? 'Miễn phí'
                              : formatCurrencyVnd(order.amounts.netShippingFee)}
                          </Text>
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  <View className="flex-row flex-wrap items-center justify-between gap-2">
                    <View className="flex-1">
                      <Text
                        numberOfLines={1}
                        className="text-[11px] text-taca-text-muted"
                      >
                        Đặt ngày {formatDateVi(order.createdAt)}
                      </Text>
                      <Text className="mt-0.5 text-sm font-bold text-taca-sale">
                        {formatCurrencyVnd(order.amounts.grandTotal)}
                      </Text>
                    </View>

                    <View className="flex-row items-center gap-2">
                      {showPayVnpay ? (
                        <Button
                          title="Thanh toán"
                          size="sm"
                          icon={<CreditCard size={13} color="#FFFFFF" />}
                          onPress={() => {
                            if (order.payment?.paymentId) {
                              router.push({
                                pathname: '/payment/vnpay',
                                params: {
                                  paymentId: order.payment.paymentId,
                                  orderId: order.id,
                                  orderNumber: order.orderNumber || '',
                                  amount:
                                    order.payment?.amount !== null &&
                                    order.payment?.amount > 0
                                      ? String(order.payment.amount)
                                      : '',
                                },
                              });
                            } else {
                              router.push(`/account/order/${order.id}`);
                            }
                          }}
                        />
                      ) : showReview ? (
                        <Button
                          title="Đánh giá"
                          size="sm"
                          variant="outline"
                          icon={<Star size={13} color="#D97706" />}
                          onPress={() => {
                            if (firstItem?.productId && firstItem?.skuId) {
                              router.push({
                                pathname: '/account/write-review',
                                params: {
                                  orderId: order.id,
                                  orderNumber: order.orderNumber || '',
                                  productId: firstItem.productId,
                                  skuId: firstItem.skuId,
                                  productName: firstItem.name,
                                  variantLabel: firstItem.variant,
                                  shopName: order.shopName,
                                },
                              });
                            } else {
                              router.push(`/account/order/${order.id}`);
                            }
                          }}
                        />
                      ) : (
                        <View className="flex-row items-center gap-0.5">
                          <Text className="text-xs font-semibold text-taca-buyer">
                            Chi tiết
                          </Text>
                          <ChevronRight size={15} color="#0068A0" />
                        </View>
                      )}
                    </View>
                  </View>
                </View>
              </Pressable>
            );
          }}
          ListFooterComponent={
            hasMoreOrders ? (
              <Button
                title={
                  isFetchingNextPage
                    ? 'Đang tải thêm...'
                    : `Xem thêm đơn hàng (${orders.length}/${totalOrders})`
                }
                variant="outline"
                loading={isFetchingNextPage}
                disabled={isFetchingNextPage}
                onPress={() => fetchNextPage()}
              />
            ) : null
          }
        />
      )}
    </SafeAreaView>
  );
}
