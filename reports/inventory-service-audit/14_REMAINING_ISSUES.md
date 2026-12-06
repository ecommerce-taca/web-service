# 14 — Các vấn đề tồn đọng & Khuyến nghị phía Backend / Hạ tầng (Remaining Issues)

> Các mục dưới đây là **lệch cấu hình hoặc giới hạn nằm ngoài mã nguồn Frontend** (thuộc `inventory-services`, `Product-Catalog-Service`, `api-gateway`, hoặc `ecommerce-taca/docs`), cần team Backend/DevOps xem xét theo nguyên tắc **không tự sửa Backend** trong đợt tích hợp này.

---

## 1. Lệch prefix `/api/v1` giữa `inventory-services` và API Gateway

- **Thực tế quan sát được:**
  - `api-gateway-docs/docs/lld/api-gateway.md` (§2.3) định tuyến `/api/v1/seller/inventory/**` và `/api/v1/admin/inventory/**` tới upstream `inventory` với rule `strip_path = false` (tức upstream nhận nguyên `/api/v1/seller/inventory` và `/api/v1/admin/inventory/reconciliation`).
  - Trong khi đó, `inventory-services/src/main/java/com/taca/inventory/adjustment/SellerInventoryController.java` khai báo `@RequestMapping("/seller/inventory")` và `AdminInventoryController.java` khai báo `@RequestMapping("/admin/inventory/reconciliation")`, đồng thời `application.yaml` **không cấu hình** `server.servlet.context-path: /api/v1`.
- **Tác động:** Khi Kong Gateway chạy thật với `strip_path = false`, request `/api/v1/seller/inventory` forward xuống `inventory-services` sẽ bị **404** trừ khi:
  - **(Khuyến nghị A - theo `CONTRACT-MATRIX.md` §4):** Bổ sung `server.servlet.context-path` hoặc prefix `/api/v1` trên business controllers của `inventory-services` (tách riêng `/health/*` không có prefix như Catalog/Shipment), **HOẶC**
  - **(Khuyến nghị B):** Cấu hình riêng `strip_path` hoặc rewrite prefix trên Kong Route cho service `inventory` (lưu ý vẫn phải giữ `/api/v1/...` ở lớp ngoài Gateway cho FE).

## 2. Chức năng tìm kiếm tên sản phẩm / SKU dạng text & lọc `low_stock` trên server

- `SellerInventoryController.listInventory` (`GET /seller/inventory`) hiện chỉ hỗ trợ lọc server-side theo `sku_id` (UUID), `product_id` (UUID), `status` (`ACTIVE|DISABLED|ARCHIVED`), `page`, `size`.
- Backend không trả về `product_name` / `sku_label`, cũng không hỗ trợ tìm kiếm substring theo `seller_sku` hay lọc `low_stock=true` trên DB. Hiện tại FE đã tách rõ lọc UUID (gọi BE) và lọc nhanh `seller_sku` / `low_stock` **trên trang hiện tại**. Nếu tương lai Seller có hàng trăm SKU cần lọc `low_stock=true` toàn shop hoặc search text theo tên SKU trên server, BE cần bổ sung query params tương ứng vào `SellerInventoryController` & `BalanceRepository`.

## 3. Khởi tạo tồn kho khi Seller mới tạo sản phẩm (`ProductEditorModal`)

- `Product-Catalog-Service` không nhận trường số lượng tồn kho trong `PUT /seller/products/{id}/skus`. `Inventory Service` tự động khởi tạo SKU từ Kafka (`product.events.v1`) với `qty_available = 0`.
- FE đã bổ sung ghi chú hướng dẫn trong modal tạo sản phẩm (`BasicInfoStep.jsx`, `SkuMatrixStep.jsx`). Nếu muốn UX liền mạch hơn sau này, cần có thiết kế nghiệp vụ rõ giữa Catalog & Inventory (hoặc CTA điều hướng thẳng sang `/seller/inventory?product_id={productId}` sau khi tạo SPU thành công).

## 4. Đồng bộ trạng thái tài liệu chính thức (`ecommerce-taca/docs`)

- Các file `inventory-docs/docs/api/inventory.md`, `lld/inventory.md`, `db/inventory.md`, `test/inventory.md` trong repo `ecommerce-taca/docs` vẫn để nhãn `⏳ Chưa triển khai nghiệp vụ` dù `inventory-services` (`1e6ee21`) đã triển khai đầy đủ controller, service, Liquibase tables, outbox, expiry job và integration tests.
- Cần cập nhật lại trạng thái `✅ Đã triển khai` và ghi rõ `INVENTORY_ADJUSTMENT_INVALID` đã có trong `ErrorCode.java` (`400 BAD_REQUEST`) vào `ecommerce-taca/docs`.

## 5. Giới hạn kiểm thử trực tiếp với Backend sống

- Trong workspace hiện tại chỉ chạy unit/contract tests (`tests/inventory.unit.test.mjs`), ESLint và Vite production build; chưa chạy kiểm thử end-to-end (E2E) nối trực tiếp tới cụm Docker/K8s chạy `kong` + `inventory-services` + `user-auth-service` + `product-catalog`. Khi deploy staging có Gateway + Inventory BE, cần verify lại checklist `AdminInventoryReconciliationPage` (`X-MFA-Step-Up` + permission `inventory.reconciliation.read`) và `InventoryPage` live.
