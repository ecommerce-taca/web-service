# 08 — Báo cáo loại bỏ & làm sạch chức năng dư thừa (Removed & Cleaned Functions Report)

> **Nguyên tắc:** Không xóa shared components hay tính năng thuộc các service khác (`Product Catalog`, `Payment`, `Order`, `Cart`, `Shipment`). Chỉ loại bỏ / thay thế những logic, field, param hoặc giá trị giả lập **thuộc Inventory nhưng sai lệch hoặc không được Backend / Docs hỗ trợ**.

---

## 1. Các thành phần / logic dư thừa hoặc tự suy diễn đã được xử lý

| STT | Vị trí file | Thành phần bị loại bỏ / sửa | Lý do (Theo BE & Docs) | Giải pháp thay thế |
|---:|---|---|---|---|
| 1 | `apps/seller/src/features/inventory/services/seller-inventory.api.js` | Gửi `search` và `low_stock` trong query params lên `GET /seller/inventory`; return `res?.data \|\| res` | `SellerInventoryController.listInventory` chỉ nhận `sku_id`, `product_id`, `status`, `page`, `size`; `apiClient` đã unwrap `response.data` nên `.data` lần nữa làm mất `meta` | Whitelist query params (`sku_id`, `product_id`, `status`, `page`, `size`) và trả nguyên chuẩn `{ data, meta }` |
| 2 | `apps/seller/src/features/inventory/pages/InventoryPage.jsx` | Đọc `res?.metrics` (`total_skus`, `total_available`, `total_reserved`, `low_stock_count`) | `GET /seller/inventory` không trả về `metrics`, chỉ trả `{ data, meta }` | Tính các thẻ KPI trên trang hiện tại + `meta.total` cho tổng SKU toàn shop; nhãn ghi rõ phạm vi trang hiện tại |
| 3 | `apps/seller/src/features/inventory/pages/InventoryPage.jsx` | Hiển thị `item.product_name` và `item.sku_label` | `SellerInventoryItemResponse` chỉ có `sku_id`, `product_id`, `seller_sku`, `available_qty`, `reserved_qty`, `status`, `low_stock`, `version`, `updated_at` | Hiển thị `seller_sku`, `sku_id`, `product_id` chính xác; hỗ trợ tìm kiếm nhanh cục bộ trong trang hiện tại + lọc UUID `sku_id`/`product_id` chuẩn BE |
| 4 | `apps/seller/src/features/inventory/pages/InventoryPage.jsx` | Hardcode ngưỡng `item.available_qty <= 5` & text `(≤5)` | Ngưỡng low-stock nằm ở config server (`inventory.low-stock-threshold`) và BE trả boolean `low_stock` | Dựa hoàn toàn vào `Boolean(item.low_stock)` từ Backend (vẫn hiển thị badge Hết hàng nếu `available_qty === 0`) |
| 5 | `apps/seller/src/features/inventory/components/StockAdjustModal.jsx` | Ràng buộc `min="1"` ở chế độ `set` và fallback `version: item.version \|\| 1` | BE cho phép `available_qty >= 0` (`BalanceService.QTY_MIN = 0`); fallback `version \|\| 1` gây ẩn lỗi thiếu version hoặc sai version | Cho phép `min="0"` ở mode `set`, kiểm tra `Number.isFinite(Number(item.version)) && Number(item.version) >= 1` |
| 6 | `apps/buyer/src/features/products/components/ProductPurchase.jsx` | Fallback giả lập tồn kho `?? 38` (dòng 93) | `Product-Catalog-Service` trả `stock_display` hoặc không có; tự bịa `38` vi phạm quy tắc không mock/giả lập tồn kho | Bỏ `?? 38`, truyền `activeSku?.stock_display ?? product.stock_display` để `toStockInfo()` trả về `{ status: 'UNKNOWN', qty: null }` ("Đang cập nhật tồn kho") |
| 7 | `docs/api/services/inventory.md` | Spec cũ không tồn tại: `PUT /seller/inventory/{skuId}`, `{ newQuantity, reason }`, `GET /admin/inventory`, camelCase fields | Không có trong `inventory-services` và mâu thuẫn với `inventory-docs` | Cập nhật toàn bộ file local `docs/api/services/inventory.md` khớp 100% BE thực tế |

---

## 2. Các thành phần thuộc service khác ĐƯỢC GIỮ NGUYÊN (Không xóa nhầm)

- `apps/admin/src/features/finance/pages/AdminFinancePage.jsx` & `admin-finance.api.js`: Chức năng `GET /admin/payments/reconciliation` thuộc `payment-wallet-service`, giữ nguyên 100%.
- `apps/seller/src/features/products/pages/ProductsPage.jsx` & `ProductEditorModal.jsx`: Các trường `stock_display` hiển thị là projection của `Product-Catalog-Service`; chỉ bổ sung ghi chú hướng dẫn rõ rằng tồn kho thực được quản lý tại `/seller/inventory`, không xóa UI của Product Catalog.
- `apps/buyer/src/features/cart/*` (`CartPage.jsx`, `cart.api.js`, `CartProvider.jsx`): Luồng `availability_status` thuộc `cart-service`, giữ nguyên.
- `apps/seller/src/features/orders/*` & `apps/buyer/src/features/orders/*`: Thuộc `order-service` và `shipment-service`, giữ nguyên.
