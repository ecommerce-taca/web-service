# 05 — Ma trận đối chiếu API Contract (API Contract Matrix)

> **Chuẩn đối chiếu:** `inventory-services` (`develop@1e6ee21`) & `ecommerce-taca/docs/inventory-docs` (`main@ff3f1db`) vs `web-service` (`develop@340ca8e`)

---

## 1. Bảng tổng hợp Endpoint Inventory Service

| STT | Method | Backend Path | Gateway Path | Quyền / Auth | Trạng thái BE | Trạng thái FE trước sửa | Hành động trên FE |
|---:|---|---|---|---|---|---|---|
| 1 | `GET` | `/seller/inventory` | `/api/v1/seller/inventory` | `SELLER`, `SELLER_STAFF` + `X-User-Shop-Scope` | ✅ Implemented | ❌ **Hỏng unwrap & sai query params** (`search`, `low_stock`, mất `meta`, đọc field `metrics`/`product_name`/`sku_label`) | Sửa `seller-inventory.api.js`, `InventoryPage.jsx` khớp 100% contract |
| 2 | `PATCH` | `/seller/inventory/{skuId}/adjust` | `/api/v1/seller/inventory/{skuId}/adjust` | `SELLER`, `SELLER_STAFF` + `X-User-Shop-Scope` + `Idempotency-Key` | ✅ Implemented | ⚠️ **Thiếu validation, không cho `set=0`, thiếu ErrorCode map** | Sửa `seller-inventory.api.js`, `StockAdjustModal.jsx` |
| 3 | `GET` | `/admin/inventory/reconciliation` | `/api/v1/admin/inventory/reconciliation` | `ADMIN` \| `SUPER_ADMIN` + `X-MFA-Step-Up: true` + `inventory.reconciliation.read` | ✅ Implemented | ❌ **Thiếu hoàn toàn** trong `apps/admin` | Bổ sung `admin-inventory.api.js`, trang `AdminInventoryReconciliationPage.jsx`, route `/admin/inventory`, sidebar + 2FA Step-Up |
| 4 | `GET` | `/internal/inventory/availability` | Không expose (Internal only) | `X-Internal-Service-Token` | ✅ Implemented | Không gọi (đúng) | Giữ nguyên (FE không được phép gọi) |
| 5 | `POST` | `/internal/inventory/reservations` | Không expose (Internal only) | `X-Internal-Service-Token` + `Idempotency-Key` | ✅ Implemented | Không gọi (đúng) | Giữ nguyên |
| 6 | `POST` | `/internal/inventory/reservations/{id}/commit` | Không expose (Internal only) | `X-Internal-Service-Token` | ✅ Implemented | Không gọi (đúng) | Giữ nguyên |
| 7 | `POST` | `/internal/inventory/reservations/{id}/release` | Không expose (Internal only) | `X-Internal-Service-Token` | ✅ Implemented | Không gọi (đúng) | Giữ nguyên |
| 8 | `GET` | `/health/live`, `/health/ready` | Internal / Ops | Ops | ✅ Implemented | Không gọi | Giữ nguyên |

---

## 2. Chi tiết đối chiếu Request / Response / Field Mapping

### 2.1 `GET /seller/inventory`

| Thành phần | Backend Contract (`inventory-services`) | FE Hiện Tại | Sai lệch cần sửa |
|---|---|---|---|
| **Query Params** | `sku_id` (UUID?), `product_id` (UUID?), `status` (`ACTIVE\|DISABLED\|ARCHIVED`?), `page` (>=1), `size` (1..100) | `status`, `search`, `low_stock`, `page`, `size` | ❌ Gửi `search` & `low_stock` không tồn tại trên BE; thiếu `sku_id`, `product_id`; tab thiếu `DISABLED`, `ARCHIVED` |
| **Response Envelope** | `{ data: SellerInventoryItemResponse[], meta: { request_id, page, size, total, total_pages } }` | `res?.data \|\| res` bóc mất tầng `{ data, meta }` | ❌ **P0 Bug**: làm `res.data` thành array, page đọc `res?.data` ra `undefined` → `[]` |
| **Response `metrics`** | **Không tồn tại** | Đọc `res?.metrics?.total_skus`, `total_available`, `total_reserved`, `low_stock_count` | ❌ Bỏ phụ thuộc `res.metrics` không có thật; dùng `meta.total` và số liệu từ items thực tế |
| **Item Fields** | `sku_id`, `product_id`, `seller_sku`, `available_qty`, `reserved_qty`, `status`, `low_stock`, `version`, `updated_at` | Đọc thêm `item.product_name`, `item.sku_label` | ❌ Không hiển thị dữ liệu giả định; hiển thị `seller_sku`, `sku_id`, `product_id` |
| **`low_stock` rule** | Server tính sẵn boolean (`available_qty <= ${inventory.low-stock-threshold:5}`) | Hardcode `item.available_qty <= 5` | ⚠️ Dùng `Boolean(item.low_stock)` từ server làm chuẩn |

### 2.2 `PATCH /seller/inventory/{skuId}/adjust`

| Thành phần | Backend Contract (`inventory-services`) | FE Hiện Tại | Sai lệch cần sửa |
|---|---|---|---|
| **Headers** | `Idempotency-Key` (bắt buộc) | Gửi `Idempotency-Key` random mới mỗi lần click | ⚠️ Giữ cùng key cho cùng thao tác retry hoặc sinh key chuẩn `seller-adj-${uuid}` |
| **Body** | `{ delta_available: Long (!=0), reason: String (non-blank <=255), version: Long (>=1) }` | `{ delta_available, reason, version: item.version \|\| 1 }` | ⚠️ Kiểm tra `delta_available !== 0`, `0 <= newAvailable <= 999999999`, `reason <= 255`, không fallback sai `version`, cho phép set `0` (`min="0"`) |
| **Pre-check State** | SKU `status !== 'ACTIVE'` trả `409 INVENTORY_SKU_DISABLED` | Vẫn cho bấm nút mở modal khi `DISABLED`/`ARCHIVED` | ⚠️ Disable nút adjust + hiển thị lý do rõ ràng nếu `status !== 'ACTIVE'` |
| **Response `200`** | `{ data: { sku_id, available_qty, reserved_qty, version }, meta: { request_id } }` | Trả `res?.data \|\| res` | Chuẩn hóa trả `{ data, meta }` đồng nhất |

### 2.3 `GET /admin/inventory/reconciliation`

| Thành phần | Backend Contract (`inventory-services`) | FE Hiện Tại | Sai lệch cần sửa |
|---|---|---|---|
| **Endpoint & Method** | `GET /api/v1/admin/inventory/reconciliation` | Chưa có | ❌ Cần bổ sung đầy đủ API service & UI |
| **Headers** | `X-MFA-Step-Up: <stepUpToken>` (Gateway check → `true`) | Chưa có | ❌ Cần tích hợp `StepUpMfaModal` |
| **Query Params** | `sku_id?` (UUID), `shop_id?` (UUID), `from?` (ISO-8601), `to?` (ISO-8601), `status?` (`MATCHED\|MISMATCH`), `page` (>=1), `size` (1..100) | Chưa có | ❌ Cần hỗ trợ đầy đủ 7 param đúng tên & format |
| **Response Item** | `{ sku_id, shop_id, balance: { available_qty, reserved_qty }, movement_sum: { delta_available, delta_reserved }, active_reservations, difference, reconciliation_status, as_of }` | Chưa có | ❌ Render chính xác 100% cấu trúc lồng `balance.*`, `movement_sum.*`, `active_reservations`, `difference`, `reconciliation_status`, `as_of` |

---

## 3. Các Endpoint trong FE cũ (`docs/api/services/inventory.md`) KHÔNG tồn tại trên BE

- `PUT /seller/inventory/{skuId}` (`{ newQuantity, reason }`) → **KHÔNG TỒN TẠI** (BE dùng `PATCH /seller/inventory/{skuId}/adjust` với `{ delta_available, reason, version }`).
- `GET /admin/inventory` → **KHÔNG TỒN TẠI** (BE dùng `GET /admin/inventory/reconciliation` và chỉ đọc).
