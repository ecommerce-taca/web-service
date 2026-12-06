# 11 — Báo cáo kiểm thử liên dịch vụ (Cross-Service Test Report)

---

## 1. Luồng tích hợp chéo giữa các Service & Kết quả kiểm tra trên FE

| STT | Luồng liên dịch vụ | Thành phần tham gia | Kiểm tra trên FE | Kết quả |
|---:|---|---|---|---|
| 1 | **Product Catalog → Inventory Sync (`product.events.v1` / `inventory.events.v1`)** | `ProductEditorModal.jsx`, `ProductsPage.jsx` ↔ `InventoryPage.jsx` | Xác nhận `ProductEditorModal` không gửi field stock lên `Product-Catalog-Service`; bổ sung ghi chú hướng dẫn Seller sang `/seller/inventory` để quản lý tồn kho thực tế sau khi SKU được đồng bộ | ✅ Đạt (không phá vỡ contract `PUT /seller/products/{id}/skus`) |
| 2 | **Inventory → Product Catalog Display (`stock_display`)** | `ProductPurchase.jsx`, `ProductCard.jsx`, `ProductDetailModal.jsx` (Admin) | Loại bỏ fallback giả lập `?? 38` ở `ProductPurchase.jsx`; hiển thị trung thực `OUT_OF_STOCK` / `LOW_STOCK` / `IN_STOCK` / `UNKNOWN` | ✅ Đạt |
| 3 | **Cart Service → Internal Availability Check** | `CartPage.jsx`, `cart.api.js`, `CartProvider.jsx` | Kiểm tra `available` & `availability_status` (`AVAILABLE`, `OUT_OF_STOCK`, `PRODUCT_UNAVAILABLE`, `STALE`, `UNKNOWN`); chặn chọn thanh toán item không khả dụng | ✅ Giữ nguyên, hoạt động khớp `cart-docs` |
| 4 | **Checkout & Order → Atomic Reservation & Error Mapping** | `CheckoutPage.jsx` ↔ `checkout-service` / `order-service` | Bổ sung ánh xạ lỗi `CHECKOUT_STOCK_UNAVAILABLE`, `INVENTORY_STOCK_INSUFFICIENT`, `INVENTORY_SKU_DISABLED`, `INVENTORY_SKU_NOT_FOUND` tại `CheckoutPage.jsx` | ✅ Đạt |
| 5 | **Admin Auth 2FA Step-Up → Inventory Reconciliation** | `StepUpMfaModal.jsx` ↔ `AdminInventoryReconciliationPage.jsx` ↔ `admin-inventory.api.js` | Kiểm tra chặn truy vấn nếu thiếu `stepUpToken`, gắn header `X-MFA-Step-Up`, tự động reset token và yêu cầu xác thực lại khi nhận HTTP `403`/`428` | ✅ Đạt (đã verify bằng unit/contract test) |

---

## 2. Giới hạn môi trường kiểm thử
- Không có kết nối trực tiếp tới live Kubernetes / Docker backend cluster trong sandbox; toàn bộ kiểm thử API live được xác minh bằng đối chiếu source code BE (`inventory-services@1e6ee21`), integration tests của BE (`SellerInventoryIntegrationTest`, `AdminReconciliationIntegrationTest`), và unit/contract test phía FE giả lập response envelope thật của Axios (`tests/inventory.unit.test.mjs`).
