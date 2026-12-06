# 01 — PHÂN TÍCH BACKEND (`shipment-service`)

- **Repository:** `https://github.com/ecommerce-taca/shipment-service`
- **Branch:** `develop`
- **Commit SHA:** `6e487f02c892366aa868ddc68e42560cbd59e5a1` (2026-11-02)
- **Tech Stack:** Java 25, Spring Boot 3.5.x, MySQL 8.4 (Flyway + JPA `ddl-auto=validate`), Kafka (outbox publisher enabled; consumers opt-in)
- **API Base Path:** `/api/v1` (ngoại trừ `/health/live`, `/health/ready` trong `HealthController.java`)

---

## 1. Danh sách toàn bộ API thực tế trong Backend

| STT | Method | Endpoint | Controller | Auth / Scope | Mục đích | Phạm vi FE |
|---:|---|---|---|---|---|---|
| 1 | `GET` | `/api/v1/orders/{orderId}/shipment` | `ShipmentController.buyer` | `X-User-ID` + `X-User-Roles` (`BUYER` hoặc `ADMIN`/`SUPER_ADMIN`), kiểm tra `shipment.buyerUserId == userId` | Buyer xem chi tiết vận đơn & timeline | **FE Buyer** |
| 2 | `GET` | `/api/v1/seller/orders/{orderId}/shipment` | `ShipmentController.seller` | `X-User-Roles` (`SELLER`/`SELLER_STAFF`/`SHOP_STAFF`/`ADMIN`/`SUPER_ADMIN`) + `X-User-Shop-Scope` chứa `shop_id` (hoặc permission `shipment:read:any`) | Seller xem chi tiết vận đơn & timeline | **FE Seller** |
| 3 | `POST` | `/api/v1/internal/shipments` | `ShipmentController.create` | `X-Internal-Service-Token` + `Idempotency-Key` | Order-Commerce tạo vận đơn | **INTERNAL_ONLY** |
| 4 | `POST` | `/api/v1/internal/shipments/{shipmentId}/cancel` | `ShipmentController.cancel` | `X-Internal-Service-Token` + `Idempotency-Key` | Order-Commerce hủy vận đơn (chỉ khi `CREATED`) | **INTERNAL_ONLY** |
| 5 | `POST` | `/api/v1/internal/shipping/quote` | `QuoteController.quote` | `X-Internal-Service-Token` | Order-Commerce lấy phí ước tính lúc checkout | **INTERNAL_ONLY** |
| 6 | `POST` | `/api/v1/internal/shipping/carrier-quotes` | `QuoteController.carrierQuotes` | `X-Internal-Service-Token` | Order-Commerce so sánh giá các hãng vận chuyển cho Seller | **INTERNAL_ONLY** |
| 7 | `POST` | `/api/v1/webhooks/shipping/{carrier}` | `CarrierWebhookController.accept` | `X-Carrier-Signature` (HMAC-SHA256) + IP allowlist | Hãng vận chuyển đẩy cập nhật trạng thái | **CARRIER_WEBHOOK** |
| 8 | `GET` | `/health/live`, `/health/ready` | `HealthController` | Internal Ops | Liveness & Readiness probe | **OPS_ONLY** |

---

## 2. Chi tiết Contract API dành cho Frontend

### 2.1. `GET /api/v1/orders/{orderId}/shipment` & `GET /api/v1/seller/orders/{orderId}/shipment`
- **Path Param:** `orderId: string`
- **Response (`200 OK`):**
  ```json
  {
    "data": {
      "shipment_id": "string (UUIDv7)",
      "order_id": "string",
      "order_code": "string | undefined",
      "shop_id": "string",
      "carrier": "GHN | SPX | J&T | MOCK",
      "tracking_code": "string | null",
      "status": "CREATED | PICKED_UP | IN_TRANSIT | DELIVERED | FAILED | CANCELLED | PENDING_RECONCILIATION",
      "shipping_fee": 32000,
      "checkout_shipping_fee": 32000,
      "carrier_quoted_fee": 32000,
      "carrier_quote_delta": 0,
      "carrier_actual_fee": null,
      "currency": "VND",
      "estimated_delivery": {
        "min_date": "YYYY-MM-DD",
        "max_date": "YYYY-MM-DD"
      },
      "version": 1,
      "created_at": "ISO-8601 UTC",
      "timeline": [
        {
          "status": "CREATED",
          "occurred_at": "ISO-8601 UTC",
          "source": "SYSTEM | CARRIER",
          "note": "string"
        }
      ]
    },
    "meta": { "request_id": "string" }
  }
  ```
- **Lưu ý quan trọng từ `ShipmentCommandService.view()`:**
  - Backend trả `carrier` (`"GHN"`, `"SPX"`, `"J&T"`, `"MOCK"`), **KHÔNG** trả `carrier_name`.
  - `estimated_delivery` có thể là `null`.
  - `carrier_actual_fee` chỉ có mặt khi khác `null`.
  - `checkout_shipping_fee` là phí thương mại đã chốt ở checkout; `shipping_fee` là trường legacy.

### 2.2. Chuẩn lỗi (`GlobalExceptionHandler.java`)
```json
{
  "error": {
    "code": "SHIPMENT_NOT_FOUND",
    "message": "Shipment not found",
    "details": null,
    "trace_id": "string"
  }
}
```
Mã lỗi chính: `400 SHIPMENT_INVALID_INPUT`, `401 SHIPMENT_UNAUTHENTICATED`, `403 SHIPMENT_FORBIDDEN`, `404 SHIPMENT_NOT_FOUND`, `409 SHIPMENT_STATE_INVALID`, `500 SHIPMENT_INTERNAL_ERROR`.

---

## 3. Phân tích Enum & Máy trạng thái (`ShipmentStatus.java`, `ShipmentStateMachine.java`)

| Status | Ý nghĩa | Trạng thái trước | Trạng thái tiếp theo hợp lệ | Ai được thay đổi |
|---|---|---|---|---|
| `PENDING_RECONCILIATION` | Đang chờ đối soát khi gọi hãng vận chuyển bị timeout/mơ hồ | *(khởi tạo)* | `CREATED`, `CANCELLED`, `FAILED` | Reconciliation Job |
| `CREATED` | Đã tạo vận đơn (trạng thái duy nhất `canCancel() == true`) | `PENDING_RECONCILIATION` | `PICKED_UP`, `IN_TRANSIT`, `CANCELLED`, `FAILED` | System / Carrier Webhook |
| `PICKED_UP` | Bưu tá đã lấy hàng | `CREATED` | `IN_TRANSIT`, `DELIVERED`, `FAILED` | Carrier Webhook |
| `IN_TRANSIT` | Đang trung chuyển / giao hàng | `CREATED`, `PICKED_UP`, `FAILED` | `DELIVERED`, `FAILED` | Carrier Webhook |
| `DELIVERED` | Giao thành công *(Terminal)* | `PICKED_UP`, `IN_TRANSIT` | *(không)* | Carrier Webhook |
| `FAILED` | Giao thất bại (hãng có thể giao lại → `IN_TRANSIT`) | `PENDING_RECONCILIATION`, `CREATED`, `PICKED_UP`, `IN_TRANSIT` | `IN_TRANSIT` | Carrier Webhook |
| `CANCELLED` | Đã hủy *(Terminal)* | `PENDING_RECONCILIATION`, `CREATED` | *(không)* | Order-Commerce via `/internal/shipments/{id}/cancel` |

**Quan hệ với Order-Commerce Service:**
- Order-Commerce sở hữu tạo/hủy vận đơn qua `/internal/shipments`, và phục vụ façade `GET /seller/orders/{orderId}/shipment/carriers` (gọi sang `/internal/shipping/carrier-quotes`).
- Shipment phát sự kiện outbox (`shipment.created`, `shipment.status_changed`, `shipment.delivered`, `shipment.failed`, `shipment.cancelled`) lên Kafka `shipment.events.v1`.
- **FE tuyệt đối không** tự gọi `/internal/**` và **không** tự cập nhật trạng thái Order khi xem Shipment.
