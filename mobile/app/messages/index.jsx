import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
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
} from 'lucide-react-native';
import {
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../../src/components/ui';
import { mobileMessageApi } from '../../src/features/messages/services/message.api';
import { getSafeErrorMessage } from '../../src/lib/api';
import { formatDateVi } from '../../src/lib/format';
import { useAuth } from '../../src/providers/AuthProvider';
import { getUserScopeKey } from '../../src/providers/auth-session';

export default function MessagesListScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const [searchTerm, setSearchTerm] = useState('');

  const {
    data: conversations = [],
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['messages', 'conversations', userScopeKey],
    queryFn: async () => {
      const res = await mobileMessageApi.listConversations({ page: 1, size: 50 });
      return Array.isArray(res?.data) ? res.data : [];
    },
    enabled: Boolean(user),
  });

  const filtered = conversations.filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    const name = String(c.shop?.shop_name || 'Hỗ trợ Taca').toLowerCase();
    const preview = String(c.last_message?.preview || '').toLowerCase();
    return name.includes(q) || preview.includes(q);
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
        <EmptyState
          icon={<MessageCircle size={28} color="#0068A0" />}
          title="Chưa có cuộc trò chuyện nào"
          description="Bạn có thể nhắn tin trực tiếp với gian hàng ngay từ trang sản phẩm hoặc chi tiết đơn hàng."
          actionLabel="Khám phá sản phẩm"
          onAction={() => router.replace('/(tabs)')}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.conversation_id}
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
              className="rounded-card border border-taca-border bg-white p-3.5"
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
                      {formatDateVi(item.last_message.created_at)}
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
