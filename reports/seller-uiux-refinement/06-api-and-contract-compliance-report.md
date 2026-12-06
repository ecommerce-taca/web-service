# 06 — Báo cáo tuân thủ API & Data Contract (API & Contract Compliance Report)

## 1. Hợp đồng đã giữ nguyên và bảo vệ
1. **User Auth & Shop (`seller-shop.api.js`):**
   - Giữ nguyên cấu trúc payload của `UpdateSellerShopRequest`, `UpdateSellerWarehouseRequest`, `UpdateSellerBankRequest` (bảo toàn 5 trường bắt buộc: `bank_code`, `bank_name`, `account_name`, `account_number`, `confirm_account_name`).
   - Giữ luồng upload KYC 2 bước presign -> PUT binary (kèm SHA-256) -> complete.
2. **Product Catalog (`seller-product.api.js`, `ProductEditorModal.jsx`):**
   - Giữ nguyên DTO tạo/cập nhật SPU (`title`, `slug`, `brand`, `description`, `price_summary`), gán danh mục (`PUT /seller/products/:id/categories`), `replaceSkus` (`PUT /seller/products/:id/skus`) và `publishProduct`/`unpublishProduct`/`archiveProduct`.
   - Khớp danh sách tham số `findSellerProducts` (`page`, `size`, `status`, `q`, `sort`) và `ExportProductsDto` (`status`, `q`, `format`).
   - Bảo toàn cơ chế CAS `version` liên hoàn giữa `updateProduct` -> `assignCategories` -> `replaceSkus` -> `publishProduct`.
3. **Inventory (`seller-inventory.api.js`):**
   - Giữ nguyên `buildSellerInventoryQuery` (chỉ gửi `sku_id`, `product_id`, `status`, `page`, `size`).
   - Giữ nguyên `PATCH /seller/inventory/{skuId}/adjust` với header `Idempotency-Key` và body `{ delta_available, reason, version }`.
4. **Orders & Shipment (`seller-order.api.js`):**
   - Bảo toàn 100% endpoint `/seller/orders`, `/seller/orders/{id}`, `/seller/orders/{id}/fulfill`, `/seller/orders/bulk-accept` (kèm `Idempotency-Key`), `/seller/orders/{id}/shipment/carriers`, `/seller/orders/export`, `/seller/orders/{id}/cancel` (kèm `Idempotency-Key`).
   - Mở rộng lớp chuẩn hóa response trong `getSellerOrders` để tương thích đồng thời `{ items, metrics }` và `{ data: { items }, meta }`.
5. **Payment & Wallet (`seller-finance.api.js`):**
   - Bảo toàn `GET /seller/wallet`, `GET /seller/revenue` (`from`, `to`, `granularity`), `GET /seller/wallet/ledger` (`page`, `size`, `from`, `to`, `type`), cơ chế gating 404 tại `POST/GET /seller/payouts` và fallback CSV cho `GET /seller/revenue/export`.

## 2. Ghi nhận chênh lệch / Giới hạn Backend không tự suy diễn FE
- `rating-comment-service` (`ReplyService`) chưa triển khai phạm vi shop -> giữ nguyên không thêm tab quản lý đánh giá giả trong Seller Portal.
- `payment-wallet-service` chưa triển khai `/seller/payouts` và `/seller/revenue/export` -> giữ nguyên policy T+2 và CSV fallback hiện có.
- `order-commerce-service` trên GitHub chỉ có `README.md` -> không thay đổi contract đầu vào của order/voucher API.
