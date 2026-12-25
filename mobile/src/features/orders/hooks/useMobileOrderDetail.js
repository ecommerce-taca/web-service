import { useState, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  extractShipmentErrorMessage,
  getShipmentStatusInfo,
} from '../../../../../shared/utils/shipment';
import { useCart } from '../../cart/hooks/useCart';
import { ORDERS_PENDING_COUNT_KEY } from './useOrders';
import { orderApi } from '../services/order.api';
import {
  CANCEL_ORDER_REASONS,
  createCheckoutIdempotencyKey,
  getOrderStatusMeta,
  getPaymentStatusMeta,
  resolveCancelOrderReason,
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
  const [customCancelReason, setCustomCancelReason] = useState('');
  const [actionNotice, setActionNotice] = useState({ type: '', text: '' });
  const [invoiceData, setInvoiceData] = useState(null);
  const [invoiceNotice, setInvoiceNotice] = useState('');
  const [invoiceErrorRetryable, setInvoiceErrorRetryable] = useState(false);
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

  const {
    data: shipment,
    isLoading: shipmentLoading,
    isError: shipmentIsError,
    error: shipmentQueryError,
    refetch: refetchShipment,
  } = useQuery({
    queryKey: ['orders', 'shipment', userScopeKey, orderId],
    queryFn: ({ signal }) => orderApi.getOrderShipment(orderId, { signal }),
    enabled: Boolean(orderId),
    retry: (failureCount, err) => {
      const status = err?.response?.status;
      if (status === 403 || status === 404) return false;
      return failureCount < 1;
    },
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
      setInvoiceErrorRetryable(false);
      setInvoiceData(inv);
    },
    onError: (err) => {
      setInvoiceData(null);
      const status = err?.response?.status;
      const code = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (code === 'ORDER_INVOICE_NOT_READY' || status === 409) {
        setInvoiceErrorRetryable(false);
        setInvoiceNotice(
          'Hóa đơn điện tử chưa phát hành. Hệ thống sẽ phát hành sau khi đơn được xác nhận và thanh toán.'
        );
      } else {
        setInvoiceErrorRetryable(true);
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể kiểm tra hóa đơn điện tử lúc này.')
        );
      }
    },
  });

  const invoicePdfMutation = useMutation({
    mutationFn: () => orderApi.downloadOrderInvoicePdf(orderId),
    onSuccess: ({ blob, filename }) => {
      setInvoiceNotice('');
      if (
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function' &&
        blob instanceof Blob
      ) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename || `invoice-${orderId}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setInvoiceNotice('Đã tải hóa đơn PDF thành công.');
        return;
      }
      setInvoiceNotice(
        'Hóa đơn PDF đã sẵn sàng. Trên ứng dụng di động, vui lòng mở tài khoản trên trình duyệt web để lưu tệp PDF về thiết bị.'
      );
    },
    onError: (err) => {
      const status = err?.response?.status;
      const code = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (
        code === 'ORDER_INVOICE_NOT_READY' ||
        status === 409 ||
        status === 404
      ) {
        setInvoiceNotice(
          'Hóa đơn PDF chưa sẵn sàng. Vui lòng thử lại sau khi đơn hàng được xác nhận và phát hành hóa đơn.'
        );
      } else {
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể tải hóa đơn PDF lúc này.')
        );
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () =>
      orderApi.cancelOrder(order.id, {
        version: order.version,
        reason: resolveCancelOrderReason(selectedReason, customCancelReason),
        idempotencyKey: cancelKeyRef.current,
      }),
    onSuccess: () => {
      setCancelModalVisible(false);
      setCustomCancelReason('');
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
      refetch();
      setActionNotice({ type: 'success', text: 'Đã hủy đơn hàng thành công.' });
    },
    onError: (err) => {
      setCancelModalVisible(false);
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (errCode === 'ORDER_VERSION_CONFLICT') {
        cancelKeyRef.current = createCheckoutIdempotencyKey();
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
  const shipmentError = shipmentIsError
    ? extractShipmentErrorMessage(shipmentQueryError) ||
      'Không thể tải thông tin vận chuyển. Vui lòng thử lại.'
    : '';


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
    customCancelReason,
    setCustomCancelReason,
    actionNotice,
    invoiceData,
    invoiceNotice,
    invoiceErrorRetryable,
    cancelKeyRef,
    shipment,
    shipmentLoading,
    shipmentError,
    refetchShipment,
    statusTimeline,
    handleRefreshAll,
    coverMap,
    invoiceMutation,
    invoicePdfMutation,
    cancelMutation,
    reorderMutation,
    statusMeta,
    paymentMeta,
    shipmentStatusInfo,
  };
}

export default useMobileOrderDetail;
