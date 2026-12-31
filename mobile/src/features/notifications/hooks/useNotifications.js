import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { getUserScopeKey } from '../../../providers/auth-session';
import { notificationApi } from '../services/notification.api';

export const NOTIFICATIONS_UNREAD_KEY = ['notifications', 'unread-count'];

export function useUnreadNotificationCount() {
  const { isAuthenticated, user } = useAuth();
  const userScopeKey = getUserScopeKey(user);
  const queryKey = useMemo(
    () => [...NOTIFICATIONS_UNREAD_KEY, userScopeKey],
    [userScopeKey]
  );

  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => notificationApi.getUnreadCount({ signal }),
    enabled: isAuthenticated,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

  return {
    unreadCount: isAuthenticated ? Number(query.data || 0) : 0,
    refetchUnread: query.refetch,
  };
}
