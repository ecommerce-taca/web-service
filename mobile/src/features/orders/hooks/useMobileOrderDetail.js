import { useState, useRef } from 'react';
import { Platform } from 'react-native';
import { File as ExpoFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
  extractShipmentErrorMessage,
  getShipmentStatusInfo,
} from '../../../../../shared/utils/shipment';
import { useCart } from '../../cart/hooks/useCart';
import { ORDERS_PENDING_COUNT_KEY } from './useOrders';
import { orderApi } from '../services/order.api';
import { accountListsApi } from '../../account/services/account-lists.api';
import {
  CANCEL_ORDER_REASONS,
  canBuyerConfirmDelivery,
  createCheckoutIdempotencyKey,
  getOrderStatusMeta,
  getPaymentStatusMeta,
  isDeliveredStatus,
  resolveCancelOrderReason,
} from '../services/order-mapper';
import { showAlert } from '../../../lib/alert';
import { getSafeErrorMessage } from '../../../lib/api';
import { useAuth } from '../../../providers/AuthProvider';
import { getUserScopeKey } from '../../../providers/auth-session';

export function useMobileOrderDetail({ orderId } = {}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { addItem } = useCart();
  const { user, isAuthenticated } = useAuth();
  const userScopeKey = getUserScopeKey(user);

  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [selectedReason, setSelectedReason] = useState(CANCEL_ORDER_REASONS[0].code);
  const [customCancelReason, setCustomCancelReason] = useState('');
  const [actionNotice, setActionNotice] = useState({ type: '', text: '' });
  const [invoiceData, setInvoiceData] = useState(null);
  const [invoiceNotice, setInvoiceNotice] = useState('');
  const [invoiceNoticeType, setInvoiceNoticeType] = useState('warning');
  const [invoiceErrorRetryable, setInvoiceErrorRetryable] = useState(false);
  const cancelKeyRef = useRef(createCheckoutIdempotencyKey());
  const cancelFingerprintRef = useRef('');
  const cancellingRef = useRef(false);
  const confirmingDeliveryRef = useRef(false);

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
    enabled: Boolean(orderId) && isAuthenticated,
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
    enabled: Boolean(orderId) && isAuthenticated,
    retry: (failureCount, err) => {
      const status = err?.response?.status;
      if (status === 403 || status === 404) return false;
      return failureCount < 1;
    },
  });

  const { data: statusTimeline, refetch: refetchTimeline } = useQuery({
    queryKey: ['orders', 'status-timeline', userScopeKey, orderId],
    queryFn: () => orderApi.getOrderStatusTimeline(orderId),
    enabled: Boolean(orderId) && isAuthenticated,
  });

  const { data: myReviews = [] } = useQuery({
    queryKey: ['account', 'my-reviews', userScopeKey],
    queryFn: () => accountListsApi.getMyReviews(),
    enabled: Boolean(isAuthenticated && order && isDeliveredStatus(order.status)),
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
    enabled: Boolean(isAuthenticated && orderId && missingProductIds.length > 0),
    staleTime: 5 * 60 * 1000,
  });

  const invoiceMutation = useMutation({
    mutationFn: () => orderApi.getOrderInvoice(orderId),
    onSuccess: (inv) => {
      setInvoiceNotice('');
      setInvoiceNoticeType('success');
      setInvoiceErrorRetryable(false);
      setInvoiceData(inv);
    },
    onError: (err) => {
      setInvoiceData(null);
      const status = err?.response?.status;
      const code = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (code === 'ORDER_INVOICE_NOT_READY' || status === 409) {
        setInvoiceErrorRetryable(false);
        setInvoiceNoticeType('warning');
        setInvoiceNotice(
          'Hóa đơn điện tử chưa phát hành. Hệ thống sẽ phát hành sau khi đơn được xác nhận và thanh toán.'
        );
      } else {
        setInvoiceErrorRetryable(true);
        setInvoiceNoticeType('error');
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể kiểm tra hóa đơn điện tử lúc này.')
        );
      }
    },
  });

  const invoicePdfMutation = useMutation({
    mutationFn: () => orderApi.downloadOrderInvoicePdf(orderId),
    onSuccess: async ({ blob, arrayBuffer, textContent, filename }) => {
      setInvoiceNotice('');
      const safeFilename = String(filename || `invoice-${orderId}.pdf`).replace(
        /[^A-Za-z0-9._-]/g,
        '_'
      );

      if (
        Platform.OS === 'web' &&
        typeof window !== 'undefined' &&
        typeof document !== 'undefined' &&
        typeof URL !== 'undefined' &&
        typeof URL.createObjectURL === 'function' &&
        blob instanceof Blob
      ) {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = safeFilename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        setInvoiceErrorRetryable(false);
        setInvoiceNoticeType('success');
        setInvoiceNotice('Đã tải hóa đơn PDF thành công.');
        return;
      }

      try {
        const targetFile = new ExpoFile(Paths.cache, safeFilename);
        if (arrayBuffer instanceof ArrayBuffer) {
          await targetFile.write(new Uint8Array(arrayBuffer));
        } else if (ArrayBuffer.isView(arrayBuffer)) {
          await targetFile.write(
            new Uint8Array(
              arrayBuffer.buffer,
              arrayBuffer.byteOffset,
              arrayBuffer.byteLength
            )
          );
        } else if (typeof textContent === 'string') {
          await targetFile.write(textContent);
        } else if (blob && typeof blob.arrayBuffer === 'function') {
          const buf = await blob.arrayBuffer();
          await targetFile.write(new Uint8Array(buf));
        } else {
          throw new Error('Không đọc được nội dung tệp PDF.');
        }

        const canShare = await Sharing.isAvailableAsync();
        setInvoiceErrorRetryable(false);
        setInvoiceNoticeType('success');
        if (canShare) {
          await Sharing.shareAsync(targetFile.uri, {
            mimeType: 'application/pdf',
            dialogTitle: 'Lưu hoặc chia sẻ hóa đơn PDF',
            UTI: 'com.adobe.pdf',
          });
          setInvoiceNotice('Đã mở hộp thoại lưu / chia sẻ hóa đơn PDF.');
        } else {
          setInvoiceNotice('Đã lưu tạm tệp hóa đơn PDF trên thiết bị.');
        }
      } catch (nativeErr) {
        setInvoiceErrorRetryable(true);
        setInvoiceNoticeType('error');
        setInvoiceNotice(
          getSafeErrorMessage(
            nativeErr,
            'Không thể lưu hoặc mở hóa đơn PDF trên thiết bị lúc này.'
          )
        );
      }
    },
    onError: (err) => {
      const status = err?.response?.status;
      const code = err?.response?.data?.error?.code || err?.response?.data?.code;
      if (
        code === 'ORDER_INVOICE_NOT_READY' ||
        status === 409 ||
        status === 404
      ) {
        setInvoiceErrorRetryable(false);
        setInvoiceNoticeType('warning');
        setInvoiceNotice(
          'Hóa đơn PDF chưa sẵn sàng. Vui lòng thử lại sau khi đơn hàng được xác nhận và phát hành hóa đơn.'
        );
      } else {
        setInvoiceErrorRetryable(true);
        setInvoiceNoticeType('error');
        setInvoiceNotice(
          getSafeErrorMessage(err, 'Không thể tải hóa đơn PDF lúc này.')
        );
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (cancellingRef.current) {
        return Promise.reject(new Error('CANCEL_IN_PROGRESS'));
      }
      cancellingRef.current = true;
      const resolvedReason = resolveCancelOrderReason(selectedReason, customCancelReason);
      const nextFingerprint = `${order.id}|${order.version ?? ''}|${resolvedReason}`;
      if (cancelFingerprintRef.current !== nextFingerprint) {
        cancelFingerprintRef.current = nextFingerprint;
        cancelKeyRef.current = createCheckoutIdempotencyKey();
      }
      return orderApi.cancelOrder(order.id, {
        version: order.version,
        reason: resolvedReason,
        idempotencyKey: cancelKeyRef.current,
      });
    },
    onSuccess: () => {
      setCancelModalVisible(false);
      setCustomCancelReason('');
      cancelFingerprintRef.current = '';
      cancelKeyRef.current = createCheckoutIdempotencyKey();
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ORDERS_PENDING_COUNT_KEY });
      queryClient.invalidateQueries({ queryKey: ['product', 'detail'] });
      queryClient.invalidateQueries({ queryKey: ['home', 'featured-products'] });
      queryClient.invalidateQueries({ queryKey: ['deals', 'flash-sale'] });
      queryClient.invalidateQueries({ queryKey: ['search', 'products'] });
      queryClient.invalidateQueries({ queryKey: ['shop', 'products'] });
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      refetch();
      setActionNotice({ type: 'success', text: 'Đã hủy đơn hàng thành công.' });
    },
    onError: (err) => {
      if (err?.message === 'CANCEL_IN_PROGRESS') return;
      setCancelModalVisible(false);
      const status = Number(err?.response?.status || 0);
      const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
      const isNonRetryableClientError =
        (status >= 400 && status < 500 && status !== 429) ||
        errCode === 'ORDER_VERSION_CONFLICT' ||
        errCode === 'ORDER_CANCEL_NOT_ALLOWED';
      if (isNonRetryableClientError) {
        cancelFingerprintRef.current = '';
        cancelKeyRef.current = createCheckoutIdempotencyKey();
      }
      if (
        status === 409 ||
        errCode === 'ORDER_VERSION_CONFLICT' ||
        errCode === 'ORDER_CANCEL_NOT_ALLOWED'
      ) {
        refetch();
        queryClient.invalidateQueries({ queryKey: ['orders'] });
      }
      setActionNotice({
        type: 'error',
        text:
          String(errCode || '').toUpperCase() === 'ORDER_VERSION_CONFLICT'
            ? 'Trạng thái đơn hàng vừa thay đổi. Hệ thống đã tải lại thông tin mới nhất.'
            : getSafeErrorMessage(err, 'Không thể hủy đơn hàng lúc này.'),
      });
    },
    onSettled: () => {
      cancellingRef.current = false;
    },
  });

  const confirmDeliveryMutation = useMutation({
    mutationFn: () => {
      if (confirmingDeliveryRef.current) {
        return Promise.reject(new Error('CONFIRM_DELIVERY_IN_PROGRESS'));
      }
      confirmingDeliveryRef.current = true;
      return orderApi.confirmDelivery(order.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      queryClient.invalidateQueries({ queryKey: ['account', 'my-reviews'] });
      queryClient.invalidateQueries({ queryKey: ['account', 'pending-review-orders'] });
      handleRefreshAll();
      setActionNotice({
        type: 'success',
        text: 'Đã xác nhận nhận hàng thành công. Bạn có thể đánh giá sản phẩm ngay bây giờ.',
      });
    },
    onError: (err) => {
      if (err?.message === 'CONFIRM_DELIVERY_IN_PROGRESS') return;
      const errCode = String(
        err?.response?.data?.error?.code || err?.response?.data?.code || ''
      ).toUpperCase();
      if (errCode === 'ORDER_DELIVERY_NOT_READY' || err?.response?.status === 409) {
        handleRefreshAll();
      }
      setActionNotice({
        type: 'error',
        text: getSafeErrorMessage(
          err,
          'Chưa thể xác nhận đã nhận hàng lúc này. Vui lòng thử lại sau.'
        ),
      });
    },
    onSettled: () => {
      confirmingDeliveryRef.current = false;
    },
  });

  const reorderMutation = useMutation({
    mutationFn: async () => {
      const items = Array.isArray(order?.items) ? order.items : [];
      let addedCount = 0;
      let failedCount = 0;
      let lastError = null;
      for (const item of items) {
        try {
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
          addedCount += 1;
        } catch (itemErr) {
          failedCount += 1;
          lastError = itemErr;
        }
      }
      if (addedCount === 0) {
        throw lastError || new Error('Không thể thêm lại sản phẩm vào giỏ hàng.');
      }
      return { addedCount, failedCount, totalCount: items.length };
    },
    onSuccess: ({ addedCount, failedCount, totalCount }) => {
      if (failedCount > 0) {
        const partialMsg = `Đã thêm ${addedCount}/${totalCount} sản phẩm vào giỏ hàng (${failedCount} sản phẩm hiện hết hàng hoặc không khả dụng).`;
        setActionNotice({
          type: 'error',
          text: partialMsg,
        });
        showAlert('Mua lại một phần thành công', partialMsg);
      }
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
  const canConfirmDelivery = canBuyerConfirmDelivery(order, shipment);
  const shipmentError = shipmentIsError
    ? extractShipmentErrorMessage(shipmentQueryError) ||
      'Không thể tải thông tin vận chuyển. Vui lòng thử lại.'
    : '';


  return {
    order,
    isAuthenticated,
    myReviews,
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
    invoiceNoticeType,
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
    confirmDeliveryMutation,
    canConfirmDelivery,
    reorderMutation,
    statusMeta,
    paymentMeta,
    shipmentStatusInfo,
  };
}

export default useMobileOrderDetail;
