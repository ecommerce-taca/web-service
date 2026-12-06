# 03 — MA TRẬN ĐỐI CHIẾU API BACKEND VÀ FRONTEND

**Nguồn đối chiếu:**
- Backend: `ecommerce-taca/rating-comment-service` (`develop` @ `06c0c83840f731d01e10b0ba17569c2466624dbf`)
- Frontend: `ecommerce-taca/web-service` (`develop` @ `340ca8edfccddfb7cc1b71c4ce18ca69703a2ff3`)

---

## 1. Bảng đối chiếu tổng hợp

| STT | Backend API | FE API Service | Đã gọi thực tế? | Contract đúng? | UI sử dụng | Đánh giá |
|---:|---|---|---|---|---|---|
| 1 | `GET /api/v1/products/:productId/reviews` | `reviewApi.getProductReviews` (`apps/buyer/src/features/account/services/review.api.js:86`) | **Có** | **Một phần** (thiếu `sort`; `media` rỗng nếu không gửi `with_media=true`; UI lỗi hiển thị `5.0` khi `avg=0`) | `ProductReviews.jsx` | **PARTIAL** |
| 2 | `POST /api/v1/products/:productId/reviews` | `reviewApi.submitReview` (`apps/buyer/src/features/account/services/review.api.js:156`) | **Có** | **Sai một phần** (fallback `sku_id='DEFAULT'`; đọc sai error envelope `error.response.data.message`; validation `minLength=15` trái BE; lưu `localStorage` giả lập) | `ReviewFormModal.jsx` ← `ReviewsPage.jsx` | **PARTIAL** |
| 3 | `PATCH /api/v1/reviews/:reviewId` | *Không có* | **Không** | — | *Không có* | **MISSING** |
| 4 | `DELETE /api/v1/reviews/:reviewId` | *Không có* | **Không** | — | *Không có* | **MISSING** |
| 5 | `POST /api/v1/reviews/:reviewId/media/upload-url` *(BE chưa implement controller, `MediaService` ném `NotImplementedException`)* | *Không có* | **Không** | — | *Không có* | **MISSING** *(Blocked by BE)* |
| 6 | `POST /api/v1/reviews/:reviewId/media/complete` *(BE chưa implement controller, `MediaService` ném `NotImplementedException`)* | *Không có* | **Không** | — | *Không có* | **MISSING** *(Blocked by BE)* |
| 7 | `POST /api/v1/seller/reviews/:reviewId/reply` *(BE chưa implement controller, `ReplyService` ném `NotImplementedException`)* | *Không có* | **Không** | — | *Không có* (`apps/seller` không có UI) | **MISSING** *(Blocked by BE)* |
| 8 | `PATCH /api/v1/seller/reviews/:reviewId/reply` *(BE chưa implement controller, `ReplyService` ném `NotImplementedException`)* | *Không có* | **Không** | — | *Không có* | **MISSING** *(Blocked by BE)* |
| 9 | `DELETE /api/v1/seller/reviews/:reviewId/reply` *(BE chưa implement controller, `ReplyService` ném `NotImplementedException`)* | *Không có* | **Không** | — | *Không có* | **MISSING** *(Blocked by BE)* |
| 10 | *Không có ở Backend* | UI tĩnh `"Hữu ích"` (`ThumbsUp`) | — | — | `ProductReviews.jsx:281-287` | **NOT SUPPORTED** |
| 11 | *Không có ở Backend* | Quản lý `"Đã đánh giá"` / `"Chưa đánh giá"` qua `localStorage` (`taca_buyer_submitted_reviews`) | — | — | `ReviewsPage.jsx:28,62-75` | **NOT SUPPORTED** *(BE không có `GET /users/me/reviews`)* |

---

## 2. Chi tiết đối chiếu Request & Response

### 2.1. `GET /api/v1/products/:productId/reviews`

| Thành phần | Backend Contract (`ReviewController.list`) | Frontend (`reviewApi.getProductReviews` + `ProductReviews.jsx`) | Kết luận |
|---|---|---|---|
| Method & URL | `GET /api/v1/products/:productId/reviews` | `GET /api/v1/products/${productId}/reviews` (`apiClient` prefix `/api/v1`) | Khớp |
| Query `rating` | `1..5` (int, optional) | `selectedRating` (`null` hoặc `1..5`) | Khớp (khi `null`, Axios bỏ qua param) |
| Query `with_media` | `boolean` (optional). **Lưu ý:** BE chỉ trả `media[]` khi `with_media=true` | `withMediaOnly ? true : undefined` | Lệch hành vi: Tab `"Tất cả"` không truyền `with_media=true` nên ảnh không bao giờ hiển thị |
| Query `page`, `size` | `page >= 1`, `size` 1..100 (default 20) | `page`, `size: 10` | Khớp |
| Query `sort` | `'newest' \| 'rating_desc'` (BE đang có bug bỏ qua `sort`) | Không gửi `sort` | Thiếu ở FE (và BE đang lỗi) |
| Response `data.aggregate` | `{ avg, count, distribution: {'1'..'5'} }` | Đọc `resData.aggregate`, fallback `{ avg: 5.0, ... }` | Lệch khi `avg === 0`: UI hiển thị `5.0` thay vì `0.0` |
| Response `data.reviews[]` | `review_id`, `product_id`, `sku_id`, `variant_label?`, `rating`, `comment?`, `media[]`, `author { display_name, avatar_url }`, `is_verified_purchase`, `created_at`, `edited_at` | Đọc đúng các field trên; render thêm `review.seller_reply` (BE `list` hiện đang bỏ qua `seller_reply`) | Khớp phần core; `seller_reply` luôn rỗng từ BE |
| Response `meta` | `{ request_id, page, size, total, total_pages }` | Đọc `res?.meta?.total` | Khớp |

### 2.2. `POST /api/v1/products/:productId/reviews`

| Thành phần | Backend Contract (`CreateReviewDto`) | Frontend (`reviewApi.submitReview` + `ReviewFormModal.jsx`) | Kết luận |
|---|---|---|---|
| Method & URL | `POST /api/v1/products/:productId/reviews` | `POST /api/v1/products/${productId}/reviews` | Khớp |
| Auth | Bearer JWT qua Gateway → `X-User-ID` | `apiClient` gắn `Authorization: Bearer <token>` | Khớp (phụ thuộc Gateway) |
| Body `order_id` | `string` (required, phải `DELIVERED` trong cache) | `String(reviewData.order_id \|\| '')` | Rủi ro: nếu rỗng vẫn gửi lên BE |
| Body `sku_id` | `string` (required, phải khớp item trong order) | `String(reviewData.sku_id \|\| 'DEFAULT')` | Rủi ro cao: fallback `'DEFAULT'` gây `409 REVIEW_NOT_ELIGIBLE` |
| Body `rating` | `int` 1..5 (required) | `Number(reviewData.rating \|\| 5)` | Khớp |
| Body `comment` | `string` (optional, max 5000) | `String(reviewData.comment \|\| '')`, nhưng UI bắt buộc `minLength={15}` | Lệch validation rule |
| Body `media_ids` | `string[]` (optional, max 6) | `[]` (luôn rỗng) | Thiếu tính năng đính kèm ảnh |
| Error Response | `{ error: { code, message, details, trace_id } }` | `error?.response?.data?.message \|\| error.message` | **Sai contract đọc lỗi** |
