import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  AppState,
  FlatList,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ChevronLeft,
  MessageCircle,
  Search,
  Store,
  X,
} from 'lucide-react-native';
import {
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import {
  createMobileMessageWsClient,
  mobileMessageApi,
  setMobileMessageCurrentUserId,
} from '../../src/features/messages/services/message.api';
import { CHAT_UNREAD_COUNT_KEY } from '../../src/features/messages/hooks/useUnreadChatCount';
import { getSafeErrorMessage, isMockMode } from '../../src/lib/api';
import { safeGoBack } from '../../src/lib/navigation';
import { formatDateTimeVi } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function MessagesListScreen() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const currentUserId = user?.id || user?.user_id || null;
  const userScopeKey = getUserScopeKey(user);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const debouncedSearchRef = useRef('');
  const lastWsRefetchRef = useRef(0);

  useEffect(() => {
    debouncedSearchRef.current = debouncedSearch;
  }, [debouncedSearch]);

  useEffect(() => {
    setMobileMessageCurrentUserId(currentUserId);
  }, [currentUserId]);

  useEffect(() => {
    const trimmed = searchTerm.trim();
    const timer = setTimeout(() => setDebouncedSearch(trimmed), trimmed ? 300 : 0);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const queryKey = ['messages', 'conversations', userScopeKey, debouncedSearch];

  const {
    data: conversations = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const res = await mobileMessageApi.listConversations({
        q: debouncedSearch || undefined,
        page: 1,
        size: 50,
        signal,
      });
      return Array.isArray(res?.data) ? res.data : [];
    },
    enabled: Boolean(user),
  });

  useFocusEffect(
    useCallback(() => {
      if (user) {
        refetch();
      }
    }, [user, refetch])
  );

  // Chỉ kết nối WS inbox khi màn hình đang focus (tránh 2 WS song song khi mở chi tiết [id]) và tạm dừng khi vào background
  useFocusEffect(
    useCallback(() => {
      if (!user || isMockMode()) return undefined;
      const client = createMobileMessageWsClient();
      const unsub = client.subscribe((frame) => {
        const { event, data } = frame || {};
        if (!data) return;
        if (
          event === 'conversation.updated' ||
          event === 'message.created' ||
          event === 'message.edited' ||
          event === 'message.deleted'
        ) {
          const convId = data.conversation_id;
          const nextSeq = Number(data.last_message_sequence ?? data.sequence ?? 0);
          const senderId = data.last_message_sender_id ?? data.sender_user_id ?? null;
          const preview =
            event === 'message.deleted' || data.deleted
              ? 'Tin nhắn đã được thu hồi'
              : data.last_message_preview ?? (data.body || '[Tệp đính kèm]');
          const createdAt = data.last_message_at ?? data.created_at ?? null;
          const isEditOrDelete = event === 'message.edited' || event === 'message.deleted';

          let foundInCache = false;
          queryClient.setQueryData(
            ['messages', 'conversations', userScopeKey, debouncedSearchRef.current],
            (prev) => {
              if (!Array.isArray(prev)) return prev;
              const exists = prev.some((c) => c.conversation_id === convId);
              if (!exists) return prev;
              foundInCache = true;
              return prev
                .map((c) => {
                  if (c.conversation_id !== convId) return c;
                  const prevSeq = Number(c.last_message?.sequence || 0);
                  const isNewer = nextSeq > prevSeq;
                  const isSameLatest = isEditOrDelete && nextSeq > 0 && nextSeq === prevSeq;
                  const isIncoming = String(senderId || '') !== String(currentUserId || '');
                  return {
                    ...c,
                    last_message:
                      isNewer || isSameLatest
                        ? {
                            sequence: nextSeq,
                            preview,
                            sender_user_id: senderId ?? c.last_message?.sender_user_id ?? null,
                            created_at: createdAt || c.last_message?.created_at || null,
                          }
                        : c.last_message,
                    unread_count:
                      !isEditOrDelete && isIncoming && isNewer
                        ? Number(c.unread_count || 0) + 1
                        : c.unread_count,
                  };
                })
                .sort((a, b) =>
                  String(b.last_message?.created_at || '').localeCompare(
                    String(a.last_message?.created_at || '')
                  )
                );
            }
          );

          if (!foundInCache && !isEditOrDelete) {
            const now = Date.now();
            if (now - lastWsRefetchRef.current > 1500) {
              lastWsRefetchRef.current = now;
              queryClient.invalidateQueries({
                queryKey: ['messages', 'conversations', userScopeKey],
              });
            }
          }
          if (!isEditOrDelete) {
            queryClient.invalidateQueries({ queryKey: CHAT_UNREAD_COUNT_KEY });
          }
        }
      });

      const appStateSub = AppState.addEventListener('change', (nextState) => {
        if (nextState === 'active') {
          client.reconnectNow();
          queryClient.invalidateQueries({
            queryKey: ['messages', 'conversations', userScopeKey],
          });
          queryClient.invalidateQueries({ queryKey: CHAT_UNREAD_COUNT_KEY });
        } else {
          client.disconnect({ preserveRooms: true });
        }
      });

      client.connect();
      return () => {
        appStateSub?.remove?.();
        unsub();
        client.disconnect();
      };
    }, [user, currentUserId, userScopeKey, queryClient])
  );

  const filtered = conversations.filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    if (debouncedSearch && debouncedSearch.toLowerCase() === q) return true;
    const name = String(c.shop?.shop_name || 'Hỗ trợ Taca').toLowerCase();
    const preview = String(c.last_message?.preview || '').toLowerCase();
    const contextLabel = String(c.context?.label || '').toLowerCase();
    return name.includes(q) || preview.includes(q) || contextLabel.includes(q);
  });

  if (!user) {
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
          <Text className="text-base font-bold text-taca-text-main">Tin nhắn</Text>
          <View className="w-11" />
        </View>
        <EmptyState
          icon={<MessageCircle size={28} color="#0068A0" />}
          title="Đăng nhập để xem tin nhắn"
          description="Đăng nhập tài khoản Taca để trò chuyện trực tiếp với gian hàng về sản phẩm và đơn hàng của bạn."
          actionLabel="Đăng nhập ngay"
          onAction={() => router.push('/(auth)/login')}
        />
      </SafeAreaView>
    );
  }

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
        <Text className="text-base font-bold text-taca-text-main">Tin nhắn</Text>
        <View className="w-11" />
      </View>

      <View className="border-b border-taca-border bg-white px-4 py-2.5">
        <View className="h-10 flex-row items-center rounded-control border border-taca-border bg-taca-surface px-3">
          <Search size={16} color="#94A3B8" />
          <TextInput
            value={searchTerm}
            onChangeText={setSearchTerm}
            placeholder="Tìm cuộc trò chuyện theo gian hàng..."
            placeholderTextColor="#94A3B8"
            className="ml-2 flex-1 text-xs text-taca-text-main"
          />
          {searchTerm ? (
            <Pressable
              onPress={() => setSearchTerm('')}
              hitSlop={15}
              accessibilityRole="button"
              accessibilityLabel="Xóa từ khóa tìm kiếm"
            >
              <X size={15} color="#94A3B8" />
            </Pressable>
          ) : null}
        </View>
      </View>

      {isLoading ? (
        <LoadingState message="Đang tải danh sách tin nhắn..." />
      ) : isError ? (
        <ErrorState
          title="Không thể tải tin nhắn"
          message={getSafeErrorMessage(error, 'Vui lòng thử lại sau.')}
          onRetry={refetch}
        />
      ) : filtered.length === 0 ? (
        searchTerm.trim() ? (
          <EmptyState
            icon={<Search size={28} color="#0068A0" />}
            title="Không tìm thấy cuộc trò chuyện phù hợp"
            description="Thử từ khóa khác hoặc xóa bộ lọc để xem lại toàn bộ danh sách tin nhắn."
            actionLabel="Xóa tìm kiếm"
            onAction={() => setSearchTerm('')}
          />
        ) : (
          <EmptyState
            icon={<MessageCircle size={28} color="#0068A0" />}
            title="Chưa có cuộc trò chuyện nào"
            description="Bạn có thể nhắn tin trực tiếp với gian hàng ngay từ trang sản phẩm hoặc chi tiết đơn hàng."
            actionLabel="Khám phá sản phẩm"
            onAction={() => router.replace('/(tabs)')}
          />
        )
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.conversation_id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ padding: 12, gap: 10, paddingBottom: 32 }}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              onRefresh={refetch}
              tintColor="#0068A0"
              colors={['#0068A0']}
            />
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() =>
                router.push({
                  pathname: '/messages/[id]',
                  params: {
                    id: item.conversation_id,
                    title: item.shop?.shop_name || 'Hỗ trợ Taca',
                  },
                })
              }
              accessibilityRole="button"
              accessibilityLabel={`Cuộc trò chuyện với ${item.shop?.shop_name || 'Hỗ trợ Taca'}${item.unread_count > 0 ? `, ${item.unread_count} tin chưa đọc` : ''}`}
              className="rounded-card border border-taca-border bg-white p-3.5 active:opacity-90"
            >
              <View className="flex-row items-center justify-between gap-2">
                <View className="flex-1 flex-row items-center gap-2">
                  <View className="h-9 w-9 items-center justify-center rounded-full bg-taca-buyer-light">
                    <Store size={17} color="#0068A0" />
                  </View>
                  <View className="flex-1">
                    <Text
                      numberOfLines={1}
                      className="text-sm font-bold text-taca-text-main"
                    >
                      {item.shop?.shop_name || 'Hỗ trợ Taca'}
                    </Text>
                    {item.context?.label ? (
                      <Text
                        numberOfLines={1}
                        className="text-[11px] font-medium text-taca-buyer"
                      >
                        {item.context.label}
                      </Text>
                    ) : null}
                  </View>
                </View>

                <View className="items-end gap-1">
                  {item.last_message?.created_at ? (
                    <Text className="text-[10px] text-taca-text-muted">
                      {formatDateTimeVi(item.last_message.created_at)}
                    </Text>
                  ) : null}
                  {item.unread_count > 0 ? (
                    <Badge label={String(item.unread_count)} variant="danger" />
                  ) : null}
                </View>
              </View>

              <Text
                numberOfLines={1}
                className="mt-2 text-xs text-taca-text-muted"
              >
                {item.last_message?.preview || 'Bắt đầu trò chuyện...'}
              </Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}
