import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../../providers/AuthProvider';
import { orderApi } from '../services/order.api';

export const ORDERS_PENDING_COUNT_KEY = ['orders', 'pending-payment-count'];

export function usePendingPaymentOrderCount() {
  const { isAuthenticated } = useAuth();

  const query = useQuery({
    queryKey: ORDERS_PENDING_COUNT_KEY,
    queryFn: async () => {
      try {
        const res = await orderApi.getOrders({ status: 'PENDING_PAYMENT', page: 1, size: 1 });
        return Number(res?.total ?? res?.pendingPaymentCount ?? res?.items?.length ?? 0);
      } catch {
        // Không làm crash Bottom Tab khi order-service public API chưa bật
        return 0;
      }
    },
    enabled: isAuthenticated,
    staleTime: 60 * 1000,
  });

  return {
    pendingPaymentCount: Number(query.data || 0),
    refetchPendingCount: query.refetch,
  };
}
