import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, ChevronLeft, Copy, History, Ticket } from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { orderApi } from '../../src/features/orders/services/order.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatCurrencyVnd, formatDateVi } from '../../src/lib/format';
import { safeGoBack } from '../../src/lib/navigation';
import { useAuth } from '../../src/providers/AuthProvider';

const VOUCHER_TABS = [
  { id: 'ALL', label: 'Tất cả' },
  { id: 'PLATFORM', label: 'Taca Sàn' },
  { id: 'FREESHIP', label: 'Vận chuyển' },
  { id: 'SHOP', label: 'Shop' },
  { id: 'REDEEMED', label: 'Đã dùng' },
];

export default function MyVouchersScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  const [activeTab, setActiveTab] = useState('ALL');
  const [copiedCode, setCopiedCode] = useState('');
  const copyTimerRef = useRef(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );

  const handleCopyCode = async (code) => {
    const clean = String(code || '').trim();
    if (!clean) return;
    try {
      await Clipboard.setStringAsync(clean);
      setCopiedCode(clean);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      Alert.alert('Mã giảm giá', clean);
    }
  };

  const handleUseNow = async (code) => {
    const clean = String(code || '').trim();
    if (clean) {
      await Clipboard.setStringAsync(clean).catch(() => {});
    }
    router.push('/(tabs)/cart');
  };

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
    enabled: Boolean(user),
  });

  const {
    data: redemptionsData,
    isLoading: isLoadingRedemptions,
    isRefetching: isRefetchingRedemptions,
    isError: isRedemptionsError,
    error: redemptionsError,
    refetch: refetchRedemptions,
  } = useQuery({
    queryKey: ['account', 'voucher-redemptions', userScopeKey],
    queryFn: () => orderApi.getVoucherRedemptions(),
    enabled: Boolean(user) && activeTab === 'REDEEMED',
  });

  const filteredVouchers = useMemo(() => {
    if (activeTab === 'ALL') return vouchers;
    return vouchers.filter(
      (v) => String(v.scope || 'PLATFORM').toUpperCase() === activeTab
    );
  }, [vouchers, activeTab]);

  const redemptions = redemptionsData?.items || [];
  const totalSaved = Number(redemptionsData?.totalSaved || 0);

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      <View className="h-14 flex-row items-center justify-between border-b border-taca-border bg-white px-3">
        <Pressable
          onPress={() => safeGoBack(router)}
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

      {user ? (
        <View className="flex-row border-b border-taca-border bg-white px-2">
          {VOUCHER_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <Pressable
                key={tab.id}
                onPress={() => setActiveTab(tab.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                className={`flex-1 items-center border-b-2 py-3 ${
                  active ? 'border-taca-buyer' : 'border-transparent'
                }`}
              >
                <Text
                  className={`text-xs font-bold ${
                    active ? 'text-taca-buyer' : 'text-taca-text-muted'
                  }`}
                >
                  {tab.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {!user ? (
        <EmptyState
          icon={<Ticket size={28} color="#0068A0" />}
          title="Đăng nhập để xem kho Voucher"
          description="Vui lòng đăng nhập tài khoản Taca để xem và áp dụng các mã ưu đãi dành cho bạn."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      ) : activeTab === 'REDEEMED' ? (
        isLoadingRedemptions ? (
          <LoadingState message="Đang tải lịch sử sử dụng voucher..." />
        ) : isRedemptionsError ? (
          <ErrorState
            title="Không thể tải lịch sử voucher"
            message={getSafeErrorMessage(redemptionsError, 'Vui lòng thử lại sau.')}
            onRetry={refetchRedemptions}
          />
        ) : redemptions.length === 0 ? (
          <EmptyState
            icon={<History size={26} color="#0068A0" />}
            title="Chưa có voucher đã sử dụng"
            description="Lịch sử tiết kiệm từ các mã giảm giá bạn đã áp dụng sẽ hiển thị tại đây."
            actionLabel="Xem voucher khả dụng"
            onAction={() => setActiveTab('ALL')}
          />
        ) : (
          <ScrollView
            className="flex-1"
            contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
            refreshControl={
              <RefreshControl
                refreshing={isRefetchingRedemptions}
                onRefresh={refetchRedemptions}
                tintColor="#0068A0"
                colors={['#0068A0']}
              />
            }
          >
            {totalSaved > 0 ? (
              <View className="flex-row items-center justify-between rounded-card border border-emerald-200 bg-emerald-50 p-3.5">
                <Text className="text-xs font-semibold text-emerald-800">
                  Tổng tiền đã tiết kiệm từ Voucher
                </Text>
                <Text className="text-sm font-bold text-emerald-700">
                  {formatCurrencyVnd(totalSaved)}
                </Text>
              </View>
            ) : null}
            {redemptions.map((entry) => (
              <View
                key={entry.id}
                className="rounded-card border border-taca-border bg-white p-4"
              >
                <View className="flex-row items-center justify-between gap-2">
                  <Badge label={entry.code || 'VOUCHER'} variant="neutral" />
                  <Text className="text-xs font-bold text-emerald-600">
                    -{formatCurrencyVnd(entry.discountAmount)}
                  </Text>
                </View>
                <View className="mt-2 flex-row items-center justify-between">
                  <Text className="text-xs text-taca-text-muted">
                    {entry.orderNumber ? `Đơn hàng #${entry.orderNumber}` : 'Đã áp dụng cho đơn hàng'}
                  </Text>
                  {entry.redeemedAt ? (
                    <Text className="text-[11px] text-slate-400">
                      {formatDateVi(entry.redeemedAt)}
                    </Text>
                  ) : null}
                </View>
              </View>
            ))}
          </ScrollView>
        )
      ) : isLoading ? (
        <LoadingState message="Đang tải kho voucher..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải kho voucher"
          message={getSafeErrorMessage(error, 'Không thể kết nối máy chủ voucher. Vui lòng thử lại.')}
          onRetry={refetch}
        />
      ) : filteredVouchers.length === 0 ? (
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
          {filteredVouchers.map((v) => {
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

                <View className="mt-3 flex-row items-center justify-end gap-2">
                  <Button
                    title={copiedCode === v.code ? 'Đã chép mã' : 'Sao chép mã'}
                    size="sm"
                    variant="outline"
                    icon={
                      copiedCode === v.code ? (
                        <Check size={14} color="#10A048" />
                      ) : (
                        <Copy size={14} color="#0068A0" />
                      )
                    }
                    textClassName={copiedCode === v.code ? 'text-taca-success' : 'text-taca-buyer'}
                    onPress={() => handleCopyCode(v.code)}
                  />
                  <Button
                    title="Dùng ngay"
                    size="sm"
                    variant="secondary"
                    onPress={() => handleUseNow(v.code)}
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
