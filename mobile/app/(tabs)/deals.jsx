import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Image } from 'expo-image';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Bell, Clock, Flame, ShoppingBag, Zap } from 'lucide-react-native';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/ui';
import { catalogApi } from '../../src/features/home/services/catalog.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatPriceVnd } from '../../src/lib/format';

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, totalSeconds);
  const hours = String(Math.floor(safe / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return `${hours} : ${minutes} : ${seconds}`;
};

export default function DealsScreen() {
  const router = useRouter();
  const [selectedSlotOverride, setSelectedSlotOverride] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [failedImages, setFailedImages] = useState({});

  const {
    data,
    dataUpdatedAt,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['deals', 'flash-sale'],
    queryFn: () => catalogApi.getFlashDeals(),
  });

  const slots = data?.slots || [];
  const deals = data?.deals || [];
  const baseCountdown = Number(data?.countdownSeconds || 0);
  const selectedSlot = selectedSlotOverride ?? data?.activeSlotId ?? null;
  const countdownTargetMs =
    baseCountdown > 0 && dataUpdatedAt > 0
      ? dataUpdatedAt + baseCountdown * 1000
      : 0;
  const remainingSeconds =
    countdownTargetMs > 0
      ? Math.max(0, Math.floor((countdownTargetMs - nowMs) / 1000))
      : 0;
  const isCountdownActive = countdownTargetMs > 0 && remainingSeconds > 0;

  useEffect(() => {
    if (!isCountdownActive) return undefined;
    const timer = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= countdownTargetMs) {
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [countdownTargetMs, isCountdownActive]);

  const activeSlotIdx = slots.findIndex((s) => s.id === data?.activeSlotId);
  const selectedSlotIdx = slots.findIndex((s) => s.id === selectedSlot);
  const selectedSlotObj = selectedSlotIdx >= 0 ? slots[selectedSlotIdx] : null;
  const isSelectedSlotEnded = Boolean(
    selectedSlotObj?.ended ||
      (activeSlotIdx > 0 && selectedSlotIdx >= 0 && selectedSlotIdx < activeSlotIdx)
  );

  const visibleDeals =
    slots.length > 0 && selectedSlot
      ? deals.filter((item) => item.slot === selectedSlot)
      : deals;

  const handleOpenProduct = (deal) => {
    if (!deal?.productId) return;
    router.push(`/product/${deal.productId}`);
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-sale" edges={['top']}>
      {/* Rose Flash Sale Header matching Penpot 29 - Deals & Flash Sale */}
      <View className="bg-taca-sale px-4 pb-3 pt-2.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Zap size={20} color="#FFFFFF" fill="#FFFFFF" />
            <Text className="text-lg font-bold text-white">Deal Hot Mỗi Ngày</Text>
          </View>

          {baseCountdown > 0 ? (
            <View className="flex-row items-center gap-1.5 rounded-pill bg-black/25 px-2.5 py-1">
              <Clock size={12} color="#FFFFFF" />
              <Text className="text-xs font-bold text-white">
                {remainingSeconds > 0
                  ? formatCountdown(remainingSeconds)
                  : 'Đã kết thúc'}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Time Slot Selector — chỉ hiển thị khi có khung giờ thực từ dữ liệu */}
        {slots.length > 0 ? (
          <View accessibilityRole="tablist" className="mt-3 flex-row gap-2">
            {slots.map((slot) => {
              const isSelected = selectedSlot === slot.id;
              return (
                <Pressable
                  key={slot.id}
                  onPress={() => setSelectedSlotOverride(slot.id)}
                  accessibilityRole="tab"
                  accessibilityLabel={`Khung giờ ${slot.time}, ${slot.status}`}
                  accessibilityState={{ selected: isSelected }}
                  className={`flex-1 items-center rounded-control py-2 active:opacity-80 ${
                    isSelected ? 'bg-white' : 'bg-white/15'
                  }`}
                >
                  <Text
                    className={`text-xs font-bold ${
                      isSelected ? 'text-taca-sale' : 'text-white'
                    }`}
                  >
                    {slot.time}
                  </Text>
                  <Text
                    numberOfLines={1}
                    className={`mt-0.5 text-[10px] font-medium ${
                      isSelected ? 'text-taca-text-main' : 'text-rose-100'
                    }`}
                  >
                    {slot.status}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>

      <View className="flex-1 bg-taca-surface">
      {isLoading ? (
        <View className="flex-1 p-4">
          <LoadingState message="Đang tải chương trình ưu đãi..." />
        </View>
      ) : isError ? (
        <View className="flex-1 p-4">
          <ErrorState
            title="Chưa thể tải danh sách ưu đãi"
            message={getSafeErrorMessage(
              error,
              'Không thể tải danh sách ưu đãi. Vui lòng thử lại.'
            )}
            onRetry={refetch}
          />
        </View>
      ) : visibleDeals.length === 0 ? (
        <View className="flex-1 p-4">
          <EmptyState
            icon={
              isSelectedSlotEnded ? (
                <Clock size={26} color="#64748B" />
              ) : (
                <Bell size={26} color="#0068A0" />
              )
            }
            title={
              slots.length > 0 && isSelectedSlotEnded
                ? `Khung giờ ${selectedSlot} đã kết thúc`
                : slots.length > 0 && selectedSlot
                  ? `Khung giờ ${selectedSlot} sắp mở bán`
                  : 'Chưa có chương trình ưu đãi phù hợp'
            }
            description={
              slots.length > 0 && data?.activeSlotId
                ? `Chuyển sang khung giờ ${data.activeSlotId} đang diễn ra để săn các sản phẩm giảm sâu.`
                : 'Hệ thống sẽ tự động cập nhật khi có sản phẩm khuyến mãi mới từ gian hàng.'
            }
            actionLabel={
              slots.length > 0 && data?.activeSlotId
                ? `Xem khung ${data.activeSlotId} đang diễn ra`
                : 'Tải lại'
            }
            onAction={() => {
              if (slots.length > 0 && data?.activeSlotId) {
                setSelectedSlotOverride(data.activeSlotId);
              } else {
                refetch();
              }
            }}
          />
        </View>
      ) : (
        <FlatList
          className="flex-1"
          data={visibleDeals}
          keyExtractor={(deal) => String(deal.id)}
          contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#E11D48"
              colors={['#E11D48']}
            />
          }
          renderItem={({ item: deal }) => {
            const hasProgress = typeof deal.soldPercent === 'number';
            return (
              <View className="flex-row gap-3 rounded-card border border-taca-border bg-white p-3">
                  <Pressable
                    onPress={() => handleOpenProduct(deal)}
                    accessibilityRole="button"
                    accessibilityLabel={`Xem ${deal.name}`}
                    className="relative h-24 w-24 overflow-hidden rounded-control bg-slate-100 active:opacity-90"
                  >
                    {deal.image && !failedImages[deal.image] ? (
                      <Image
                        source={{ uri: deal.image }}
                        style={{ width: '100%', height: '100%' }}
                        contentFit="cover"
                        cachePolicy="memory-disk"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [deal.image]: true }))
                        }
                      />
                    ) : (
                      <View className="flex-1 items-center justify-center">
                        <ShoppingBag size={24} color="#94A3B8" />
                      </View>
                    )}

                    {deal.discountLabel ? (
                      <View className="absolute left-1.5 top-1.5 rounded bg-taca-sale px-1.5 py-0.5">
                        <Text className="text-[10px] font-bold text-white">
                          {deal.discountLabel}
                        </Text>
                      </View>
                    ) : null}
                  </Pressable>

                  <View className="flex-1 justify-between">
                    <Pressable
                      onPress={() => handleOpenProduct(deal)}
                      accessibilityRole="button"
                      accessibilityLabel={deal.name}
                      className="active:opacity-80"
                    >
                      <Text
                        numberOfLines={2}
                        className="text-sm font-semibold leading-5 text-taca-text-main"
                      >
                        {deal.name}
                      </Text>

                      <View className="mt-1 flex-row flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <Text className="text-base font-bold text-taca-sale">
                          {formatPriceVnd(deal.price)}
                        </Text>
                        {Number(deal.originalPrice) > Number(deal.price) ? (
                          <Text className="text-xs text-slate-400 line-through">
                            {formatPriceVnd(deal.originalPrice)}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>

                    <View className="mt-2 flex-row items-end justify-between gap-2">
                      <View className="flex-1">
                        {deal.statusText ? (
                          <View className="mb-1 flex-row items-center gap-1">
                            <Flame
                              size={11}
                              color={deal.soldOut ? '#94A3B8' : '#E11D48'}
                            />
                            <Text
                              numberOfLines={1}
                              className={`text-[11px] font-medium ${
                                deal.soldOut ? 'text-slate-400' : 'text-taca-sale'
                              }`}
                            >
                              {deal.statusText}
                            </Text>
                          </View>
                        ) : null}
                        {hasProgress ? (
                          <View className="h-1.5 w-full overflow-hidden rounded-full bg-rose-100">
                            <View
                              className={`h-full rounded-full ${
                                deal.soldOut ? 'bg-slate-300' : 'bg-taca-sale'
                              }`}
                              style={{
                                width: `${Math.min(100, Math.max(8, deal.soldPercent))}%`,
                              }}
                            />
                          </View>
                        ) : null}
                      </View>

                      <Pressable
                        onPress={() => handleOpenProduct(deal)}
                        disabled={deal.soldOut}
                        accessibilityRole="button"
                        accessibilityLabel={
                          deal.soldOut ? `${deal.name} đã hết suất` : `Xem và mua ${deal.name}`
                        }
                        className={`h-11 items-center justify-center rounded-control px-3.5 ${
                          deal.soldOut ? 'bg-slate-200' : 'bg-taca-buyer'
                        }`}
                      >
                        <Text
                          className={`text-xs font-bold ${
                            deal.soldOut ? 'text-slate-500' : 'text-white'
                          }`}
                        >
                          {deal.soldOut ? 'Hết suất' : 'Xem & Mua'}
                        </Text>
                      </Pressable>
                  </View>
                </View>
              </View>
            );
          }}
        />
      )}
      </View>
    </SafeAreaView>
  );
}
