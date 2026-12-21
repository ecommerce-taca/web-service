# Shipment Service API Specification

> **Dịch vụ Upstream:** `shipment-service` (Port nội bộ `8086`, health check `/health/live`, `/health/ready`)  
> **Prefix Gateway (FE gọi trực tiếp):** `/api/v1/orders/{orderId}/shipment`, `/api/v1/seller/orders/{orderId}/shipment`  
> **Façade qua `order-service`:** `/api/v1/seller/orders/{orderId}/shipment/carriers`, `/api/v1/seller/orders/{orderId}/ship`  
> **Nguồn đối chiếu thật:** `ecommerce-taca/shipment-service@develop` (`ShipmentController.java`, `ShipmentStatus.java`, `Carrier.java`, `GlobalExceptionHandler.java`) & `ecommerce-taca/docs@main` (`shipment-docs/docs/api/shipment.md`)

> **Quy tắc bảo mật tuyến nội bộ:** Frontend tuyệt đối **không** gọi `/api/v1/internal/shipping/**` hay `/api/v1/webhooks/shipping/**`, và không gọi thẳng cổng nội bộ `8086`.

---

## 1. Enums chuẩn Backend

### 1.1. `ShipmentStatus` (7 giá trị — `ShipmentStatus.java`)

| Enum BE | Nhãn tiếng Việt FE | Màu badge Mobile |
| :--- | :--- | :--- |
| `PENDING_RECONCILIATION` | Đang đối soát vận đơn | `warning` |
| `CREATED` | Đã tạo vận đơn | `info` |
| `PICKED_UP` | Đã lấy hàng | `info` |
| `IN_TRANSIT` | Đang trung chuyển | `buyer` |
| `DELIVERED` | Giao thành công | `success` |
| `FAILED` | Giao thất bại | `danger` |
| `CANCELLED` | Đã hủy vận đơn | `neutral` |

> Lưu ý: Bản v1 chưa có `OUT_FOR_DELIVERY`, `FAILED_DELIVERY`, `RETURNED`.

### 1.2. `Carrier` (4 giá trị — `Carrier.java`)

- `GHN` → Giao Hàng Nhanh (GHN)
- `SPX` → Shopee Express (SPX)
- `J_AND_T` (API value: `"J&T"`, `fromApi()` chấp nhận `"J&T"`, `"J_AND_T"`, `"J_AND_T_EXPRESS"`) → J&T Express
- `MOCK` → Đơn vị vận chuyển nội bộ (MOCK, chỉ dùng trong môi trường `local`/`test`/`staging`)

---

## 2. Public Endpoints qua API Gateway

### 2.1. Buyer Tracking — `GET /api/v1/orders/{orderId}/shipment`
- **Quyền:** Authenticated Buyer (`X-User-ID == buyer_user_id`).
- **Response `200 OK` (`snake_case`):**
  ```json
  {
    "data": {
      "shipment_id": "01912fd0-0000-7000-8000-000000000001",
      "order_id": "ord-1001",
      "order_code": "TC-20261205-0001",
      "shop_id": "shop-01",
      "carrier": "GHN",
      "tracking_code": "GHN123456789",
      "status": "IN_TRANSIT",
      "shipping_fee": 32000,
      "checkout_shipping_fee": 32000,
      "carrier_quoted_fee": 30000,
      "carrier_quote_delta": -2000,
      "currency": "VND",
      "estimated_delivery": {
        "min_date": "2026-12-07",
        "max_date": "2026-12-09"
      },
      "version": 2,
      "created_at": "2026-12-05T10:00:00Z",
      "timeline": [
        {
          "status": "CREATED",
          "occurred_at": "2026-12-05T10:00:00Z",
          "source": "SYSTEM",
          "note": "Đã tạo vận đơn"
        },
        {
          "status": "PICKED_UP",
          "occurred_at": "2026-12-05T12:00:00Z",
          "source": "CARRIER",
          "note": "Đã lấy hàng"
        }
      ]
    },
    "meta": {
      "request_id": "req-001"
    }
  }
  ```
- **Quy ước xử lý FE:**
  - BE trả `timeline[]` theo `findByShipmentIdOrderByOccurredAtAsc` (**tăng dần ASC**). FE dùng `sortShipmentTimelineDesc()` trong `shared/utils/shipment.js` để hiển thị mốc mới nhất ở trên cùng.
  - `404 SHIPMENT_NOT_FOUND` → trả về `null` và hiển thị trạng thái trống theo trạng thái đơn hàng.
  - `403 SHIPMENT_FORBIDDEN` & `5xx` → **không** nuốt lỗi; hiển thị thông báo an toàn kèm nút **Thử lại**.

### 2.2. Seller Tracking — `GET /api/v1/seller/orders/{orderId}/shipment`
- **Quyền:** Seller (`X-User-Shop-Scope` chứa `shop_id` của đơn hoặc `X-User-Permissions` chứa `shipment:read:any`).
- **Response `200 OK`:** Cùng cấu trúc `fullView(shipment)` như Buyer Tracking.

---

## 3. Luồng Bàn Giao Vận Chuyển (Façade qua `order-service`)

### 3.1. Tra cứu báo giá hãng — `GET /api/v1/seller/orders/{orderId}/shipment/carriers`
- `order-service` gọi nội bộ `POST /api/v1/internal/shipping/carrier-quotes` sang `shipment-service`.
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "order_id": "ord-1001",
      "carriers": [
        {
          "carrier": "GHN",
          "available": true,
          "fee": 32000,
          "currency": "VND",
          "estimate": { "min_days": 2, "max_days": 4 }
        },
        {
          "carrier": "SPX",
          "available": false,
          "unavailable_reason": "ADAPTER_NOT_CONFIGURED"
        }
      ],
      "quote_expires_at": "2026-12-05T10:30:00Z"
    }
  }
  ```
- **Lưu ý quan trọng:**
  - BE **không** trả trường `name` — FE map tên hiển thị qua `getCarrierDisplayName(carrier)`.
  - `unavailable_reason` nhận các giá trị: `ADAPTER_NOT_CONFIGURED`, `CARRIER_UNAVAILABLE`, `QUOTE_FAILED`.
  - Khi tất cả hãng trả `available: false` hoặc `quote_expires_at` đã quá hạn, FE khóa nút bàn giao và hiển thị nút tải lại biểu phí.

### 3.2. Xác nhận bàn giao — `POST /api/v1/seller/orders/{orderId}/ship`
- Gửi kèm `Idempotency-Key` và `version` (Optimistic Locking).
- Hỗ trợ HTTP `202 Accepted` (`PENDING_RECONCILIATION`): FE khóa thao tác gửi lại để tránh trùng vận đơn và hiển thị nút kiểm tra trạng thái đơn.
- **Lưu ý về in vận đơn:** BE hiện **không** có endpoint `POST /seller/orders/{orderId}/shipment`, **không** có `GET /seller/orders/{orderId}/print-label`, và **không** trả `label_url`. Nút in trên Seller Web chỉ dùng `window.print()` cho phiếu đóng gói nội bộ.

---

## 4. Danh mục 17 Mã lỗi chuẩn (`GlobalExceptionHandler.java` & `shipment.md` §4)

Tất cả 17 mã lỗi dưới đây đều đã được ánh xạ đầy đủ trong `shared/utils/shipment.js` và `shared/utils/error-registry.js`:

`SHIPMENT_INVALID_INPUT`, `SHIPMENT_CURRENCY_MISMATCH`, `SHIPMENT_CARRIER_UNAVAILABLE_FOR_ORDER`, `SHIPMENT_WEBHOOK_INVALID`, `SHIPMENT_UNAUTHENTICATED`, `SHIPMENT_FORBIDDEN`, `SHIPMENT_NOT_FOUND`, `SHIPMENT_STATE_INVALID`, `SHIPMENT_ALREADY_EXISTS`, `SHIPMENT_TRACKING_CONFLICT`, `SHIPMENT_IDEMPOTENCY_CONFLICT`, `SHIPMENT_CARRIER_INVALID_QUOTE`, `SHIPMENT_CARRIER_MISMATCH`, `SHIPMENT_CARRIER_QUOTE_EXPIRED`, `SHIPMENT_CARRIER_UNAVAILABLE`, `SHIPMENT_CARRIER_TIMEOUT`, `SHIPMENT_INTERNAL_ERROR`.

---

## 5. Phụ thuộc hạ tầng BE trước khi Go-Live Production

1. **Adapter hãng vận chuyển thật:** Hiện `GHN` ở trạng thái fail-closed (`GHN_ENABLED=false`), `SPX` và `J&T` chưa triển khai adapter; chỉ `MOCK` chạy ở `local`/`test`/`staging`.
2. **Webhook hãng vận chuyển thật:** Đặc tả chữ ký HMAC/IP allowlist của các hãng chưa chốt; vận đơn Production chưa tự cập nhật trạng thái từ hãng thật cho tới khi BE mở webhook.
