# Order Service API Specification

> **Dịch vụ Upstream:** `order-service` (Spring Boot / Java, `ecommerce-taca/order-service@main`)  
> **Prefix Gateway:** `/api/v1/orders/**`, `/api/v1/seller/orders/**`, `/api/v1/admin/orders/**`  
> **Tài liệu liên quan:** Giỏ hàng xem [cart.md](file:///d:/di_hoc/taca_ecommerce/docs/api/services/cart.md) (`cart-service`); Đặt hàng & Voucher xem [checkout.md](file:///d:/di_hoc/taca_ecommerce/docs/api/services/checkout.md) (`checkout-service`).

---

## 1. State Machine & Quy Ước Bắt Buộc

- **7 `OrderStatus`:** `PENDING_INVENTORY` → `PENDING_PAYMENT` → `CONFIRMED` → `PROCESSING` → `SHIPPED` → `DELIVERED` | `CANCELLED`.
- **Optimistic Locking (`version`):**
  - Đơn hàng mới tạo bắt đầu ở **`version = 0`** (FE tuyệt đối không clamp `0` thành `1`).
  - `GET /seller/orders` (danh sách summary) không trả `version`; trước khi gọi `PATCH /fulfill` hoặc `POST /cancel` trên đơn tóm tắt, Seller FE phải gọi `GET /seller/orders/{orderId}` để lấy `version` mới nhất.
- **Idempotency-Key:** Bắt buộc gửi trên các mutation hủy/xác nhận/bàn giao; giữ nguyên key khi retry lỗi mạng / `5xx`, tạo key mới khi đổi hành động hoặc sau `409 ORDER_VERSION_CONFLICT`.
- **Tuyến nội bộ:** `/api/v1/internal/orders/**` và `/api/v1/internal/ops/outbox/**` là internal-only — FE tuyệt đối không gọi.

---

## 2. Endpoints Người Mua (Buyer)

| Method | Endpoint | Ghi chú Contract |
| :--- | :--- | :--- |
| `GET` | `/api/v1/orders` | Query: `status?`, `page` (>= 1), `size` (1..100). Trả danh sách đơn + `meta` phân trang. |
| `GET` | `/api/v1/orders/{orderId}` | Trả chi tiết đơn gồm `version`, `items[]`, `amounts`, `payment`, `address_snapshot`, `applied_vouchers[]`. |
| `GET` | `/api/v1/orders/{orderId}/status` | Trả trạng thái hiện tại + `timeline[]` các mốc chuyển trạng thái. |
| `PATCH` | `/api/v1/orders/{orderId}/cancel` | Header `Idempotency-Key`; Body strict `{ version, reason }`. Hủy được ở `PENDING_INVENTORY`, `PENDING_PAYMENT`, `CONFIRMED`, `PROCESSING` (theo `OrderCancellationService`). |
| `GET` | `/api/v1/orders/{orderId}/invoice` | Thông tin hóa đơn điện tử. Nếu chưa phát hành trả `409 ORDER_INVOICE_NOT_READY`. |
| `GET` | `/api/v1/orders/{orderId}/invoice/pdf` | Trả file PDF (`Blob`, `application/pdf`). Chưa phát hành trả `404/409 ORDER_INVOICE_NOT_READY`. |

---

## 3. Endpoints Người Bán (Seller)

| Method | Endpoint | Ghi chú Contract |
| :--- | :--- | :--- |
| `GET` | `/api/v1/seller/orders` | Query: `status?`, `page`, `size` (1..100). Trả summary (không có `version`). |
| `GET` | `/api/v1/seller/orders/{orderId}` | Trả chi tiết đơn kèm `version` thật, `items[]`, `amounts`, `buyer_name_masked`, `address_snapshot`. |
| `GET` | `/api/v1/seller/orders/{orderId}/invoice` | Xem thông tin hóa đơn đơn hàng của shop. |
| `GET` | `/api/v1/seller/orders/{orderId}/shipment/carriers` | Lấy danh sách hãng vận chuyển khả dụng + báo giá. Nếu shop thiếu kho lấy hàng trả `409 ORDER_STATE_INVALID` với `details.reason = "SHOP_WAREHOUSE_MISSING"`. |
| `PATCH` | `/api/v1/seller/orders/{orderId}/fulfill` | Header `Idempotency-Key`; Body `{ action: "ACCEPT"|"SHIP", version, carrier? }`. Khi tạo vận đơn chậm, BE trả **`HTTP 202`** (`PENDING_RECONCILIATION`). |
| `POST` | `/api/v1/seller/orders/bulk-accept` | Header `Idempotency-Key`; Body `{ order_ids: [...] }`. Trả `succeeded[]`, `failed[]` và `meta.succeeded_count` / `meta.failed_count`. |
| `POST` | `/api/v1/seller/orders/{orderId}/cancel` | Header `Idempotency-Key`; Body `{ version, reason }`. Hủy đơn ở trạng thái cho phép (`CONFIRMED` / `PROCESSING`). |
| `GET` | `/api/v1/seller/orders/export` | Query: `status?`, `from?`, `to?` (ISO-8601 UTC), `format` (`csv` | `xlsx`). Giới hạn tối đa 10.000 dòng (`ORDER_EXPORT_TOO_LARGE`). |

---

## 4. Endpoints Quản Trị (Admin Phase 3B)

- **RBAC (`AdminOrderReadController`):** `SUPER_ADMIN`, `FINANCE_OPS`, `SUPPORT_VIEWER` *(không mở cho role `ADMIN` chung)*.
- `GET /api/v1/admin/orders`: Query `status?`, `shop_id?`, `buyer_user_id?`, `from?`, `to?` (ISO-8601 UTC), `page`, `size` (1..100).
- `GET /api/v1/admin/orders/{orderId}`: Chi tiết đầy đủ đơn hàng (chỉ đọc) gồm `amounts`, `applied_vouchers`, `address_snapshot`, `timeline`.

---

## 5. Mã Lỗi Chuẩn (`OrderErrorCode`)

| HTTP | Code | Ghi chú xử lý FE |
| :--- | :--- | :--- |
| `400` | `ORDER_INVALID_INPUT` | Sai query/body (ví dụ `size > 100`, thiếu `reason`) |
| `401` | `ORDER_UNAUTHENTICATED` | Hết phiên đăng nhập |
| `403` | `ORDER_FORBIDDEN` | Sai phạm vi chủ đơn / shop / vai trò Admin |
| `404` | `ORDER_NOT_FOUND` | Không tìm thấy đơn hàng |
| `409` | `ORDER_VERSION_CONFLICT` | Tải lại đơn lấy `version` mới và sinh `Idempotency-Key` mới |
| `409` | `ORDER_IDEMPOTENCY_CONFLICT` | Xung đột khóa giao dịch với payload khác |
| `409` | `ORDER_CANCEL_NOT_ALLOWED` | Trạng thái đơn không cho phép hủy |
| `409` | `ORDER_STATE_INVALID` | Kiểm tra `details.reason === "SHOP_WAREHOUSE_MISSING"` để hiển thị hướng dẫn cấu hình kho |
| `404/409` | `ORDER_INVOICE_NOT_READY` | Hóa đơn điện tử chưa phát hành |
| `400/422` | `ORDER_EXPORT_TOO_LARGE` | Vượt quá 10.000 đơn khi xuất báo cáo |
| `503` | `ORDER_DEPENDENCY_UNAVAILABLE` | Dịch vụ vận chuyển/lưu trữ tạm gián đoạn |
| `500` | `ORDER_INTERNAL_ERROR` | Lỗi nội bộ |
