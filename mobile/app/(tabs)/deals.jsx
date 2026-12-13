import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Bell, Clock, Flame, ShoppingBag, Zap } from 'lucide-react-native';
import { EmptyState, ErrorState, LoadingState } from '../../src/components/ui';
import { catalogApi } from '../../src/features/home/services/catalog.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/providers/AuthProvider';

const FLASH_SLOTS = [
  { id: '09:00', time: '09:00', status: 'Đã kết thúc', active: false },
  { id: '12:00', time: '12:00', status: 'Đang diễn ra', active: true },
  { id: '15:00', time: '15:00', status: 'Sắp mở bán', active: false },
  { id: '21:00', time: '21:00', status: 'Sắp mở bán', active: false },
];

const formatPriceVnd = (value) => {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 'Liên hệ';
  return `${numeric.toLocaleString('vi-VN')}đ`;
};

const formatCountdown = (totalSeconds) => {
  const safe = Math.max(0, totalSeconds);
  const hours = String(Math.floor(safe / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((safe % 3600) / 60)).padStart(2, '0');
  const seconds = String(safe % 60).padStart(2, '0');
  return `${hours} : ${minutes} : ${seconds}`;
};

export default function DealsScreen() {
  const { requireAuth } = useAuth();
  const [selectedSlot, setSelectedSlot] = useState('12:00');
  const [remainingSeconds, setRemainingSeconds] = useState(2 * 3600 + 14 * 60 + 36);
  const [actionNotice, setActionNotice] = useState('');

  useEffect(() => {
    const timer = setInterval(() => {
      setRemainingSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const {
    data: deals = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['deals', 'flash-sale'],
    queryFn: () => catalogApi.getFlashDeals(),
  });

  const activeSlotDeals = deals.filter((item) => item.slot === selectedSlot);

  const handleBuyDeal = (deal) => {
    if (deal.soldOut) return;
    requireAuth(
      () => {
        setActionNotice(`Đã giữ suất "${deal.name}" (${formatPriceVnd(deal.price)}).`);
      },
      {
        heading: 'Đăng nhập để săn Deal Flash Sale',
        title: deal.name,
        subtitle: `Giá ưu đãi ${formatPriceVnd(deal.price)} · Số lượng có hạn`,
      }
    );
  };

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top']}>
      {/* Rose Flash Sale Header matching Penpot 29 - Deals & Flash Sale */}
      <View className="bg-taca-sale px-4 pb-3 pt-2.5">
        <View className="flex-row items-center justify-between">
          <View className="flex-row items-center gap-2">
            <Zap size={20} color="#FFFFFF" fill="#FFFFFF" />
            <Text className="text-lg font-bold text-white">Deal Hot Mỗi Ngày</Text>
          </View>

          <View className="flex-row items-center gap-1.5 rounded-pill bg-black/25 px-2.5 py-1">
            <Clock size={12} color="#FFFFFF" />
            <Text className="text-xs font-bold text-white">
              {formatCountdown(remainingSeconds)}
            </Text>
          </View>
        </View>

        {/* Time Slot Selector */}
        <View className="mt-3 flex-row gap-2">
          {FLASH_SLOTS.map((slot) => {
            const isSelected = selectedSlot === slot.id;
            return (
              <Pressable
                key={slot.id}
                onPress={() => {
                  setSelectedSlot(slot.id);
                  setActionNotice('');
                }}
                className={`flex-1 items-center rounded-control py-1.5 ${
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
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 32, flexGrow: 1 }}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={refetch}
            tintColor="#E11D48"
            colors={['#E11D48']}
          />
        }
      >
        {actionNotice ? (
          <View className="mb-3 flex-row items-center justify-between rounded-card border border-emerald-200 bg-emerald-50 px-3.5 py-2.5">
            <Text className="flex-1 pr-2 text-xs font-medium text-emerald-800">
              {actionNotice}
            </Text>
            <Pressable onPress={() => setActionNotice('')} hitSlop={8}>
              <Text className="text-xs font-bold text-emerald-700">Đóng</Text>
            </Pressable>
          </View>
        ) : null}

        {isLoading ? (
          <LoadingState message="Đang tải khung giờ Flash Sale..." />
        ) : isError ? (
          <ErrorState
            title="Chưa thể tải danh sách ưu đãi"
            message={getSafeErrorMessage(
              error,
              'Không thể tải danh sách Flash Sale. Vui lòng thử lại.'
            )}
            onRetry={refetch}
          />
        ) : activeSlotDeals.length === 0 ? (
          <EmptyState
            icon={
              selectedSlot === '09:00' ? (
                <Clock size={26} color="#64748B" />
              ) : (
                <Bell size={26} color="#0068A0" />
              )
            }
            title={
              selectedSlot === '09:00'
                ? 'Khung giờ 09:00 đã kết thúc'
                : `Khung giờ ${selectedSlot} sắp mở bán`
            }
            description={
              selectedSlot === '09:00'
                ? 'Chuyển sang khung giờ 12:00 đang diễn ra để săn các sản phẩm giảm sâu đến 40%.'
                : 'Quay lại khung giờ 12:00 đang diễn ra hoặc đặt lịch nhắc khi khung giờ mới mở bán.'
            }
            actionLabel="Xem khung 12:00 đang diễn ra"
            onAction={() => setSelectedSlot('12:00')}
          />
        ) : (
          <View className="gap-3">
            {activeSlotDeals.map((deal) => (
              <View
                key={deal.id}
                className="flex-row gap-3 rounded-card border border-taca-border bg-white p-3"
              >
                <View className="relative h-24 w-24 overflow-hidden rounded-control bg-slate-100">
                  {deal.image ? (
                    <Image
                      source={{ uri: deal.image }}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="cover"
                      cachePolicy="memory-disk"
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
                </View>

                <View className="flex-1 justify-between">
                  <Text
                    numberOfLines={2}
                    className="text-sm font-semibold leading-5 text-taca-text-main"
                  >
                    {deal.name}
                  </Text>

                  <View className="mt-1 flex-row items-baseline gap-2">
                    <Text className="text-base font-bold text-taca-sale">
                      {formatPriceVnd(deal.price)}
                    </Text>
                    {deal.originalPrice > deal.price ? (
                      <Text className="text-xs text-slate-400 line-through">
                        {formatPriceVnd(deal.originalPrice)}
                      </Text>
                    ) : null}
                  </View>

                  <View className="mt-2 flex-row items-end justify-between gap-2">
                    <View className="flex-1">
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
                      <View className="h-1.5 w-full overflow-hidden rounded-full bg-rose-100">
                        <View
                          className={`h-full rounded-full ${
                            deal.soldOut ? 'bg-slate-300' : 'bg-taca-sale'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(8, deal.soldPercent || 0))}%` }}
                        />
                      </View>
                    </View>

                    <Pressable
                      onPress={() => handleBuyDeal(deal)}
                      disabled={deal.soldOut}
                      className={`h-9 items-center justify-center rounded-control px-3 ${
                        deal.soldOut ? 'bg-slate-200' : 'bg-taca-buyer'
                      }`}
                    >
                      <Text
                        className={`text-xs font-bold ${
                          deal.soldOut ? 'text-slate-500' : 'text-white'
                        }`}
                      >
                        {deal.soldOut ? 'Hết suất' : 'Mua ngay'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
