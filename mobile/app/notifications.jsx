import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Switch,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Bell,
  CheckCheck,
  ChevronLeft,
  CreditCard,
  Lock,
  MessageCircle,
  Package,
  Settings,
  ShieldCheck,
  Star,
  Store,
  Tag,
  Truck,
  X,
} from 'lucide-react-native';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../src/components/ui';
import { resolveNotificationTarget } from '../../shared/utils/notification-helpers';
import {
  NOTIFICATION_CATEGORY_LABELS,
  NOTIFICATION_CHANNEL_LABELS,
} from '../src/features/account/services/account-mapper';
import { NOTIFICATIONS_UNREAD_KEY } from '../src/features/notifications/hooks/useNotifications';
import { notificationApi } from '../src/features/notifications/services/notification.api';
import { showAlert } from '../src/lib/alert';
import { safeGoBack } from '../src/lib/navigation';
import { getSafeErrorMessage } from '../src/lib/api';
import { isCancellation } from '../../shared/utils/error-normalizer';
import { formatDateTimeVi } from '../src/lib/format';
import { useAuth } from '../src/providers/AuthProvider';
import { getUserScopeKey } from '../src/providers/auth-session';

const CATEGORY_TABS = [
  'ALL',
  'ORDER',
  'PAYMENT',
  'SHIPMENT',
  'REVIEW',
  'CONVERSATION',
  'SHOP',
  'SECURITY',
  'MARKETING',
];

const NOTIFICATIONS_PAGE_SIZE = 20;

const getCategoryIcon = (category) => {
  switch (category) {
    case 'ORDER':
      return { Icon: Package, color: '#0068A0', bg: 'bg-sky-50' };
    case 'PAYMENT':
      return { Icon: CreditCard, color: '#10A048', bg: 'bg-emerald-50' };
    case 'SHIPMENT':
      return { Icon: Truck, color: '#4038C8', bg: 'bg-indigo-50' };
    case 'REVIEW':
      return { Icon: Star, color: '#D97706', bg: 'bg-amber-50' };
    case 'CONVERSATION':
      return { Icon: MessageCircle, color: '#0068A0', bg: 'bg-sky-50' };
    case 'SHOP':
      return { Icon: Store, color: '#0D9488', bg: 'bg-teal-50' };
    case 'SECURITY':
      return { Icon: ShieldCheck, color: '#D97706', bg: 'bg-amber-50' };
    case 'MARKETING':
      return { Icon: Tag, color: '#E11D48', bg: 'bg-rose-50' };
    default:
      return { Icon: Bell, color: '#475569', bg: 'bg-slate-100' };
  }
};

export default function NotificationsScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const [category, setCategory] = useState('ALL');
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [prefsVisible, setPrefsVisible] = useState(false);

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
    queryKey: ['notifications', 'list', userScopeKey, category, onlyUnread],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      notificationApi.getNotifications(
        {
          page: pageParam,
          size: NOTIFICATIONS_PAGE_SIZE,
          category,
          readStatus: onlyUnread ? 'UNREAD' : 'ALL',
        },
        { signal }
      ),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, p) => sum + (p?.items?.length || 0), 0);
      const total = Number(lastPage?.total ?? loaded);
      const lastLen = lastPage?.items?.length || 0;
      if (lastLen < NOTIFICATIONS_PAGE_SIZE || loaded >= total) return undefined;
      return allPages.length + 1;
    },
    enabled: isAuthenticated,
  });

  const {
    data: preferences = [],
    isLoading: isLoadingPrefs,
    isError: isPrefsError,
    error: prefsError,
    refetch: refetchPrefs,
  } = useQuery({
    queryKey: ['notifications', 'preferences', userScopeKey],
    queryFn: ({ signal }) => notificationApi.getPreferences({ signal }),
    enabled: isAuthenticated && prefsVisible,
  });

  const items = useMemo(() => {
    const pages = data?.pages || [];
    const seen = new Set();
    const merged = [];
    for (const p of pages) {
      for (const entry of p?.items || []) {
        const key = String(entry?.id || '');
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        merged.push(entry);
      }
    }
    return merged;
  }, [data]);
  const totalNotifications = Number(
    data?.pages?.[data.pages.length - 1]?.total ?? items.length
  );
  const { data: liveUnreadCount } = useQuery({
    queryKey: ['notifications', 'unread-count', userScopeKey],
    queryFn: ({ signal }) => notificationApi.getUnreadCount({ signal }),
    enabled: Boolean(user),
    staleTime: 10000,
  });

  const unreadCount = useMemo(() => {
    const pageUnread = data?.pages?.[0]?.unreadCount;
    if (typeof pageUnread === 'number' && Number.isFinite(pageUnread)) {
      return pageUnread;
    }
    if (typeof liveUnreadCount === 'number' && Number.isFinite(liveUnreadCount)) {
      return liveUnreadCount;
    }
    return items.filter((item) => !item.read).length;
  }, [data, liveUnreadCount, items]);
  const activeScopeRef = useRef(userScopeKey);
  const previousScopeRef = useRef(userScopeKey);
  const mutationControllersRef = useRef(new Set());

  useEffect(() => {
    const scopeChanged = previousScopeRef.current !== userScopeKey;
    if (scopeChanged) {
      mutationControllersRef.current.forEach((ctrl) => ctrl.abort());
      mutationControllersRef.current.clear();
      previousScopeRef.current = userScopeKey;
    }
    activeScopeRef.current = userScopeKey;
  }, [userScopeKey]);

  const runScopedMutation = async (fn) => {
    const scopeAtStart = activeScopeRef.current;
    const controller = new AbortController();
    mutationControllersRef.current.add(controller);
    try {
      const result = await fn(controller.signal);
      return { result, scopeAtStart };
    } finally {
      mutationControllersRef.current.delete(controller);
    }
  };

  const markReadMutation = useMutation({
    mutationFn: (id) =>
      runScopedMutation((signal) => notificationApi.markRead(id, { signal })),
    onSuccess: ({ scopeAtStart } = {}) => {
      if (scopeAtStart !== activeScopeRef.current) return;
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_UNREAD_KEY });
    },
    onError: (err) => {
      if (isCancellation(err)) return;
      showAlert(
        'Thông báo',
        getSafeErrorMessage(err, 'Không thể đánh dấu đã đọc lúc này.')
      );
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () =>
      runScopedMutation((signal) => notificationApi.markAllRead({ signal })),
    onSuccess: ({ scopeAtStart } = {}) => {
      if (scopeAtStart !== activeScopeRef.current) return;
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_UNREAD_KEY });
    },
    onError: (err) => {
      if (isCancellation(err)) return;
      showAlert(
        'Thông báo',
        getSafeErrorMessage(err, 'Không thể đánh dấu đọc tất cả lúc này.')
      );
    },
  });

  const updatePrefMutation = useMutation({
    mutationFn: (payload) =>
      runScopedMutation((signal) => notificationApi.updatePreference(payload, { signal })),
    onSuccess: ({ scopeAtStart } = {}) => {
      if (scopeAtStart !== activeScopeRef.current) return;
      queryClient.invalidateQueries({ queryKey: ['notifications', 'preferences'] });
    },
    onError: (err) => {
      if (isCancellation(err)) return;
      showAlert(
        'Cài đặt thông báo',
        getSafeErrorMessage(err, 'Không thể cập nhật cài đặt thông báo lúc này.')
      );
    },
  });

  const handlePressItem = (item) => {
    if (!item.read) {
      markReadMutation.mutate(item.id);
    }
    const target = resolveNotificationTarget(item, { portal: 'mobile' });
    if (typeof target === 'string') {
      router.push(target);
    }
  };

  if (!isAuthenticated) {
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
          <Text className="text-base font-bold text-taca-text-main">Thông báo</Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<Bell size={26} color="#0068A0" />}
          title="Đăng nhập để xem thông báo"
          description="Cập nhật trạng thái đơn hàng, thanh toán và khuyến mãi dành riêng cho bạn."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-taca-surface" edges={['top', 'bottom']}>
      {/* Header */}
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

        <View className="flex-row items-center gap-1.5">
          <Text className="text-base font-bold text-taca-text-main">Thông báo</Text>
          {unreadCount > 0 ? <Badge label={`${unreadCount}`} variant="danger" /> : null}
        </View>

        <View className="flex-row items-center gap-1">
          {unreadCount > 0 ? (
            <Pressable
              onPress={() => markAllMutation.mutate()}
              disabled={markAllMutation.isPending}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Đánh dấu tất cả đã đọc"
              className="h-10 w-10 items-center justify-center rounded-control"
            >
              <CheckCheck size={19} color="#0068A0" />
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setPrefsVisible(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Cài đặt thông báo"
            className="h-10 w-10 items-center justify-center rounded-control"
          >
            <Settings size={19} color="#475569" />
          </Pressable>
        </View>
      </View>

      {/* Filter Bar */}
      <View className="border-b border-taca-border bg-white px-3 py-2.5">
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, alignItems: 'center' }}
        >
          <Pressable
            onPress={() => setOnlyUnread((prev) => !prev)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Lọc thông báo chưa đọc"
            accessibilityState={{ selected: onlyUnread }}
            className={`min-h-[36px] justify-center rounded-pill border px-3 py-1.5 active:opacity-75 ${
              onlyUnread
                ? 'border-taca-sale bg-rose-50'
                : 'border-taca-border bg-taca-surface'
            }`}
          >
            <Text
              className={`text-xs font-semibold ${
                onlyUnread ? 'text-taca-sale' : 'text-taca-text-muted'
              }`}
            >
              Chưa đọc
            </Text>
          </Pressable>

          {CATEGORY_TABS.map((cat) => {
            const active = category === cat;
            return (
              <Pressable
                key={cat}
                onPress={() => setCategory(cat)}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel={`Lọc thông báo ${NOTIFICATION_CATEGORY_LABELS[cat] || cat}`}
                accessibilityState={{ selected: active }}
                className={`min-h-[36px] justify-center rounded-pill border px-3 py-1.5 active:opacity-75 ${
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
                  {NOTIFICATION_CATEGORY_LABELS[cat] || cat}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải thông báo..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải thông báo"
          message={getSafeErrorMessage(error, 'Vui lòng thử lại sau.')}
          onRetry={refetch}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Bell size={26} color="#0068A0" />}
          title="Chưa có thông báo nào"
          description={
            onlyUnread
              ? 'Bạn đã đọc hết tất cả thông báo.'
              : 'Các cập nhật về đơn hàng, thanh toán và bảo mật sẽ hiển thị tại đây.'
          }
          actionLabel={onlyUnread ? 'Xem tất cả' : 'Tải lại'}
          onAction={() => (onlyUnread ? setOnlyUnread(false) : refetch())}
        />
      ) : (
        <FlatList
          className="flex-1"
          data={items}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 14, gap: 10, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
          renderItem={({ item }) => {
            const { Icon, color, bg } = getCategoryIcon(item.category);
            return (
              <Pressable
                onPress={() => handlePressItem(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}${item.read ? '' : ', chưa đọc'}`}
                className={`flex-row items-start gap-3 rounded-card border p-3.5 active:opacity-90 ${
                  item.read
                    ? 'border-taca-border bg-white'
                    : 'border-sky-200 bg-sky-50/50'
                }`}
              >
                <View
                  className={`h-10 w-10 items-center justify-center rounded-control ${bg}`}
                >
                  <Icon size={18} color={color} />
                </View>
                <View className="flex-1">
                  <View className="flex-row items-start justify-between gap-2">
                    <Text className="flex-1 text-[13px] font-bold text-taca-text-main">
                      {item.title}
                    </Text>
                    {!item.read ? (
                      <View className="mt-1 h-2 w-2 rounded-full bg-taca-buyer" />
                    ) : null}
                  </View>
                  <Text className="mt-1 text-xs leading-5 text-taca-text-muted">
                    {item.body}
                  </Text>
                  <View className="mt-2 flex-row items-center justify-between">
                    <Text className="text-[11px] font-medium text-taca-buyer">
                      {NOTIFICATION_CATEGORY_LABELS[item.category] || item.category}
                    </Text>
                    <Text className="text-[11px] text-slate-400">
                      {formatDateTimeVi(item.created_at)}
                    </Text>
                  </View>
                </View>
              </Pressable>
            );
          }}
          ListFooterComponent={
            hasNextPage ? (
              <Button
                title={
                  isFetchingNextPage
                    ? 'Đang tải thêm...'
                    : `Xem thêm thông báo (${items.length}/${totalNotifications})`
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

      {/* Modal Cài đặt nhận thông báo */}
      <Modal
        visible={prefsVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setPrefsVisible(false)}
      >
        <View className="flex-1 justify-end bg-black/40">
          <Pressable
            className="flex-1"
            accessibilityRole="button"
            accessibilityLabel="Đóng cài đặt thông báo"
            onPress={() => setPrefsVisible(false)}
          />
          <SafeAreaView edges={['bottom']} className="max-h-[75%] rounded-t-2xl bg-white pb-6 pt-4">
            <View className="flex-row items-center justify-between border-b border-taca-border px-4 pb-3">
              <Text className="text-base font-bold text-taca-text-main">
                Cài đặt nhận thông báo
              </Text>
              <Pressable
                onPress={() => setPrefsVisible(false)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
                className="h-9 w-9 items-center justify-center rounded-control bg-taca-surface"
              >
                <X size={18} color="#475569" />
              </Pressable>
            </View>

            {isLoadingPrefs ? (
              <View className="py-10">
                <LoadingState message="Đang tải cấu hình..." />
              </View>
            ) : isPrefsError ? (
              <View className="py-6">
                <ErrorState
                  title="Không thể tải cài đặt thông báo"
                  message={getSafeErrorMessage(
                    prefsError,
                    'Kết nối không ổn định. Vui lòng thử lại.'
                  )}
                  onRetry={refetchPrefs}
                />
              </View>
            ) : (
              <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
                {preferences.map((pref) => {
                  const enabled = pref.status === 'ENABLED';
                  return (
                    <View
                      key={`${pref.category}-${pref.channel}`}
                      className="flex-row items-center justify-between rounded-card border border-taca-border bg-white px-3.5 py-3"
                    >
                      <View className="flex-1 pr-3">
                        <View className="flex-row items-center gap-1.5">
                          <Text className="text-sm font-semibold text-taca-text-main">
                            {NOTIFICATION_CATEGORY_LABELS[pref.category] ||
                              pref.category}
                          </Text>
                          {pref.locked ? <Lock size={13} color="#64748B" /> : null}
                        </View>
                        <Text className="mt-0.5 text-xs text-taca-text-muted">
                          Kênh:{' '}
                          {NOTIFICATION_CHANNEL_LABELS[pref.channel] || pref.channel}
                          {pref.locked ? ' (Bắt buộc bảo mật)' : ''}
                        </Text>
                      </View>
                      <Switch
                        value={enabled}
                        disabled={pref.locked || updatePrefMutation.isPending}
                        accessibilityLabel={`Bật hoặc tắt thông báo ${
                          NOTIFICATION_CATEGORY_LABELS[pref.category] || pref.category
                        } qua ${
                          NOTIFICATION_CHANNEL_LABELS[pref.channel] || pref.channel
                        }`}
                        trackColor={{ false: '#CBD5E1', true: '#0068A0' }}
                        onValueChange={(nextVal) =>
                          updatePrefMutation.mutate({
                            channel: pref.channel,
                            category: pref.category,
                            status: nextVal ? 'ENABLED' : 'DISABLED',
                          })
                        }
                      />
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </SafeAreaView>
        </View>
      </Modal>
    </SafeAreaView>
  );
}
