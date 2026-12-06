# 09 — Báo cáo triển khai chỉnh sửa Frontend (Implementation Report)

> **Branch:** `develop` (chưa commit/push)  
> **Phạm vi sửa đổi:** `@taca/seller`, `@taca/admin`, `@taca/buyer`, `docs/api/services/inventory.md`, `tests/inventory.unit.test.mjs`, `reports/inventory-service-audit/*`

---

## 1. Danh sách file đã chỉnh sửa / bổ sung trên Frontend

| File | Loại thay đổi | Tóm tắt kỹ thuật |
|---|---|---|
| `apps/seller/src/features/inventory/services/seller-inventory.api.js` | **Sửa** | Fix bug unwrap mất `meta` ở `getSellerInventory` → trả chuẩn `{ data, meta }`. Whitelist query params (`sku_id`, `product_id`, `status: ACTIVE\|DISABLED\|ARCHIVED`, `page`, `size`), bỏ `search`/`low_stock` không có trên BE. Bổ sung `normalizeInventoryError` map 14 `ErrorCode`, validation `delta_available != 0`, `reason` non-blank <= 255, `version >= 1`, `qty <= 999_999_999`, và giả lập idempotency/optimistic lock chuẩn ở Mock mode. |
| `apps/seller/src/features/inventory/pages/InventoryPage.jsx` | **Sửa** | Đổi tabs thành `ALL`, `ACTIVE`, `DISABLED`, `ARCHIVED` đúng `InventoryItemStatus`. Bỏ `res.metrics` và `product_name`/`sku_label` giả lập; dùng `meta.total` và số liệu thực trang hiện tại; hiển thị `seller_sku`, `sku_id`, `product_id`. Dùng `Boolean(item.low_stock)` từ BE thay cho `<= 5`. Bổ sung lọc server `sku_id`/`product_id` (UUID), lọc nhanh `seller_sku` cục bộ trên trang, phân trang `page`/`size`/`total_pages`, `AbortController`, disable adjust khi `status !== 'ACTIVE'`, xử lý đủ 4 trạng thái Loading/Error/Empty/Success. |
| `apps/seller/src/features/inventory/components/StockAdjustModal.jsx` | **Sửa** | Cho phép đặt `min="0"` ở mode `set` (`Đặt số mới (=)`), kiểm tra `delta_available != 0`, `0 <= finalAvailable <= 999_999_999`, `reason <= 255`, không fallback sai `version`. Giữ nguyên `Idempotency-Key` qua cùng lần retry nếu mạng lỗi và tái tạo khi input thay đổi. Bổ sung nút tải lại tồn kho khi gặp `INVENTORY_CONCURRENCY_CONFLICT`. |
| `apps/admin/src/services/admin-inventory.api.js` | **Tạo mới** | Service gọi `GET /api/v1/admin/inventory/reconciliation` với header `X-MFA-Step-Up`, whitelist `sku_id`, `shop_id`, `from`, `to`, `status` (`MATCHED\|MISMATCH`), `page`, `size`, kiểm tra `from <= to`, map `ErrorCode` & hỗ trợ Mock mode chuẩn `ReconciliationItemResponse`. |
| `apps/admin/src/features/inventory/pages/AdminInventoryReconciliationPage.jsx` | **Tạo mới** | Màn hình Admin đối soát tồn kho **chỉ đọc** (Read-Only) có cổng xác thực 2FA `StepUpMfaModal`, summary KPI, bộ lọc UUID/status/time-range, bảng hiển thị `balance`, `movement_sum`, `active_reservations`, `difference`, `reconciliation_status`, `as_of`, phân trang và xử lý đủ 4 trạng thái. |
| `apps/admin/src/components/layout/AdminSidebar.jsx`, `AdminLayout.jsx`, `apps/admin/src/app/App.jsx` | **Sửa** | Thêm mục `Inventory Recon` (icon `Boxes` của `lucide-react`), tiêu đề header và route `/admin/inventory`. |
| `apps/buyer/src/features/products/components/ProductPurchase.jsx` | **Sửa** | Xóa fallback `?? 38` khi thiếu `stock_display` (trả về `UNKNOWN`: `"Đang cập nhật tồn kho"` thay vì bịa 38 sản phẩm); sửa check `stockInfo.qty != null` khi `LOW_STOCK`. |
| `apps/buyer/src/features/checkout/pages/CheckoutPage.jsx` | **Sửa** | Map tường minh lỗi tồn kho `CHECKOUT_STOCK_UNAVAILABLE`, `INVENTORY_STOCK_INSUFFICIENT`, `INVENTORY_SKU_DISABLED`, `INVENTORY_SKU_NOT_FOUND`. |
| `apps/seller/src/features/products/components/editor/steps/BasicInfoStep.jsx`, `SkuMatrixStep.jsx` | **Sửa nhẹ** | Bổ sung ghi chú hướng dẫn tồn kho thực tế được đồng bộ và điều chỉnh tại mục Quản lý kho hàng (`/seller/inventory`), giữ nguyên cấu trúc Product Catalog. |
| `docs/api/services/inventory.md` | **Sửa** | Cập nhật tài liệu FE nội bộ khớp 100% endpoint & schema của `inventory-services`. |
| `tests/inventory.unit.test.mjs` | **Tạo mới** | Bộ 8 unit/contract test tự động kiểm tra Seller Query Builder, Live Envelope Unwrap, PATCH Adjust + Idempotency, Client Validation, Mock Optimistic Lock/Underflow/Overflow/Disabled, Error Mapping và Admin Reconciliation + MFA Step-Up. |
