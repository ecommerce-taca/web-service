# 06 — Kiểm tra tuân thủ tài liệu (Documentation Compliance)

> **So sánh 3 nguồn:** Official Docs (`ecommerce-taca/docs`) · Actual BE Code (`inventory-services`) · FE Repo (`web-service` code + local `docs/api/services/inventory.md`)

---

## 1. Bảng đối chiếu tài liệu vs Code thực tế

| Tài liệu | Phiên bản / Cập nhật | Nội dung | Backend tương ứng (`inventory-services@1e6ee21`) | FE tương ứng (`web-service@340ca8e`) | Trạng thái |
|---|---|---|---|---|---|
| `ecommerce-taca/docs` → `inventory-docs/docs/api/inventory.md` | `main@ff3f1db` (cập nhật header `2026-10-31`) | Đặc tả 9 endpoint, `ApiResponse`, pagination, 14 mã lỗi | Code đã triển khai **đầy đủ** 9 endpoint + `ErrorCode.INVENTORY_ADJUSTMENT_INVALID` (HTTP `400`), nhưng header doc vẫn ghi `⏳ Chưa triển khai nghiệp vụ` và lỗi `INVENTORY_ADJUSTMENT_INVALID` ghi `⏳` | FE Seller mới gọi 2/3 endpoint public/protected; FE Admin thiếu endpoint #7 (`/admin/inventory/reconciliation`) | **Docs lạc hậu phần trạng thái triển khai; Code BE & phần schema doc khớp nhau** |
| `ecommerce-taca/docs` → `inventory-docs/docs/db/inventory.md` | `main@ff3f1db` | Thiết kế bảng `inventory_items`, `stock_reservations`, `stock_movements`, `idempotency_keys`, `outbox_events`, `inventory_audits` | Liquibase `db/changelog/changes/000..008` đã tạo đủ bảng thực tế (`seller_sku` còn được thêm vào `inventory_items`) | Không truy cập DB trực tiếp | **Backend đã vượt tiến độ so với ghi chú `⏳` trong doc** |
| `ecommerce-taca/docs` → `api-gateway-docs/docs/lld/api-gateway.md` | `main@ff3f1db` | Route `/api/v1/seller/inventory/**`, `/api/v1/admin/inventory/**` với `strip_path = false`; 2FA check qua `X-MFA-Step-Up` | `SellerInventoryController` map `/seller/inventory`, `AdminInventoryController` map `/admin/inventory/reconciliation` (KHÔNG có prefix `/api/v1` và chưa có `server.servlet.context-path`) | `apiClient` gọi `/api/v1/seller/inventory`, `/api/v1/admin/inventory/reconciliation` (khớp `api-gateway.md`) | **Lệch 3 bên giữa Gateway spec (`strip_path=false`) và `inventory-services` (thiếu `/api/v1`)** |
| `ecommerce-taca/docs` → `product-catalog-docs/docs/api/product-catalog.md` | `main@ff3f1db` | `stock_display: { status, available_qty_snapshot?, as_of }`; Product không trừ stock | `OutboxPublisher` phát `inventory.stock_snapshot.updated` | `ProductPurchase.jsx:93` có fallback `?? 38` sai spec khi thiếu `stock_display`; `ProductEditorModal.jsx` giữ input `stock` không gửi BE | **FE vi phạm spec projection (`?? 38`)** |
| Local FE `docs/api/services/inventory.md` | File nội bộ FE | Mô tả `GET /seller/inventory`, `PUT /seller/inventory/{skuId}` (`{ newQuantity, reason }`), `GET /admin/inventory`, field `availableQuantity`, `reservedQuantity`, `lowStockThreshold` | **Hoàn toàn sai lệch** so với `inventory-services` (dùng snake_case, `PATCH .../adjust` + `delta_available`, `version`, `Idempotency-Key`, `GET /admin/inventory/reconciliation`) | `seller-inventory.api.js` đã chuyển 1 phần sang `PATCH .../adjust` nhưng `InventoryPage` và local doc chưa đồng bộ | **Cần cập nhật lại `docs/api/services/inventory.md` theo BE & Docs chính thức** |

---

## 2. Tổng hợp các điểm không đồng nhất

1. **Tài liệu chính thức có nhưng Backend chưa triển khai:** Không có ở tầng REST API (toàn bộ 9 endpoint đều đã triển khai trong `inventory-services`). Chỉ còn câu hỏi mở trong doc chưa chốt nghiệp vụ: multi-warehouse (v1 không hỗ trợ), cycle-count / nhập mục tiêu tuyệt đối trực tiếp trên BE.
2. **Backend đã triển khai nhưng Tài liệu chính thức chưa cập nhật trạng thái:**
   - Header của `inventory-docs/docs/api/inventory.md`, `lld/inventory.md`, `db/inventory.md`, `test/inventory.md` vẫn ghi `⏳ Chưa triển khai nghiệp vụ` dù code SHA `1e6ee21` đã triển khai hoàn chỉnh + có integration tests (`SellerInventoryIntegrationTest`, `AdminReconciliationIntegrationTest`, v.v.).
   - `ErrorCode.INVENTORY_ADJUSTMENT_INVALID` đã có trong `ErrorCode.java` với status cố định `400 BAD_REQUEST` (khác doc ghi `⏳ Chưa có` / `400/409`).
   - `SellerInventoryItemResponse` trả về field `seller_sku` (chưa ghi trong schema bảng 3.1 của `db/inventory.md`, có trong `api/inventory.md` ví dụ JSON).
   - `BalanceService.adjustAvailable` ném `ErrorCode.INVENTORY_ADJUSTMENT_INVALID` (HTTP 400) khi `newAvailable < 0`, trong khi `AdjustmentService.adjust` kiểm tra `qtyAvailable + deltaAvailable < 0` trước và ném `INVENTORY_STOCK_INSUFFICIENT` (HTTP 409). FE cần handle cả hai mã lỗi này!
3. **FE có nhưng không được Tài liệu & Backend hỗ trợ:**
   - Tham số query `search`, `low_stock` trong `InventoryPage.jsx` -> `GET /seller/inventory`.
   - Object `res.metrics` (`total_skus`, `total_available`, `total_reserved`, `low_stock_count`).
   - Fields `item.product_name`, `item.sku_label` trong `InventoryPage.jsx`.
   - Ngưỡng hardcode `available_qty <= 5` trong `InventoryPage.jsx`.
   - Fallback số lượng `?? 38` trong `ProductPurchase.jsx` của Buyer.
   - Local doc `docs/api/services/inventory.md` mô tả `PUT /seller/inventory/{skuId}` và `GET /admin/inventory`.
4. **Docs & Backend có nhưng FE chưa triển khai:**
   - `GET /admin/inventory/reconciliation` với 2FA Step-Up (`apps/admin`).
   - Filter theo `sku_id`, `product_id` (UUID), filter `status` theo đúng `ACTIVE` / `DISABLED` / `ARCHIVED`, và phân trang `page`/`size` trên `InventoryPage.jsx`.
   - Cho phép đặt số lượng về `0` khi ở mode `"Đặt số lượng mới"` (`set`) trong `StockAdjustModal.jsx`.
