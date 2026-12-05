# 02 — PHÂN TÍCH FRONTEND (`web-service` / `taca_ecommerce`)

- **Repository:** `https://github.com/ecommerce-taca/web-service.git` (local workspace: `d:\di_hoc\taca_ecommerce`)
- **Branch:** `develop`
- **Commit SHA:** `340ca8edfccddfb7cc1b71c4ce18ca69703a2ff3`
- **Kiến trúc:** Monorepo Micro-Frontend (Shell `5173`, Buyer `5174`, Seller `5175`, Admin `5176`), React + Vite + Tailwind CSS v3 + Axios (`shared/utils/api-client.js`).

---

## 1. Phạm vi các thành phần liên quan Rating & Comment

| Ứng dụng | File | Vai trò |
|---|---|---|
| **Shared** | `shared/utils/api-client.js` | Axios instance (`baseURL: /api/v1`), gắn Bearer token, tự refresh 401, response interceptor trả thẳng `response.data`. |
| **Shared** | `shared/utils/adapters/product.adapter.js` | `normalizeProduct` map `rating_summary.avg` → `rating`, `rating_summary.count` → `reviewCount`. |
| **Buyer** | `apps/buyer/src/features/account/services/review.api.js` | Service gọi `/products/${productId}/reviews` (`GET`/`POST`) và lưu/đọc `localStorage` (`taca_buyer_submitted_reviews`). |
| **Buyer** | `apps/buyer/src/features/products/components/ProductReviews.jsx` | Hiển thị điểm trung bình, phân bố 1–5 sao, bộ lọc sao/có ảnh, danh sách review và phân trang. |
| **Buyer** | `apps/buyer/src/features/products/components/ProductPurchase.jsx` | Hiển thị tổng quan sao & lượt đánh giá ở đầu trang chi tiết sản phẩm. |
| **Buyer** | `apps/buyer/src/features/products/components/ProductContentTabs.jsx` | Tab `"Đánh giá (N)"` hiển thị thông báo điều hướng xuống dưới. |
| **Buyer** | `apps/buyer/src/features/products/components/ProductCard.jsx` | Hiển thị `actualRating` trên thẻ sản phẩm ở danh sách/tìm kiếm. |
| **Buyer** | `apps/buyer/src/features/account/pages/ReviewsPage.jsx` | Trang `/account/reviews` gồm 2 tab: `"Chưa đánh giá"` và `"Đã đánh giá"`. |
| **Buyer** | `apps/buyer/src/features/account/components/ReviewFormModal.jsx` | Modal chọn 1–5 sao và nhập nhận xét để gửi đánh giá mới. |
| **Buyer** | `apps/buyer/src/features/account/components/OrderCard.jsx` | Nút `"Đánh giá"` cho đơn `COMPLETED` (chuyển hướng về `/account/reviews`). |
| **Buyer** | `apps/buyer/src/features/account/pages/OrderDetailPage.jsx` | Nút `"Đánh giá sản phẩm"` cho đơn `COMPLETED` (chuyển hướng về `/account/reviews`). |
| **Seller** | `apps/seller/src/*` | **Không có** bất kỳ component hay API service nào cho Rating/Comment hoặc Seller Reply. |
| **Admin** | `apps/admin/src/*` | **Không có** bất kỳ component hay API service nào cho Rating/Comment. |

---

## 2. Truy vết luồng dữ liệu thực tế

### Luồng 1: Xem danh sách đánh giá trên trang chi tiết sản phẩm (`ProductDetailPage` → `ProductReviews`)
1. `ProductDetailPage.jsx:114-118` truyền `productId={product.id || id}`, `rating={product.rating}`, `reviewCount={product.reviewCount}` vào `<ProductReviews />`.
2. `ProductReviews.jsx:52-54` gọi `fetchReviews()` trong `useEffect` → `reviewApi.getProductReviews(productId, { rating: selectedRating, with_media: withMediaOnly ? true : undefined, page, size: 10 })`.
3. `review.api.js:89` gọi `apiClient.get(\`/products/${productId}/reviews\`, { params })`.
   - Do `api-client.js:56` trả `response.data`, biến `response` trong `reviewApi` chính là `{ data: { aggregate, reviews }, meta }`.
   - `review.api.js:90-101` đọc `response?.data` (tức `{ aggregate, reviews }`) và `response?.meta` rồi trả `{ data: { aggregate, reviews }, meta }`.
4. `ProductReviews.jsx:32-42` cập nhật `reviews`, `aggregate`, `totalCount` và render UI.
5. **Vấn đề phát hiện khi truy vết:**
   - Khi sản phẩm chưa có đánh giá (`aggregate.avg === 0`), `ProductReviews.jsx:81` dùng `aggregate.avg ? Number(aggregate.avg).toFixed(1) : '5.0'` → **hiển thị sai thành `5.0` sao**. Tương tự `ProductPurchase.jsx:199` dùng `product.rating || 4.9` → **hardcode `4.9` sao** khi `rating === 0`.
   - `ProductReviews.jsx` không truyền `sort` (chỉ có filter sao & `with_media`).
   - Nút `"Hữu ích"` (`ProductReviews.jsx:281-287`) là UI tĩnh, không có `onClick` và không có API.

### Luồng 2: Xem trang "Đánh giá của tôi" (`ReviewsPage.jsx`)
1. `ReviewsPage.jsx:18-20` gọi `orderApi.getOrders({ size: 100 })` để lấy danh sách đơn hàng, lọc `status === 'DELIVERED' || status === 'COMPLETED'`.
2. `ReviewsPage.jsx:28` đọc danh sách đã đánh giá từ **`localStorage`** (`reviewApi.getClientSubmittedReviews()` — key `taca_buyer_submitted_reviews`).
3. **Tab `"Chưa đánh giá"` (`pending`):** Kiểm tra trùng bằng `submittedReviews.some(r => r.order_id === orderId && (r.product_id === productId || r.sku_id === skuId))`. Nếu chưa có trong `localStorage` thì đưa vào danh sách chờ.
   - **Lỗ hổng nghiêm trọng:** Nếu user đổi trình duyệt, xóa `localStorage`, hoặc đăng nhập tài khoản khác trên cùng máy, toàn bộ trạng thái `"Chưa đánh giá"` / `"Đã đánh giá"` bị sai lệch hoàn toàn vì không có nguồn chân lý từ Backend.
   - Fallback `productId = \`PROD_${index + 1}\`` và `skuId = 'DEFAULT'` (`ReviewsPage.jsx:36-37`) sẽ gây lỗi `REVIEW_NOT_ELIGIBLE` khi gọi Backend thật nếu item thiếu `product_id`/`sku_id`.
4. **Tab `"Đã đánh giá"` (`completed`):** Render **100% từ `localStorage`** (`taca_buyer_submitted_reviews`), không có nút Sửa (`PATCH`) và không có nút Xóa (`DELETE`).

### Luồng 3: Tạo đánh giá mới (`ReviewFormModal.jsx` → `reviewApi.submitReview`)
1. Người dùng nhấn `"Đánh giá"` ở `ReviewsPage.jsx` → mở `ReviewFormModal`.
2. `ReviewFormModal.jsx:18-28` gọi `reviewApi.submitReview(productId, { order_id, sku_id, rating, comment, media_ids: [], variant_label, product_name, product_image, shop_name })`.
3. `review.api.js:157-166` lọc ra `cleanPayload = { order_id, sku_id, rating, comment, media_ids }` và gọi `POST /products/${productId}/reviews`.
4. Sau khi `POST` thành công (`review.api.js:167-184`), FE tự dựng một object giả lập (`author: { display_name: 'Tôi (Đã xác thực)' }`, `variant_label`, `product_name`...) và ghi vào `localStorage`.
5. **Vấn đề phát hiện khi truy vết:**
   - **Đọc sai format lỗi Backend (`ReviewFormModal.jsx:33`):** FE đọc `error?.response?.data?.message`, trong khi Backend trả `{ error: { code, message, details, trace_id } }` → luôn rơi vào `error.message` mặc định của Axios (`Request failed with status code ...`).
   - **Sai quy tắc validation (`ReviewFormModal.jsx:84-85,93`):** FE bắt buộc `comment` tối thiểu `15` ký tự (`required`, `minLength={15}`), trong khi Backend cho phép `comment` không bắt buộc (`@IsOptional()`, max `5000` ký tự).
   - Dùng `window.alert()` cho cả thông báo thành công và thất bại (`ReviewFormModal.jsx:29,33`).

### Luồng 4: Kiểm tra API Gateway & Proxy
- `apps/buyer/vite.config.js:26-31` và `apps/shell/vite.config.js:25-30` proxy `/api` → `VITE_GATEWAY_TARGET || 'http://localhost:8090'`.
- `apiClient` (`shared/utils/api-client.js:4`) đặt `baseURL: import.meta.env.VITE_API_URL || '/api/v1'`.
- Theo `api-gateway-docs/docs/api/api-gateway.md` (§1.3 route #16 & §3.5): Gateway thiết kế route `/api/v1/products/{productId}/reviews`, `/api/v1/reviews/**`, `/api/v1/seller/reviews/**` với `strip_path = false` tới `rating-comment`, và tự validate JWT để inject `X-User-ID`, `X-User-Roles`, `X-User-Permissions`, `X-User-Shop-Scope`. Hiện tại chưa có repo Gateway được triển khai trong org `ecommerce-taca`.
