import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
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
import { useCart } from '../../src/features/cart/hooks/useCart';
import { orderApi } from '../../src/features/orders/services/order.api';
import {
  formatCompactVoucherBadge,
  VOUCHER_INELIGIBLE_LABELS,
} from '../../src/features/orders/services/order-mapper';
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { showAlert } from '../../src/lib/alert';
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
  const { cartId } = useCart();
  const userScopeKey = user?.id || user?.user_id || user?.email || 'anon';
  const [activeTab, setActiveTab] = useState('ALL');
  const [copiedCode, setCopiedCode] = useState('');
  const [checkCode, setCheckCode] = useState('');
  const [checkLoading, setCheckLoading] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const [nowMs] = useState(() => Date.now());
  const copyTimerRef = useRef(null);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );

  const handleValidateQuickCode = async () => {
    const clean = checkCode.trim().toUpperCase();
    if (!clean) return;
    if (!isMockMode() && !cartId) {
      setCheckResult({
        valid: false,
        message: 'Vui lòng thêm sản phẩm vào giỏ hàng trước khi kiểm tra mã ưu đãi.',
      });
      return;
    }
    setCheckLoading(true);
    setCheckResult(null);
    try {
      const res = await orderApi.validateVoucher({ code: clean, cartId: cartId || undefined });
      if (res?.ambiguous) {
        setCheckResult({
          valid: false,
          message:
            'Có nhiều gian hàng dùng trùng mã này. Hãy chọn trực tiếp ở bước Thanh toán.',
        });
      } else if (res?.valid && res?.voucher) {
        const v = res.voucher;
        const isFreeshipUnquoted =
          v.scope === 'FREESHIP' &&
          (v.serverDiscountAmount === null || v.serverDiscountAmount === 0);
        const summaryText = isFreeshipUnquoted
          ? 'Mã vận chuyển hợp lệ — mức giảm sẽ được tính theo phí ship ở bước Thanh toán'
          : `Mã hợp lệ: Giảm ${
              v.serverDiscountAmount !== null
                ? formatCurrencyVnd(v.serverDiscountAmount)
                : v.discountType === 'PERCENT'
                  ? `${v.value}%`
                  : formatCurrencyVnd(v.value)
            }`;
        setCheckResult({
          valid: true,
          message: summaryText,
          subtitle: `Đơn từ ${formatCurrencyVnd(v.minOrder || 0)} · HSD: ${
            v.expiresAt ? formatDateVi(v.expiresAt) : 'Không giới hạn'
          }`,
        });
      } else {
        setCheckResult({
          valid: false,
          message:
            res?.message || 'Mã giảm giá không hợp lệ hoặc chưa đủ điều kiện áp dụng.',
        });
      }
    } catch (err) {
      setCheckResult({
        valid: false,
        message: getSafeErrorMessage(err, 'Không thể kiểm tra mã vào lúc này.'),
      });
    } finally {
      setCheckLoading(false);
    }
  };

  const handleCopyCode = async (code) => {
    const clean = String(code || '').trim();
    if (!clean) return;
    try {
      await Clipboard.setStringAsync(clean);
      setCopiedCode(clean);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedCode(''), 2000);
    } catch {
      showAlert('Mã giảm giá', clean);
    }
  };

  const handleUseNow = async (code) => {
    const clean = String(code || '').trim();
    if (clean) {
      await Clipboard.setStringAsync(clean).catch(() => {});
    }
    router.push('/(tabs)/cart');
  };

  const requestedScope =
    activeTab === 'PLATFORM' || activeTab === 'SHOP' || activeTab === 'FREESHIP'
      ? activeTab
      : undefined;

  const {
    data: vouchersResult,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['account', 'vouchers', userScopeKey, cartId || '', requestedScope || 'ALL'],
    queryFn: ({ signal }) =>
      orderApi.getAvailableVouchersWithMeta(
        {
          status: 'AVAILABLE',
          ...(requestedScope ? { scope: requestedScope } : {}),
          ...(cartId && !isMockMode() ? { cartId: String(cartId) } : {}),
        },
        { signal }
      ),
    enabled: Boolean(user) && activeTab !== 'REDEEMED',
  });

  const vouchers = useMemo(
    () => (Array.isArray(vouchersResult?.items) ? vouchersResult.items : []),
    [vouchersResult]
  );
  const degradedFreeshipFallback = Boolean(vouchersResult?.degradedFreeshipFallback);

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
        <>
          {degradedFreeshipFallback ? (
            <View className="border-b border-amber-200 bg-amber-50 px-4 py-2">
              <Text className="text-[11px] leading-4 text-amber-800">
                Danh sách mã miễn phí vận chuyển đang tạm bảo trì. Bạn vẫn có thể xem và sử dụng Voucher Sàn và Voucher Shop bình thường.
              </Text>
            </View>
          ) : null}
          <View className="border-b border-taca-border bg-white px-4 py-3">
            <View className="flex-row items-center gap-2">
              <TextInput
                value={checkCode}
                onChangeText={(text) => {
                  setCheckCode(text);
                  if (checkResult) setCheckResult(null);
                }}
                placeholder="Nhập mã voucher để kiểm tra nhanh..."
                placeholderTextColor="#94A3B8"
                autoCapitalize="characters"
                returnKeyType="done"
                onSubmitEditing={handleValidateQuickCode}
                className="h-10 flex-1 rounded-control border border-taca-border bg-taca-surface px-3 text-xs font-semibold text-taca-text-main"
              />
              <View className="w-24">
                <Button
                  title="Kiểm tra"
                  size="sm"
                  loading={checkLoading}
                  onPress={handleValidateQuickCode}
                />
              </View>
            </View>
            {checkResult ? (
              <View
                className={`mt-2 rounded-control border px-3 py-2 ${
                  checkResult.valid
                    ? 'border-emerald-200 bg-emerald-50'
                    : 'border-rose-200 bg-rose-50'
                }`}
              >
                <Text
                  className={`text-xs font-semibold ${
                    checkResult.valid ? 'text-emerald-800' : 'text-rose-700'
                  }`}
                >
                  {checkResult.message}
                </Text>
                {checkResult.subtitle ? (
                  <Text className="mt-0.5 text-[11px] text-emerald-700">
                    {checkResult.subtitle}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          <View className="border-b border-taca-border bg-white">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              accessibilityRole="tablist"
              contentContainerStyle={{ paddingHorizontal: 8, gap: 4 }}
            >
              {VOUCHER_TABS.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <Pressable
                    key={tab.id}
                    onPress={() => setActiveTab(tab.id)}
                    hitSlop={4}
                    accessibilityRole="tab"
                    accessibilityLabel={tab.label}
                    accessibilityState={{ selected: active }}
                    className={`min-h-[44px] items-center justify-center border-b-2 px-3.5 py-2.5 active:opacity-75 ${
                      active ? 'border-taca-buyer' : 'border-transparent'
                    }`}
                  >
                    <Text
                      numberOfLines={1}
                      className={`text-xs font-bold ${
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
        </>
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
            keyboardShouldPersistTaps="handled"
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
          keyboardShouldPersistTaps="handled"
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
            const expiryMs = v.expiresAt ? Date.parse(v.expiresAt) : NaN;
            const isExpired =
              v.serverIneligibleReason === 'EXPIRED' ||
              (Number.isFinite(expiryMs) && expiryMs <= nowMs);
            const isExpiringSoon =
              !isExpired &&
              Number.isFinite(expiryMs) &&
              expiryMs - nowMs <= 7 * 24 * 60 * 60 * 1000;
            const ineligibleText =
              v.serverEligible === false && v.serverIneligibleReason
                ? VOUCHER_INELIGIBLE_LABELS[v.serverIneligibleReason] ||
                  'Chưa đủ điều kiện áp dụng'
                : '';
            const badgeText = formatCompactVoucherBadge(v);

            return (
              <View
                key={v.id || v.code}
                className={`rounded-card border bg-white p-4 ${
                  isExpired ? 'border-slate-200 opacity-60' : 'border-taca-border'
                }`}
              >
                <View className="flex-row items-start justify-between gap-2">
                  <View className="flex-1 flex-row flex-wrap items-center gap-1.5">
                    <Badge
                      label={badgeText}
                      variant={
                        isExpired
                          ? 'neutral'
                          : isFreeship
                            ? 'success'
                            : isShop
                              ? 'warning'
                              : 'danger'
                      }
                    />
                    <Badge
                      label={v.code}
                      variant={isFreeship ? 'success' : isShop ? 'info' : 'danger'}
                    />
                    <Badge
                      label={
                        isFreeship
                          ? 'Vận chuyển'
                          : isShop
                            ? v.shopName || 'Voucher Shop'
                            : 'Taca Sàn'
                      }
                      variant="neutral"
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    className="shrink-0 text-[11px] text-slate-400"
                  >
                    HSD: {v.expiresAt ? formatDateVi(v.expiresAt) : 'Không giới hạn'}
                  </Text>
                </View>

                <Text className="mt-2 text-sm font-bold text-taca-text-main">
                  {v.title}
                </Text>
                {v.subtitle ? (
                  <Text className="mt-1 text-xs text-taca-text-muted">
                    {v.subtitle}
                  </Text>
                ) : null}

                {isExpiringSoon || isExpired || ineligibleText ? (
                  <View className="mt-2 flex-row flex-wrap gap-1.5">
                    {isExpired ? (
                      <Badge label="Đã hết hạn" variant="neutral" />
                    ) : isExpiringSoon ? (
                      <Badge label="Sắp hết hạn" variant="warning" />
                    ) : null}
                    {ineligibleText && !isExpired ? (
                      <Badge label={ineligibleText} variant="danger" />
                    ) : null}
                  </View>
                ) : null}

                <View className="mt-3 flex-row items-center justify-end gap-2">
                  <Button
                    title={
                      isExpired
                        ? 'Đã hết hạn'
                        : copiedCode === v.code
                          ? 'Đã chép mã'
                          : 'Sao chép mã'
                    }
                    size="sm"
                    variant="outline"
                    disabled={isExpired}
                    icon={
                      isExpired ? null : copiedCode === v.code ? (
                        <Check size={14} color="#10A048" />
                      ) : (
                        <Copy size={14} color="#0068A0" />
                      )
                    }
                    textClassName={
                      copiedCode === v.code ? 'text-taca-success' : 'text-taca-buyer'
                    }
                    onPress={() => handleCopyCode(v.code)}
                  />
                  {!isExpired ? (
                    <Button
                      title="Dùng ngay"
                      size="sm"
                      variant="secondary"
                      onPress={() => handleUseNow(v.code)}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
