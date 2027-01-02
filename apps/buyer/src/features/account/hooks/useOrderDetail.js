import { useState, useEffect, useCallback, useRef } from 'react';
import { orderApi } from '../services/order.api';
import { shipmentApi } from '../services/shipment.api';
import { isMockMode } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import {
  cancelOrderDetailFetch,
  confirmOrderPaidInDetail,
  startOrderDetailFetch,
} from '../utils/orderDetailActions';

const createCancelAttemptKey = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `cancel-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export function useOrderDetail({ id, toast }) {
  const [order, setOrder] = useState(null);
  const [shipment, setShipment] = useState(null);
  const [shipmentError, setShipmentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [paymentSyncError, setPaymentSyncError] = useState('');
  const [isVnpayModalOpen, setIsVnpayModalOpen] = useState(false);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('Thay đổi nhu cầu mua hàng');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState('');
  const [invoice, setInvoice] = useState(null);
  const [invoiceLoading, setInvoiceLoading] = useState(false);
  const [invoiceError, setInvoiceError] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const cancelIdempotencyKeyRef = useRef('');
  const cancellingRef = useRef(false);
  const activeDetailControllerRef = useRef(null);

  const openCancelModal = () => {
    cancelIdempotencyKeyRef.current = createCancelAttemptKey();
    setCancelError('');
    setIsCancelModalOpen(true);
  };

  const handleConfirmCancelOrder = async (e) => {
    e.preventDefault();
    if (!order || cancellingRef.current || cancelling) return;
    if (!cancelReason.trim()) {
      setCancelError('Vui lòng nhập lý do hủy đơn hàng.');
      return;
    }
    const targetOrderId = order.order_id || order.id;
    cancellingRef.current = true;
    setCancelling(true);
    setCancelError('');
    try {
      await orderApi.cancelOrder(
        targetOrderId,
        order.version ?? 1,
        cancelReason.trim(),
        { idempotencyKey: cancelIdempotencyKeyRef.current }
      );
      toast.success('Đã hủy đơn hàng thành công.');
      setIsCancelModalOpen(false);
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
          window.dispatchEvent(
            new CustomEvent('taca:inventory-changed', {
              detail: { action: 'ORDER_CANCELLED', orderId: targetOrderId },
            })
          );
        } catch {
          // Ignore environments without CustomEvent
        }
      }
      fetchOrderDetail();
    } catch (err) {
      if (!isCancellation(err)) {
        const errCode = err?.response?.data?.error?.code || err?.response?.data?.code;
        if (errCode === 'ORDER_VERSION_CONFLICT') {
          cancelIdempotencyKeyRef.current = createCancelAttemptKey();
          setCancelError(
            'Trạng thái đơn hàng vừa được cập nhật. Hệ thống đang đồng bộ lại phiên bản mới nhất, vui lòng kiểm tra và xác nhận lại.'
          );
          fetchOrderDetail();
        } else {
          setCancelError(getSafeErrorMessage(err, 'Không thể hủy đơn hàng vào lúc này. Vui lòng thử lại.'));
        }
      }
    } finally {
      cancellingRef.current = false;
      setCancelling(false);
    }
  };

  const handleLoadInvoice = async () => {
    if (!order || invoiceLoading) return;
    setInvoiceLoading(true);
    setInvoiceError('');
    try {
      const inv = await orderApi.getOrderInvoice(order.order_id || order.id);
      setInvoice(inv);
    } catch (err) {
      if (!isCancellation(err)) {
        const code = err?.response?.data?.error?.code;
        if (err?.response?.status === 409 || code === 'ORDER_INVOICE_NOT_READY') {
          setInvoiceError(
            'Hóa đơn điện tử chưa phát hành. Hệ thống sẽ phát hành sau khi đơn xác nhận và hoàn tất thanh toán.'
          );
        } else {
          setInvoiceError(
            getSafeErrorMessage(err, 'Không thể tải thông tin hóa đơn lúc này. Vui lòng thử lại.')
          );
        }
      }
    } finally {
      setInvoiceLoading(false);
    }
  };

  const handleDownloadInvoicePdf = async () => {
    if (!order || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const { blob, filename } = await orderApi.downloadOrderInvoicePdf(order.order_id || order.id);
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', filename || `invoice-${order.id}.pdf`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
    } catch (err) {
      if (!isCancellation(err)) {
        toast.error(
          getSafeErrorMessage(
            err,
            'Hóa đơn PDF chưa sẵn sàng hoặc tạm thời không tải được.'
          )
        );
      }
    } finally {
      setDownloadingPdf(false);
    }
  };

  const fetchOrderDetail = useCallback(
    () =>
      startOrderDetailFetch({
        controllerRef: activeDetailControllerRef,
        id,
        orderApi,
        shipmentApi,
        setLoading,
        setError,
        setShipmentError,
        setPaymentSyncError,
        setOrder,
        setShipment,
      }),
    [id]
  );

  useEffect(() => {
    cancelOrderDetailFetch(activeDetailControllerRef);
    cancellingRef.current = false;
    setOrder(null);
    setShipment(null);
    setError('');
    setShipmentError('');
    setPaymentSyncError('');
    setCancelReason('Thay đổi nhu cầu mua hàng');
    setCancelling(false);
    setInvoice(null);
    setInvoiceError('');
    setInvoiceLoading(false);
    setDownloadingPdf(false);
    setCancelError('');
    setIsCancelModalOpen(false);
    setIsVnpayModalOpen(false);

    if (isMockMode() || typeof window === 'undefined' || localStorage.getItem('taca_access_token')) {
      fetchOrderDetail();
    } else {
      setOrder(null);
      setShipment(null);
      setLoading(false);
    }

    const handleLogout = () => {
      cancelOrderDetailFetch(activeDetailControllerRef);
      setOrder(null);
      setShipment(null);
      setInvoice(null);
      setError('');
      setShipmentError('');
      setInvoiceError('');
      setCancelError('');
      setIsCancelModalOpen(false);
      setIsVnpayModalOpen(false);
      setLoading(false);
    };
    const handleLogin = () => {
      fetchOrderDetail();
    };

    window.addEventListener('auth:logout', handleLogout);
    window.addEventListener('auth:login', handleLogin);
    return () => {
      cancelOrderDetailFetch(activeDetailControllerRef);
      window.removeEventListener('auth:logout', handleLogout);
      window.removeEventListener('auth:login', handleLogin);
    };
  }, [fetchOrderDetail]);

  const handleVnpayPaymentSuccess = useCallback(() => {
    if (!order) return;
    confirmOrderPaidInDetail({
      orderId: order.id,
      paymentId: order.payment?.paymentId,
      orderApi,
      setIsVnpayModalOpen,
      setPaymentSyncError,
      toast,
      onConfirmed: () => fetchOrderDetail(),
    });
  }, [order, toast, fetchOrderDetail]);

  return {
    order,
    shipment,
    shipmentError,
    loading,
    error,
    paymentSyncError,
    isVnpayModalOpen,
    setIsVnpayModalOpen,
    isCancelModalOpen,
    setIsCancelModalOpen,
    cancelReason,
    setCancelReason,
    cancelling,
    cancelError,
    invoice,
    invoiceLoading,
    invoiceError,
    downloadingPdf,
    fetchOrderDetail,
    openCancelModal,
    handleConfirmCancelOrder,
    handleLoadInvoice,
    handleDownloadInvoicePdf,
    handleVnpayPaymentSuccess,
  };
}

export default useOrderDetail;
