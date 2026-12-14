import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { notificationApi } from '../services/notification.api';

export const NOTIFICATIONS_UNREAD_KEY = ['notifications', 'unread-count'];

export function useUnreadNotificationCount() {
  const { isAuthenticated } = useAuth();

  const query = useQuery({
    queryKey: NOTIFICATIONS_UNREAD_KEY,
    queryFn: () => notificationApi.getUnreadCount(),
    enabled: isAuthenticated,
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

  return {
    unreadCount: Number(query.data || 0),
    refetchUnread: query.refetch,
  };
}
