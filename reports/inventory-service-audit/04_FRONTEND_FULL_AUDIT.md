# 04 — Audit toàn bộ Frontend hiện tại (Buyer, Seller, Admin)

> **Target repo:** `ecommerce-taca/web-service` (`develop` @ `340ca8edfccddfb7cc1b71c4ce18ca69703a2ff3`)

---

## 1. Seller Frontend (`apps/seller`)

### 1.1 `apps/seller/src/features/inventory/services/seller-inventory.api.js`
| Vấn đề | Chi tiết code hiện tại | Mức độ |
|---|---|---|
| **P0 — Nuốt dữ liệu & mất `meta` khi chạy Live API** | `shared/utils/api-client.js` dòng 56 đã unwrap `response.data`, trả về `{ data: [...], meta: {...} }`. Tuy nhiên dòng 111–113 viết `const res = await apiClient.get('/seller/inventory', { params }); return res?.data \|\| res;` khiến kết quả trả về chỉ là mảng `[...]` và **làm mất `meta`**. Sau đó `InventoryPage.jsx` đọc `res?.data \|\| []` dẫn đến danh sách luôn rỗng (`[]`) ở chế độ Live! | **Critical (P0)** |
| **Gửi query params BE không hỗ trợ** | Truyền nguyên `{ params }` gồm `search`, `low_stock` lên `GET /seller/inventory`, trong khi Backend chỉ nhận `sku_id`, `product_id`, `status` (`ACTIVE\|DISABLED\|ARCHIVED`), `page`, `size`. | **High (P1)** |
| **Thiếu chuẩn hóa lỗi (`ErrorCode`)** | `adjustSellerInventory` không parse `err.response?.data?.error?.code` theo 14 `ErrorCode` chính thức (`INVENTORY_CONCURRENCY_CONFLICT`, `INVENTORY_STOCK_INSUFFICIENT`, `INVENTORY_SKU_DISABLED`, `INVENTORY_ADJUSTMENT_INVALID`, `INVENTORY_IDEMPOTENCY_CONFLICT`, v.v.). | **High (P1)** |
| **Thiếu client validation trước khi gọi PATCH** | Không kiểm tra `delta_available !== 0`, `reason` non-blank <= 255 ký tự, `version >= 1`, `skuId` hợp lệ. | **Medium (P2)** |
| **`adjustSellerInventory` unwrap lệch** | Trả `res?.data \|\| res` làm mất `meta.request_id` nếu caller cần trace. | **Low (P3)** |

### 1.2 `apps/seller/src/features/inventory/pages/InventoryPage.jsx`
| Vấn đề | Chi tiết code hiện tại | Mức độ |
|---|---|---|
| **Hiển thị fields không có trong Backend** | Dòng 244–249 render `item.product_name` và `item.sku_label`, nhưng `SellerInventoryItemResponse` chỉ có `sku_id`, `product_id`, `seller_sku`, `available_qty`, `reserved_qty`, `status`, `low_stock`, `version`, `updated_at`. Kết quả render fallback `"Sản phẩm ..."` / `"SKU tiêu chuẩn"` gây sai lệch dữ liệu. | **High (P1)** |
| **Đọc object `metrics` không tồn tại** | Dòng 65–96 đọc `res?.metrics` (`total_skus`, `total_available`, `total_reserved`, `low_stock_count`), trong khi BE không hề trả về `metrics` (chỉ có `{ data, meta }`). | **High (P1)** |
| **Sai bộ lọc tab trạng thái & tham số query** | Tabs đang là `['all', 'ACTIVE', 'low_stock', 'out_of_stock']`: gửi `status: 'ACTIVE'`, `low_stock: true`, `search`. Thiếu 2 trạng thái BE thật (`DISABLED`, `ARCHIVED`), không hỗ trợ lọc `sku_id` / `product_id` UUID như BE cung cấp. | **High (P1)** |
| **Tự suy diễn ngưỡng `low_stock` <= 5** | Dòng 230 viết `item.low_stock \|\| item.available_qty <= 5` và dòng 278 ghi text `"Sắp hết hàng (≤5)"`. BE đã tính sẵn boolean `low_stock` từ config server `${inventory.low-stock-threshold}`. | **Medium (P2)** |
| **Cho phép mở modal adjust SKU bị vô hiệu** | Dòng 291 không chặn `item.status !== 'ACTIVE'`, dẫn tới Seller bấm sửa SKU `DISABLED`/`ARCHIVED` và gặp lỗi `409 INVENTORY_SKU_DISABLED` khi submit. | **Medium (P2)** |
| **Thiếu phân trang (`page`, `size`, `total_pages`) & `AbortController`** | Dù BE trả về `meta: { page, size, total, total_pages }`, UI không có thanh chuyển trang và không hủy request cũ khi đổi bộ lọc nhanh. | **Medium (P2)** |
| **Xử lý Error state chưa đầy đủ** | Khi fetch fail, bảng chỉ hiện empty state `"Không có bản ghi tồn kho"` thay vì màn hình lỗi kèm nút Retry riêng. | **Medium (P2)** |

### 1.3 `apps/seller/src/features/inventory/components/StockAdjustModal.jsx`
| Vấn đề | Chi tiết code hiện tại | Mức độ |
|---|---|---|
| **Không cho đặt tồn kho về `0` ở chế độ `set`** | Dòng 200 đặt `min="1"` trên `<input type="number">`, ngăn người dùng nhập `0` khi muốn set tồn kho thực tế về `0`. | **High (P1)** |
| **Mặc định `version: item.version \|\| 1`** | Dòng 63 fallback về `1` khi thiếu `version`, có thể gây lỗi sai version thay vì dùng đúng `Number(item.version)`. | **Medium (P2)** |
| **Thiếu kiểm tra giới hạn 999.999.999 & 255 ký tự reason** | Không chặn `finalAvailable > 999_999_999` và `reason.length > 255` theo `BalanceService.QTY_MAX_PER_SKU` và `AdjustmentService.MAX_REASON_LENGTH`. | **Medium (P2)** |
| **Idempotency key tạo mới mỗi lần bấm submit** | Nên sinh `Idempotency-Key` theo từng phiên chỉnh sửa/nút bấm giữ ổn định nếu người dùng retry cùng payload (hoặc tái tạo khi thay đổi input), tránh rủi ro double-submit do mạng lag. | **Medium (P2)** |

---

## 2. Admin Frontend (`apps/admin`)

- **Thiếu hoàn toàn module Đối soát tồn kho (`GET /admin/inventory/reconciliation`):**
  - `apps/admin/src/app/App.jsx` chưa có route `inventory` (`/admin/inventory`).
  - `apps/admin/src/components/layout/AdminSidebar.jsx` chưa có mục điều hướng tới đối soát tồn kho.
  - Chưa có service API gọi `GET /admin/inventory/reconciliation` kèm header `X-MFA-Step-Up`.
  - Chưa có trang hiển thị bảng đối soát read-only (`balance.available_qty`, `balance.reserved_qty`, `movement_sum.delta_available`, `movement_sum.delta_reserved`, `active_reservations`, `difference`, `reconciliation_status` `MATCHED`/`MISMATCH`), bộ lọc (`sku_id`, `shop_id`, `status`, `from`, `to`), phân trang và luồng xác thực 2FA (`StepUpMfaModal`) khi truy cập endpoint yêu cầu `requireAdminStepUp("inventory.reconciliation.read")`.
- **Các màn hình Admin hiện có (`AdminFinancePage.jsx`, `AdminProductsPage.jsx`):**
  - `AdminFinancePage.jsx` đối soát thanh toán VNPAY (`/admin/payments/reconciliation`) thuộc Payment Service — hoàn toàn hợp lệ, không phải Inventory.
  - `ProductDetailModal.jsx` (Admin Catalog) đọc `sku.stock_display?.available_qty_snapshot ?? 0` — đúng spec Catalog projection.

---

## 3. Buyer Frontend (`apps/buyer`)

- **`ProductPurchase.jsx` dòng 93 (Lỗi giả lập tồn kho fallback `?? 38`):**
  ```js
  const stockInfo = toStockInfo(activeSku?.stock_display ?? product.stock_display ?? 38);
  ```
  Khi dữ liệu từ Product Catalog API không trả `stock_display` cho SKU hoặc sản phẩm (do chưa sync hoặc projection `UNKNOWN`), FE đang tự fallback về số `38`, hiển thị sai thành `"Còn 38 sản phẩm"` (`IN_STOCK`) và cho phép thêm vào giỏ thay vì `{ status: 'UNKNOWN', qty: null }` (`"Đang cập nhật tồn kho"`).
- **`ProductPurchase.jsx` dòng 295:** `{stockInfo.qty ? ... : 'Sắp hết hàng'}` — nếu `stockInfo.qty === 0` nhưng `status === 'LOW_STOCK'`, dấu `&&` / truthy check bỏ qua số `0`; dùng `stockInfo.qty != null` chính xác hơn.
- **`ProductCard.jsx` dòng 50-51:** Chỉ kiểm tra `actualStockStatus === 'OUT_OF_STOCK' || product?.stock_display === 0`, đúng spec.
- **`CartPage.jsx` & `cart.api.js`:** Sử dụng `availability_status` (`AVAILABLE`, `OUT_OF_STOCK`, `PRODUCT_UNAVAILABLE`, `STALE`, `UNKNOWN`) và disable checkbox/checkout nếu `available === false` — khớp spec `cart-docs`.
- **`CheckoutPage.jsx` dòng 224-232:** Hiện mới bắt `ORDER_VOUCHER_SLOT_CONFLICT`, `ORDER_VOUCHER_INVALID`, và HTTP `409` chung chung. Chưa phân biệt chi tiết các mã lỗi tồn kho thực tế từ Checkout/Inventory như `CHECKOUT_STOCK_UNAVAILABLE` (đã ghi rõ trong `api-gateway.md` §3.11) hay `INVENTORY_STOCK_INSUFFICIENT` / `INVENTORY_SKU_DISABLED`.

---

## 4. Seller Product Editor (`apps/seller/src/features/products/`)

- `ProductEditorModal.jsx`, `BasicInfoStep.jsx`, `SkuMatrixStep.jsx` có trường nhập `"Số lượng tồn kho"` (`singleSkuStock`, `bulkStockInput`, `sku.stock`), nhưng `buildSkuPayload()` (`ProductEditorModal.jsx:517-535`) không gửi field stock nào sang `PUT /seller/products/{productId}/skus` vì `Product-Catalog-Service` không quản lý tồn kho. Giao diện hiện không có chú thích rõ ràng khiến Seller dễ nhầm tưởng việc nhập số tồn kho trong form tạo sản phẩm sẽ có hiệu lực lên Inventory.
