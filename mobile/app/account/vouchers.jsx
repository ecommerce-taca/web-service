import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft, Ticket } from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { orderApi } from '../../src/features/orders/services/order.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatDateVi } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';

export default function MyVouchersScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';

  const {
    data: vouchers = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'vouchers', userScopeKey],
    queryFn: () => orderApi.getAvailableVouchers(),
  });

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
          className="h-11 w-11 items-center justify-center rounded-control"
        >
          <ChevronLeft size={22} color="#0F172A" />
        </Pressable>
        <Text className="text-base font-bold text-taca-text-main">
          Kho Voucher của tôi
        </Text>
        <View className="w-11" />
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải kho voucher..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải kho voucher"
          message={getSafeErrorMessage(error, 'Không thể kết nối máy chủ voucher. Vui lòng thử lại.')}
          onRetry={refetch}
        />
      ) : vouchers.length === 0 ? (
        <EmptyState
          icon={<Ticket size={26} color="#E11D48" />}
          title="Chưa có mã giảm giá nào"
          description="Các mã giảm giá Taca Sàn và miễn phí vận chuyển sẽ xuất hiện tại đây khi có chương trình ưu đãi."
          actionLabel="Khám phá ưu đãi"
          onAction={() => router.replace('/(tabs)/deals')}
        />
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
        >
          {vouchers.map((v) => {
            const scope = String(v.scope || '').toUpperCase();
            const isFreeship = scope === 'FREESHIP';
            const isShop = scope === 'SHOP';
            return (
              <View
                key={v.id || v.code}
                className="rounded-card border border-taca-border bg-white p-4"
              >
                <View className="flex-row items-center justify-between gap-2">
                  <View className="flex-row items-center gap-2">
                    <Badge
                      label={v.code}
                      variant={isFreeship ? 'success' : isShop ? 'info' : 'danger'}
                    />
                    <Badge
                      label={
                        isFreeship
                          ? 'Miễn phí vận chuyển'
                          : isShop
                            ? 'Voucher Shop'
                            : 'Voucher Taca Sàn'
                      }
                      variant="neutral"
                    />
                  </View>
                  {v.expiresAt ? (
                    <Text className="text-[11px] text-slate-400">
                      HSD: {formatDateVi(v.expiresAt)}
                    </Text>
                  ) : null}
                </View>

                <Text className="mt-2 text-sm font-bold text-taca-text-main">
                  {v.title}
                </Text>
                {v.subtitle ? (
                  <Text className="mt-1 text-xs text-taca-text-muted">
                    {v.subtitle}
                  </Text>
                ) : null}

                <View className="mt-3 items-end">
                  <Button
                    title="Dùng ngay"
                    size="sm"
                    variant="outline"
                    textClassName="text-taca-buyer"
                    onPress={() => router.push('/(tabs)/cart')}
                  />
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
