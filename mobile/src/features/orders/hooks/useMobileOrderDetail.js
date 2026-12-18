import { useState, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { getShipmentStatusInfo } from '../../../../../shared/utils/shipment';
import { useCart } from '../../cart/hooks/useCart';
import { ORDERS_PENDING_COUNT_KEY } from './useOrders';
import { orderApi } from '../services/order.api';
import {
  CANCEL_ORDER_REASONS,
  createCheckoutIdempotencyKey,
  getOrderStatusMeta,
  getPaymentStatusMeta,
} from '../services/order-mapper';
import { getSafeErrorMessage } from '../../../lib/api';
import { useAuth } from '../../../providers/AuthProvider';
import { getUserScopeKey } from '../../../providers/auth-session';

export function useMobileOrderDetail({ orderId } = {}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { addItem } = useCart();
  const { user } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [selectedReason, setSelectedReason] = useState(CANCEL_ORDER_REASONS[0].code);
  const [actionNotice, setActionNotice] = useState({ type: '', text: '' });
  const [invoiceData, setInvoiceData] = useState(null);
  const [invoiceNotice, setInvoiceNotice] = useState('');
  const cancelKeyRef = useRef(createCheckoutIdempotencyKey());

  const {
    data: order,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['orders', 'detail', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderDetail(orderId),
    enabled: Boolean(orderId),
  });

  const { data: shipment, refetch: refetchShipment } = useQuery({
    queryKey: ['orders', 'shipment', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderShipment(orderId),
    enabled: Boolean(orderId),
  });

  const { data: statusTimeline, refetch: refetchTimeline } = useQuery({
    queryKey: ['orders', 'status-timeline', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderStatusTimeline(orderId),
    enabled: Boolean(orderId),
  });

  const handleRefreshAll = () => {
    refetch();
    refetchShipment();
    refetchTimeline();
  };

  const missingProductIds = (order?.items || [])
    .filter((it) => !it.image && it.productId)
    .map((it) => it.productId);

  const { data: coverMap } = useQuery({
    queryKey: ['orders', 'product-covers', userScopeKey, orderId, missingProductIds.join(',')],
    queryFn: ({ signal }) => orderApi.getProductCoverMap(missingProductIds, { signal }),
    enabled: Boolean(orderId && missingProductIds.length > 0),
    staleTime: 5 * 60 * 1000,
  });

  const invoiceMutation = useMutation({
    mutationFn: () => orderApi.getOrderInvoice(orderId),
    onSuccess: (inv) => {
      setInvoiceNotice('');
      setInvoiceData(inv);
    },
    onError: (err) => {
      setInvoiceData(null);
      const code = err?.response?.data?.error?.code;
      if (err?.response?.status === 409 || code === 'ORDER_INVOICE_NOT_READY') {
        setInvoiceNotice(
          'Hóa đơn điện tử chưa phát hành. Hệ thống sẽ phát hành sau khi đơn được xác nhận và thanh toán.'
        );
      } else {
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể kiểm tra hóa đơn điện tử lúc này.')
        );
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      orderApi.cancelOrder(order.id, {
        version: order.version,
        reason: selectedReason,
        idempotencyKey: cancelKeyRef.current,
      }),
    onSuccess: () => {
      setCancelModalVisible(false);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
      refetch();
      setActionNotice({ type: 'success', text: 'Đã hủy đơn hàng thành công.' });
    },
    onError: (err) => {
      setCancelModalVisible(false);
      if (err?.response?.status === 409) {
        refetch();
        queryClient.invalidateQueries({ queryKey: ['orders'] });
      }
      setActionNotice({
        type: 'error',
        text:
          err?.response?.status === 409
            ? 'Trạng thái đơn hàng vừa thay đổi. Hệ thống đã tải lại thông tin mới nhất.'
            : getSafeErrorMessage(err, 'Không thể hủy đơn hàng lúc này.'),
      });
    },
  });

  const reorderMutation = useMutation({
    mutationFn: async () => {
      for (const item of order.items) {
        await addItem({
          productId: item.productId,
          skuId: item.skuId,
          quantity: item.quantity,
          meta: {
            name: item.name,
            variant: item.variant,
            price: item.unitPrice,
            image: item.image,
            shopId: order.shopId,
            shopName: order.shopName,
          },
        });
      }
    },
    onSuccess: () => {
      router.push('/(tabs)/cart');
    },
    onError: (err) => {
      setActionNotice({
        type: 'error',
        text: getSafeErrorMessage(err, 'Không thể thêm lại sản phẩm vào giỏ hàng.'),
      });
    },
  });

  const statusMeta = order ? getOrderStatusMeta(order.status) : null;
  const paymentMeta = order
    ? getPaymentStatusMeta(order.payment?.status, order.payment?.method)
    : null;
  const shipmentStatusInfo = shipment ? getShipmentStatusInfo(shipment.status) : null;


  return {
    order,
    isLoading,
    isRefetching,
    isError,
    error,
    refetch,
    router,
    cancelModalVisible,
    setCancelModalVisible,
    selectedReason,
    setSelectedReason,
    actionNotice,
    invoiceData,
    invoiceNotice,
    cancelKeyRef,
    shipment,
    statusTimeline,
    handleRefreshAll,
    coverMap,
    invoiceMutation,
    cancelMutation,
    reorderMutation,
    statusMeta,
    paymentMeta,
    shipmentStatusInfo,
  };
}

export default useMobileOrderDetail;
