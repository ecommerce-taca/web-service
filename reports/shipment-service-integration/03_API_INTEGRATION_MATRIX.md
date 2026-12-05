# 03 — MA TRẬN ĐỐI CHIẾU API BACKEND VÀ FRONTEND (TRƯỚC CHỈNH SỬA)

| STT | Backend API (`shipment-service`) | FE Service | FE Component | Đã tích hợp | Đúng Contract | Trạng thái (Trước sửa) |
|---:|---|---|---|---|---|---|
| 1 | `GET /api/v1/orders/{orderId}/shipment` | `shipmentApi.getOrderShipment` (`apps/buyer/.../shipment.api.js`) | `OrderDetailPage.jsx` | **Có** | **Chưa** (lỗi `{ notCreated: true }` truthy; đọc `carrier_name` không có ở BE; nuốt lỗi non-404; chưa map 7 `ShipmentStatus`) | **PARTIAL / BROKEN** |
| 2 | `GET /api/v1/seller/orders/{orderId}/shipment` | *Chưa có* | `OrderDetailModal.jsx` (đang hardcode) | **Không** | — | **MISSING** |
| 3 | `POST /api/v1/internal/shipments` | — | — | — | — | **INTERNAL_ONLY** |
| 4 | `POST /api/v1/internal/shipments/{shipmentId}/cancel` | — | — | — | — | **INTERNAL_ONLY** |
| 5 | `POST /api/v1/internal/shipping/quote` | — | — | — | — | **INTERNAL_ONLY** |
| 6 | `POST /api/v1/internal/shipping/carrier-quotes` | *(Seller gọi façade `GET /seller/orders/{id}/shipment/carriers` thuộc Order-Commerce)* | `PrepareShipmentModal.jsx` | — | — | **INTERNAL_ONLY** |
| 7 | `POST /api/v1/webhooks/shipping/{carrier}` | — | — | — | — | **NOT_REQUIRED** (Carrier) |
| 8 | `GET /health/live`, `/health/ready` | — | — | — | — | **NOT_REQUIRED** (Ops) |
