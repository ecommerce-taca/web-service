# 03 — Phân tích phụ thuộc liên dịch vụ (Service Dependency & Cross-Service Flow)

> **Phạm vi:** Ranh giới nghiệp vụ giữa `Inventory`, `API Gateway`, `Product Catalog`, `Search`, `Cart`, `Checkout`, `Order`, `Payment` và `Auth-User`.

---

## 1. Sơ đồ luồng dữ liệu chuẩn hệ thống

```text
[Product Catalog] ──Kafka (product.events.v1)──► [Inventory Service]
       ▲                                                │
       │                                    Kafka (inventory.stock_snapshot.updated)
       └────────────────────────────────────────────────┘ (Chỉ cập nhật stock_display để HIỂN THỊ)

[Cart Service] ────GET /internal/inventory/availability────► [Inventory Service] (Kiểm tra hiển thị, không reserve)
[Checkout Service] ─POST /internal/inventory/reservations──► [Inventory Service] (Reserve atomic theo từng đơn con, TTL 15m)
[Order Service] ────POST .../commit | .../release──────────► [Inventory Service] (Commit khi confirm/paid; Release khi huỷ)
[Order Service] ────Kafka (order.cancelled)────────────────► [Inventory Service] (Reconcile nhả kho backup)

[FE Seller] ──GET /api/v1/seller/inventory─────────────────► [API Gateway] ──► [Inventory Service]
[FE Seller] ──PATCH /api/v1/seller/inventory/{skuId}/adjust► [API Gateway] ──► [Inventory Service]
[FE Admin]  ──GET /api/v1/admin/inventory/reconciliation───► [API Gateway] ──(2FA Check)──► [Inventory Service]
```

---

## 2. Phân tích từng mối quan hệ phụ thuộc

### 2.1 Inventory ↔ API Gateway (`api-gateway-docs`)
- **Contract Gateway:** `api-gateway.md` định tuyến `/api/v1/seller/inventory/**` và `/api/v1/admin/inventory/**` tới upstream `inventory` với rule `strip_path = false` (chuyển nguyên `/api/v1/...` vào upstream). Các path `/internal/**` không được expose qua Gateway.
- **2FA Step-Up cho Admin:** Với route `/api/v1/admin/**`, client gửi token opaque từ `POST /api/v1/auth/2fa/verify` (purpose `STEP_UP`) trong header `X-MFA-Step-Up`. Gateway gọi `POST /api/v1/auth/2fa/step-up/check` tới `auth-user`; nếu hợp lệ `200 OK`, Gateway set `X-MFA-Step-Up: true` trước khi forward tới `inventory-services`.
- **Lệch cấu hình phát hiện được:** `api-gateway-docs` thiết kế `strip_path = false` (upstream nhận `/api/v1/...`), trong khi `inventory-services` đang map `@RequestMapping("/seller/inventory")` và `@RequestMapping("/admin/inventory/reconciliation")` **không có** tiền tố `/api/v1` (khác với `Product-Catalog-Service` đặt `GLOBAL_PREFIX=api/v1`, hay `shipment-service` đặt `/api/v1`). FE giữ nguyên gọi qua `/api/v1` (`apiClient`), và cần ghi nhận bug cấu hình này cho DevOps/BE xử lý ở Kong decK hoặc Spring `context-path` (xem Report 14).

### 2.2 Inventory ↔ Product Catalog (`Product-Catalog-Service`)
- **Ranh giới tuyệt đối:**
  - `Product-Catalog-Service` sở hữu thông tin SPU/SKU (tên, giá, ảnh, thuộc tính, trạng thái sản phẩm) và **KHÔNG** nhận/lưu số lượng tồn kho khi tạo/sửa SKU (`PUT /seller/products/{id}/skus`).
  - `Product-Catalog-Service` trả về `stock_display` (`{ status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'STALE' | 'UNKNOWN', available_qty_snapshot?, as_of }`) từ projection Kafka `inventory.stock_snapshot.updated`. Đây chỉ là **chỉ báo hiển thị**, không phải cam kết giữ hàng.
- **Tác động lên FE:**
  - Buyer (`ProductCard.jsx`, `ProductPurchase.jsx`) **không được** tự bịa số tồn kho fallback (ví dụ `?? 38` trong `ProductPurchase.jsx:93`) khi Catalog trả về thiếu/null `stock_display`.
  - Seller (`ProductEditorModal.jsx`) hiện có input `"Số lượng tồn kho"` ở Bước 1 & Bước 3 nhưng payload gửi lên Catalog BE (`PUT /seller/products/{id}/skus`) không gửi field này (`ProductEditorModal.jsx:517-535`). Seller cần hiểu rõ tồn kho thực được quản lý tại `InventoryPage` (`/seller/inventory`).

### 2.3 Inventory ↔ Cart & Checkout (`Cart Service`, `Checkout Service`, `Order Service`)
- **FE Buyer không gọi thẳng Inventory:** Theo chuẩn an toàn (`inventory-docs/docs/api/inventory.md`), không tồn tại public endpoint Inventory cho Buyer.
- **Cart:** `cart-service` tự gọi internal `GET /internal/inventory/availability` và trả về `available` + `availability_status` (`AVAILABLE | OUT_OF_STOCK | PRODUCT_UNAVAILABLE | STALE | UNKNOWN`) cho `CartPage.jsx` hiển thị.
- **Checkout:** Khi Buyer nhấn đặt hàng (`POST /checkout`), `checkout-service` reserve nguyên tử từng đơn con (`POST /internal/inventory/reservations`). Nếu hết hàng tại thời điểm đặt, Checkout trả lỗi `409` (`CHECKOUT_STOCK_UNAVAILABLE` / `INVENTORY_STOCK_INSUFFICIENT`). FE `CheckoutPage.jsx` cần hiển thị thông báo chính xác để người mua quay lại giỏ hàng cập nhật số lượng hoặc bỏ chọn sản phẩm hết hàng.

### 2.4 Inventory ↔ Auth-User (`user-auth-service`)
- **Seller scope:** Seller/Staff đăng nhập nhận JWT chứa `roles` (`SELLER` / `SELLER_STAFF`) và `shop_id` (Gateway inject `X-User-Shop-Scope`).
- **Admin scope:** Admin truy cập `/admin/inventory/reconciliation` cần JWT có `ADMIN` hoặc `SUPER_ADMIN`, permission `inventory.reconciliation.read`, và hoàn thành `StepUpMfaModal` (`X-MFA-Step-Up`).
