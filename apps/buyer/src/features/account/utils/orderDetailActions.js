import { unwrapApiResponse } from '../../../../../../shared/utils/api-client';
import { getSafeErrorMessage, isCancellation } from '../../../../../../shared/utils/error-normalizer';
import { extractShipmentErrorMessage } from '../../../../../../shared/utils/shipment';
import { normalizeOrder } from './orderAdapter';

/**
 * Tải chi tiết đơn hàng và thông tin vận chuyển, luôn reset error cũ khi bắt đầu thử lại.
 */
export const loadOrderDetailData = async ({
  id,
  signal,
  orderApi,
  shipmentApi,
  setLoading,
  setError,
  setShipmentError,
  setPaymentSyncError,
  setOrder,
  setShipment,
}) => {
  if (signal?.aborted) {
    return { ok: false, canceled: true };
  }

  setLoading?.(true);
  setError?.('');
  setShipmentError?.('');
  setPaymentSyncError?.('');

  try {
    const [orderRes, shipmentRes] = await Promise.allSettled([
      orderApi.getOrderDetail(id, { signal }),
      shipmentApi.getOrderShipment(id, { signal }),
    ]);

    if (signal?.aborted) {
      return { ok: false, canceled: true };
    }

    if (orderRes.status === 'fulfilled') {
      const orderData = unwrapApiResponse(orderRes.value);
      if (signal?.aborted) {
        return { ok: false, canceled: true };
      }
      if (orderData) {
        setOrder?.(normalizeOrder(orderData));
      } else {
        throw new Error('Không thể tải chi tiết đơn hàng');
      }
    } else {
      throw orderRes.reason || new Error('ORDER_FETCH_FAILED');
    }

    if (shipmentRes.status === 'fulfilled') {
      const shipmentData = unwrapApiResponse(shipmentRes.value);
      if (signal?.aborted) {
        return { ok: false, canceled: true };
      }
      setShipment?.(shipmentData && !shipmentData.notCreated ? shipmentData : null);
    } else if (!signal?.aborted && !isCancellation(shipmentRes.reason)) {
      setShipment?.(null);
      setShipmentError?.(extractShipmentErrorMessage(shipmentRes.reason));
    }
    return { ok: true };
  } catch (err) {
    if (signal?.aborted || isCancellation(err)) {
      return { ok: false, canceled: true };
    }
    const safeMsg = getSafeErrorMessage(err, 'Không thể tải chi tiết đơn hàng');
    setError?.(safeMsg);
    return { ok: false, error: safeMsg };
  } finally {
    if (!signal?.aborted) {
      setLoading?.(false);
    }
  }
};

/**
 * Hủy request OrderDetail đang hoạt động thông qua controllerRef dùng chung.
 */
export const cancelOrderDetailFetch = (controllerRef) => {
  controllerRef?.current?.abort?.();
};

/**
 * Dùng chung cho cả fetch tự động trong useEffect và các thao tác tải lại/retry thủ công:
 * luôn abort request đang chạy trước đó qua controllerRef trước khi tạo request mới.
 */
export const startOrderDetailFetch = ({
  controllerRef,
  id,
  orderApi,
  shipmentApi,
  setLoading,
  setError,
  setShipmentError,
  setPaymentSyncError,
  setOrder,
  setShipment,
}) => {
  cancelOrderDetailFetch(controllerRef);
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  if (controllerRef) {
    controllerRef.current = controller;
  }
  return loadOrderDetailData({
    id,
    signal: controller?.signal,
    orderApi,
    shipmentApi,
    setLoading,
    setError,
    setShipmentError,
    setPaymentSyncError,
    setOrder,
    setShipment,
  });
};

/**
 * Xử lý callback sau khi thanh toán VNPAY QR: nếu markOrderPaid thất bại thì chỉ báo warning/banner,
 * tuyệt đối không ghi đè error toàn trang hoặc làm mất dữ liệu đơn hàng đang hiển thị.
 */
export const confirmOrderPaidInDetail = async ({
  orderId,
  paymentId,
  orderApi,
  setIsVnpayModalOpen,
  setPaymentSyncError,
  toast,
  onConfirmed,
}) => {
  try {
    const res = await orderApi.markOrderPaid(orderId, paymentId);
    const statusData = unwrapApiResponse(res) || {};
    setIsVnpayModalOpen?.(false);

    if (statusData.status !== 'SUCCESS') {
      const pendingMsg =
        'Hệ thống chưa nhận được xác nhận thanh toán thành công từ VNPAY. Vui lòng tải lại để kiểm tra.';
      setPaymentSyncError?.(pendingMsg);
      toast?.warning?.(pendingMsg);
      return { ok: false, status: statusData.status || 'PENDING' };
    }

    onConfirmed?.();
    return { ok: true, status: 'SUCCESS' };
  } catch (err) {
    if (!isCancellation(err)) {
      const syncErrMsg = getSafeErrorMessage(
        err,
        'Không thể xác nhận trạng thái thanh toán lúc này. Vui lòng tải lại để kiểm tra.'
      );
      setPaymentSyncError?.(syncErrMsg);
      toast?.warning?.(syncErrMsg);
    }
    setIsVnpayModalOpen?.(false);
    return { ok: false, error: err };
  }
};
