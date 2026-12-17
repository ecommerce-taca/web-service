import apiClient, { isMockMode, createResponseEnvelope, unwrapApiResponse } from '../../../../../../shared/utils/api-client';

export const shipmentApi = {
  /**
   * Lấy thông tin vận chuyển và tracking timeline của đơn hàng: GET /api/v1/orders/{orderId}/shipment
   * @param {string} orderId - ID đơn hàng
   * @param {Object} options - { signal }
   */
  getOrderShipment: async (orderId, options = {}) => {
    if (!isMockMode()) {
      try {
        const response = await apiClient.get(`/orders/${encodeURIComponent(orderId)}/shipment`, {
          signal: options.signal,
        });
        const data = unwrapApiResponse(response);
        return createResponseEnvelope(data || null);
      } catch (err) {
        if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') {
          throw err;
        }
        // 404 SHIPMENT_NOT_FOUND nghĩa là đơn hàng chưa tạo vận đơn
        if (err?.response?.status === 404) {
          return createResponseEnvelope(null);
        }
        throw err;
      }
    }

    // Mock Mode / Staging Fallback — khớp ShipmentCommandService.view()
    // Đơn chưa bàn giao vận chuyển (PENDING_INVENTORY / PENDING_PAYMENT / CONFIRMED / PROCESSING / CANCELLED) chưa có vận đơn
    if (typeof window !== 'undefined') {
      try {
        const storedRaw = localStorage.getItem('taca_user_orders');
        const storedOrders = storedRaw ? JSON.parse(storedRaw) : [];
        if (Array.isArray(storedOrders)) {
          const matchedOrder = storedOrders.find(
            (o) => String(o?.id || o?.order_id || o?.order_number) === String(orderId)
          );
          if (matchedOrder) {
            const st = String(matchedOrder.status || '').toUpperCase();
            if (!['SHIPPED', 'SHIPPING', 'DELIVERED', 'COMPLETED'].includes(st)) {
              return createResponseEnvelope(null);
            }
          }
        }
      } catch {
        // ignore storage parse error
      }
    }

    const mockShipment = {
      shipment_id: `shp-${orderId}`,
      order_id: String(orderId),
      shop_id: 'shop-01',
      carrier: 'GHN',
      tracking_code: `GHN${String(orderId).replace(/\D/g, '').padEnd(9, '240827')}`,
      status: 'IN_TRANSIT',
      shipping_fee: 30000,
      checkout_shipping_fee: 30000,
      carrier_quoted_fee: 30000,
      currency: 'VND',
      estimated_delivery: {
        min_date: '2026-09-01',
        max_date: '2026-09-03',
      },
      version: 1,
      timeline: [
        {
          status: 'CREATED',
          occurred_at: '2026-08-28T14:30:00Z',
          source: 'SYSTEM',
          note: 'Đã tạo vận đơn',
        },
        {
          status: 'PICKED_UP',
          occurred_at: '2026-08-29T08:15:00Z',
          source: 'CARRIER',
          note: 'Bưu tá đã nhận hàng tại kho người bán',
        },
        {
          status: 'IN_TRANSIT',
          occurred_at: '2026-08-29T16:45:00Z',
          source: 'CARRIER',
          note: 'Hàng đang được luân chuyển tại kho trung chuyển',
        },
      ],
      created_at: '2026-08-28T14:30:00Z',
    };

    return createResponseEnvelope(mockShipment);
  },
};

export default shipmentApi;
