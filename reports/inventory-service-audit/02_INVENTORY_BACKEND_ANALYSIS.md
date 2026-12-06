# 02 — Phân tích toàn diện Inventory Backend (`inventory-services`)

> **Nguồn chuẩn:** `ecommerce-taca/inventory-services` @ `develop` (`1e6ee2197945e8e558f7d9088bbf9222ace6aad2`)

---

## 1. Tổng hợp tất cả Endpoint thực tế

| STT | Method | Path trên Spring Controller | Nhóm quyền | Chức năng | FE có gọi? |
|---:|---|---|---|---|---|
| 1 | `GET` | `/seller/inventory` | `SELLER` / `SELLER_STAFF` + `X-User-Shop-Scope` | Danh sách tồn kho SKU theo shop (phân trang) | **Có** (`@taca/seller`) |
| 2 | `PATCH` | `/seller/inventory/{skuId}/adjust` | `SELLER` / `SELLER_STAFF` + `X-User-Shop-Scope` + `Idempotency-Key` | Điều chỉnh `qty_available` theo `delta_available` | **Có** (`@taca/seller`) |
| 3 | `GET` | `/admin/inventory/reconciliation` | `ADMIN` / `SUPER_ADMIN` + `X-MFA-Step-Up: true` + Permission `inventory.reconciliation.read` | Đối soát số dư `inventory_items` với tổng `stock_movements` (chỉ đọc) | **Chưa** (`@taca/admin` thiếu) |
| 4 | `GET` | `/internal/inventory/availability` | `INTERNAL_ONLY` (`X-Internal-Service-Token`) | Đọc tồn kho khả dụng hàng loạt (tối đa 100 SKU) | Không (`cart-service`, `checkout-service`) |
| 5 | `POST` | `/internal/inventory/reservations` | `INTERNAL_ONLY` (`X-Internal-Service-Token` + `Idempotency-Key`) | Giữ hàng nguyên tử (atomic) cho đơn | Không (`checkout-service`) |
| 6 | `POST` | `/internal/inventory/reservations/{reservationId}/commit` | `INTERNAL_ONLY` | Xác nhận trừ `qty_reserved` khi đơn được confirm/paid | Không (`order-service`) |
| 7 | `POST` | `/internal/inventory/reservations/{reservationId}/release` | `INTERNAL_ONLY` | Hoàn trả `qty_reserved` hoặc `qty_available` khi huỷ/release | Không (`checkout-service`, `order-service`) |
| 8 | `GET` | `/health/live` | Internal / Ops | Liveness probe | Không (Ops/K8s) |
| 9 | `GET` | `/health/ready` | Internal / Ops | Readiness probe (MySQL + Kafka) | Không (Ops/K8s) |

> **Lưu ý kiến trúc định tuyến quan trọng:** Trong `application.yaml`, `inventory-services` chạy ở port `8080` và **không cấu hình** `server.servlet.context-path: /api/v1` (khác với `api-gateway.md` ghi `strip_path = false`). Frontend luôn gọi qua `apiClient` với prefix `/api/v1/...` để đi qua API Gateway; vấn đề strip prefix hay thêm prefix phía Backend/Gateway là điểm cần đồng bộ phía hạ tầng (ghi nhận tại Report 03 & Report 14).

---

## 2. Phân tích chi tiết các Endpoint thuộc phạm vi Frontend

### 2.1 `GET /seller/inventory` (`SellerInventoryController.listInventory`)
- **Headers bảo mật (Gateway inject):**
  - `X-User-ID`: UUID bắt buộc (thiếu → `401 INVENTORY_UNAUTHENTICATED`).
  - `X-User-Roles`: phải chứa `SELLER` hoặc `SELLER_STAFF` (thiếu → `403 INVENTORY_FORBIDDEN`).
  - `X-User-Shop-Scope`: UUID của shop bắt buộc (thiếu → `403 INVENTORY_FORBIDDEN`). Service luôn lọc theo `shopId` trong `X-User-Shop-Scope`, **bỏ qua hoàn toàn** nếu client cố truyền `shop_id` giả mạo (`SellerInventoryIntegrationTest#iApi11`).
- **Query Parameters:**
  - `sku_id` (`UUID`, optional)
  - `product_id` (`UUID`, optional)
  - `status` (`InventoryItemStatus`: `ACTIVE | DISABLED | ARCHIVED`, optional)
  - `page` (`int`, >= 1, default `1`; `< 1` → `400 INVENTORY_INVALID_INPUT`)
  - `size` (`int`, 1..100, default `20`; `< 1` hoặc `> 100` → `400 INVENTORY_INVALID_INPUT`)
  - **Không hỗ trợ:** `search`, `q`, `low_stock`, `sort`.
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "sku_id": "uuid",
        "product_id": "uuid",
        "seller_sku": "string",
        "available_qty": 42,
        "reserved_qty": 5,
        "status": "ACTIVE",
        "low_stock": false,
        "version": 12,
        "updated_at": "2026-08-30T09:00:00Z"
      }
    ],
    "meta": {
      "request_id": "string",
      "page": 1,
      "size": 20,
      "total": 84,
      "total_pages": 5
    }
  }
  ```
- **Lưu ý dữ liệu:**
  - `low_stock` được tính trên server theo `qtyAvailable <= ${inventory.low-stock-threshold:5}`.
  - Backend **KHÔNG** trả về `product_name`, `sku_label`, hay object `metrics`.

### 2.2 `PATCH /seller/inventory/{skuId}/adjust` (`SellerInventoryController.adjustInventory`)
- **Path Parameter:** `skuId` (`UUID`, bắt buộc).
- **Headers:** Actor headers + `Idempotency-Key` (bắt buộc).
- **Request Body (`AdjustInventoryRequest`):**
  - `delta_available`: `Long` (bắt buộc, `!= 0`).
  - `reason`: `String` (bắt buộc, non-blank, tối đa `255` ký tự).
  - `version`: `Long` (bắt buộc, `>= 1` cho optimistic locking CAS).
- **Business Rules (`AdjustmentService.java` + `BalanceService.java`):**
  - Kiểm tra `skuId` tồn tại (`404 INVENTORY_SKU_NOT_FOUND`).
  - Kiểm tra ownership `existing.shopId() == actor.shopScope()` (`403 INVENTORY_FORBIDDEN`).
  - Kiểm tra `status == ACTIVE` (`409 INVENTORY_SKU_DISABLED` nếu `DISABLED` hoặc `ARCHIVED`).
  - Kiểm tra `0 <= available_qty + delta_available <= 999_999_999` (âm → `400 INVENTORY_ADJUSTMENT_INVALID` / `409 INVENTORY_STOCK_INSUFFICIENT`; xem chi tiết §4 bên dưới: `SellerInventoryIntegrationTest` kỳ vọng `409 INVENTORY_STOCK_INSUFFICIENT` hoặc `AdjustmentService` vs `BalanceService`).
  - Kiểm tra `version` khớp DB (`409 INVENTORY_CONCURRENCY_CONFLICT`).
  - Idempotency: cùng `Idempotency-Key` + cùng payload → trả lại kết quả cũ `200 OK` không ghi trùng ledger; cùng key khác payload → `409 INVENTORY_IDEMPOTENCY_CONFLICT`.
  - Ghi nguyên tử: cập nhật `inventory_items`, append `stock_movements` (`reason=ADJUSTMENT`, `source=SELLER`), append `inventory_audits` (`operation=ADJUST`), enqueue `outbox_events` (`inventory.stock_snapshot.updated`, `inventory.adjusted`).
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "sku_id": "uuid",
      "available_qty": 52,
      "reserved_qty": 5,
      "version": 5
    },
    "meta": {
      "request_id": "string"
    }
  }
  ```

### 2.3 `GET /admin/inventory/reconciliation` (`AdminInventoryController.reconcile`)
- **Permission Constant:** `AdminInventoryController.PERMISSION_RECONCILIATION_READ = "inventory.reconciliation.read"`.
- **Auth (`AuthorizationPolicy.requireAdminStepUp`):**
  - `X-User-ID` bắt buộc (`401 INVENTORY_UNAUTHENTICATED`).
  - `X-User-Roles` chứa `ADMIN` hoặc `SUPER_ADMIN` (`403 INVENTORY_FORBIDDEN`).
  - `X-MFA-Step-Up` phải được Gateway verify thành `true` (`403 INVENTORY_FORBIDDEN`).
  - `X-User-Permissions` chứa `inventory.reconciliation.read` (`403 INVENTORY_FORBIDDEN`).
- **Query Parameters:**
  - `sku_id` (`UUID`, optional)
  - `shop_id` (`UUID`, optional)
  - `from` (`Instant` ISO-8601 UTC, optional)
  - `to` (`Instant` ISO-8601 UTC, optional; nếu `from > to` → `400 INVENTORY_INVALID_INPUT`)
  - `status` (`MATCHED | MISMATCH`, optional, case-insensitive)
  - `page` (`int`, >= 1, default `1`), `size` (`int`, 1..100, default `20`)
- **Logic SQL (`ReconciliationRepository.java`):**
  - Đối chiếu `inventory_items.qty_available` với `SUM(stock_movements.delta_available)` và đếm số `stock_reservations` có `status = 'RESERVED'`.
  - `difference = qty_available - COALESCE(sum_delta_available, 0)`.
  - `reconciliation_status = (difference == 0) ? 'MATCHED' : 'MISMATCH'`.
  - Tuyệt đối **READ-ONLY**, không có endpoint mutate sửa số dư qua Admin.
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "sku_id": "uuid",
        "shop_id": "uuid",
        "balance": { "available_qty": 42, "reserved_qty": 5 },
        "movement_sum": { "delta_available": 42, "delta_reserved": 5 },
        "active_reservations": 2,
        "difference": 0,
        "reconciliation_status": "MATCHED",
        "as_of": "2026-08-30T09:00:00Z"
      }
    ],
    "meta": {
      "request_id": "string",
      "page": 1,
      "size": 20,
      "total": 3,
      "total_pages": 1
    }
  }
  ```

---

## 3. Enum, State Machines & Error Codes chính thức (`ErrorCode.java`)

### 3.1 Enums
- **`InventoryItemStatus`:** `ACTIVE`, `DISABLED`, `ARCHIVED`
- **`ReservationStatus`:** `RESERVED`, `COMMITTED`, `RELEASED`, `EXPIRED`
- **`ReconciliationStatus`:** `MATCHED`, `MISMATCH`
- **`MovementReason`:** `INITIALIZE`, `RESERVE`, `COMMIT`, `RELEASE`, `RELEASE_COMMITTED`, `EXPIRE`, `ADJUSTMENT`
- **`StockAdjustmentSource`:** `SYSTEM`, `SELLER`, `ADMIN`

### 3.2 Canonical `ErrorCode` (`src/main/java/com/taca/inventory/common/error/ErrorCode.java`)

| Error Code | HTTP Status | Ngữ cảnh phát sinh |
|---|---:|---|
| `INVENTORY_INVALID_INPUT` | `400` | Query `page`/`size`/`status`/`from..to` hoặc UUID không hợp lệ |
| `INVENTORY_ADJUSTMENT_INVALID` | `400` | `delta_available == 0`, `reason` rỗng/quá 255 ký tự, vượt trần `999_999_999`, hoặc thiếu `Idempotency-Key` |
| `INVENTORY_UNAUTHENTICATED` | `401` | Thiếu `X-User-ID` hoặc token internal |
| `INVENTORY_FORBIDDEN` | `403` | Thiếu role `SELLER`/`SELLER_STAFF`/`ADMIN`, thiếu `X-User-Shop-Scope`, cross-shop IDOR, thiếu `X-MFA-Step-Up: true`, thiếu permission |
| `INVENTORY_SKU_NOT_FOUND` | `404` | SKU chưa được đồng bộ vào `inventory_items` |
| `INVENTORY_RESERVATION_NOT_FOUND` | `404` | Reservation ID không tồn tại (internal) |
| `INVENTORY_SKU_DISABLED` | `409` | Cố adjust SKU đang `DISABLED` hoặc `ARCHIVED` |
| `INVENTORY_STOCK_INSUFFICIENT` | `409` | Điều chỉnh âm làm `available_qty < 0` hoặc reserve vượt quá `available_qty` |
| `INVENTORY_RESERVATION_STATE_INVALID` | `409` | Commit/release sai trạng thái (internal) |
| `INVENTORY_RESERVATION_EXPIRED` | `409` | Commit/release reservation đã hết hạn TTL 15 phút (internal) |
| `INVENTORY_IDEMPOTENCY_CONFLICT` | `409` | Tái sử dụng `Idempotency-Key` với body khác lần đầu |
| `INVENTORY_CONCURRENCY_CONFLICT` | `409` | `version` trong body không khớp với DB hiện tại (optimistic locking) |
| `INVENTORY_DEPENDENCY_UNAVAILABLE` | `503` | Lỗi DB lock / timeout |
| `INVENTORY_INTERNAL_ERROR` | `500` | Lỗi hệ thống chưa phân loại |

---

## 4. Nghiệp vụ bất đồng bộ (Kafka & Scheduled Jobs)

1. **`ProductSkuEventConsumer` (`product.events.v1`):** Lắng nghe sự kiện tạo/cập nhật SKU từ `Product-Catalog-Service` để khởi tạo bản ghi `inventory_items` (`qty_available = 0`, `qty_reserved = 0`, `version = 1`) hoặc đồng bộ `seller_sku` và `status` (`ACTIVE`/`DISABLED`/`ARCHIVED`). **Lưu ý:** Product Catalog không khởi tạo số lượng tồn kho; Seller phải vào màn hình Inventory (`PATCH /seller/inventory/{skuId}/adjust`) để nhập kho ban đầu sau khi SKU đã được sync!
2. **`OrderCancelledConsumer` (`order.events.v1`):** Lắng nghe `order.cancelled` để tự động release reservation liên quan (nếu chưa release qua internal API).
3. **`ExpiryJob`:** Chạy định kỳ (mặc định 30s, lock MySQL advisory) quét reservation `RESERVED` quá hạn `expires_at` (TTL mặc định 15 phút) để trả `qty_reserved` về `qty_available`.
4. **`OutboxPublisher` (`inventory.events.v1`):** Phát sự kiện `inventory.stock_snapshot.updated` (cho `Product-Catalog-Service` cập nhật `stock_display`) và `inventory.adjusted` / `inventory.reservation.*`.
