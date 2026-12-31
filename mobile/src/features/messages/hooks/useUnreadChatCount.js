import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { getUserScopeKey } from '../../../providers/auth-session';
import { mobileMessageApi } from '../services/message.api';

export const CHAT_UNREAD_COUNT_KEY = ['messages', 'unread-count'];

export function useUnreadChatCount() {
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const query = useQuery({
    queryKey: [...CHAT_UNREAD_COUNT_KEY, userScopeKey],
    queryFn: async ({ signal }) => {
      const res = await mobileMessageApi.listConversations({
        page: 1,
        size: 50,
        signal,
      });
      const list = Array.isArray(res?.data) ? res.data : [];
      return list.reduce((sum, conv) => sum + Math.max(0, Number(conv?.unread_count || 0)), 0);
    },
    enabled: isAuthenticated,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

  return {
    unreadChatCount: isAuthenticated ? Number(query.data || 0) : 0,
    refetchUnreadChat: query.refetch,
  };
}
