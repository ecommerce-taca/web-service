# 08 — LỘ TRÌNH KHẮC PHỤC (FIX ROADMAP)

Các công việc được sắp xếp theo thứ tự ưu tiên (**P0 → P3**) và **dependency** thực tế giữa Backend, Gateway và Frontend.

---

## P0 — Critical (Sửa lỗi sai dữ liệu, sai contract, hỏng luồng chính)

| Task ID | Vấn đề | Evidence | Nguyên nhân (Root Cause) | Giải pháp | File ảnh hưởng | Dependency | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **RC-P0-01** | Đọc sai format lỗi Backend trong `ReviewFormModal` | `ReviewFormModal.jsx:33` (`error?.response?.data?.message`) | Backend trả `{ error: { code, message, details, trace_id } }`, không có `data.message` | Tạo/dùng helper trích xuất `error?.response?.data?.error?.message` và map theo `error.code` (`REVIEW_ALREADY_EXISTS`, `REVIEW_NOT_ELIGIBLE`, `REVIEW_DEPENDENCY_UNAVAILABLE`...) | `ReviewFormModal.jsx`, `review.api.js` | Không | Khi BE trả 4xx/5xx, UI hiển thị đúng thông điệp tiếng Việt thân thiện thay vì `Request failed with status code ...`. |
| **RC-P0-02** | Hiển thị sai `5.0` / `4.9` sao khi sản phẩm có `0` đánh giá | `ProductReviews.jsx:9,35,81,88`, `ProductPurchase.jsx:199` | Dùng falsy fallback (`avg ? ... : '5.0'` và `rating \|\| 4.9`) | Dùng nullish coalescing (`avg ?? 0`); khi `count === 0` hiển thị `0.0` và nhãn `"Chưa có đánh giá"` | `ProductReviews.jsx`, `ProductPurchase.jsx` | Không | Sản phẩm có `rating_summary.avg = 0` hiển thị `0.0`, không tô vàng 5 sao giả. |
| **RC-P0-03** | Fallback `sku_id = 'DEFAULT'` và `PROD_${index+1}` gây lỗi `409 REVIEW_NOT_ELIGIBLE` | `review.api.js:159`, `ReviewsPage.jsx:36-37`, `ReviewFormModal.jsx:20` | Thiếu validate dữ liệu item từ `order_items` trước khi cho đánh giá | Bắt buộc lấy đúng `product_id` và `sku_id` từ `order_items`; nếu thiếu thì disable nút đánh giá và log cảnh báo thay vì gửi `'DEFAULT'` | `ReviewsPage.jsx`, `ReviewFormModal.jsx`, `review.api.js` | Không | Payload `POST /products/:id/reviews` luôn gửi đúng `order_id` và `sku_id` thật của đơn hàng. |
| **RC-P0-04** | *(Backend + FE)* Ảnh review không hiển thị ở tab `"Tất cả"` & lỗi `sort` ở Backend | BE `src/review/review.service.ts:52-55, 78-84`; FE `ProductReviews.jsx:25-30` | BE chỉ trả `media` khi `with_media=true` và check `rating` thay vì `sort` | **Phối hợp BE:** Sửa `ReviewService.list` luôn load `media` cho mọi review (khi `with_media=true` thì lọc chỉ lấy review có ảnh) và sửa `sortOptions` theo `sort === 'rating_desc'` | BE `review.service.ts`; FE `ProductReviews.jsx` | Phối hợp team BE | Ảnh review hiển thị đầy đủ ở tab `"Tất cả"`; lọc kết hợp sao + ảnh hoạt động. |

---

## P1 — High (Hoàn thiện nghiệp vụ Backend đã có & xóa phụ thuộc `localStorage`)

| Task ID | Vấn đề | Evidence | Nguyên nhân (Root Cause) | Giải pháp | File ảnh hưởng | Dependency | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **RC-P1-01** | Thiếu tính năng Sửa đánh giá (`PATCH /reviews/:reviewId`) | `review.api.js`, `ReviewsPage.jsx:134-184` | FE chưa triển khai UI & API cho endpoint đã có sẵn ở BE | Thêm `reviewApi.updateReview(reviewId, payload)`; lưu `version` & `created_at`; cho phép mở `ReviewFormModal` ở chế độ Edit nếu trong hạn 30 ngày | `review.api.js`, `ReviewsPage.jsx`, `ReviewFormModal.jsx` | `RC-P0-01` | Buyer sửa được sao/nội dung trong 30 ngày; xử lý đúng `409 REVIEW_EDIT_EXPIRED` và `REVIEW_VERSION_CONFLICT`. |
| **RC-P1-02** | Thiếu tính năng Xóa đánh giá (`DELETE /reviews/:reviewId`) | `review.api.js`, `ReviewsPage.jsx:134-184` | FE chưa triển khai UI & API cho endpoint đã có sẵn ở BE | Thêm `reviewApi.deleteReview(reviewId, { version, reason })`, thêm nút Xóa + Confirm Dialog trên `ReviewsPage.jsx` | `review.api.js`, `ReviewsPage.jsx` | `RC-P1-01` | Buyer xóa mềm được review của mình và danh sách/aggregate cập nhật ngay. |
| **RC-P1-03** | Sai lệch dữ liệu `"Đã đánh giá"` do dùng `localStorage` & lộ chéo tài khoản | `review.api.js:3-23, 167-184`, `ReviewsPage.jsx:28,62-75`, `AuthProvider.jsx:42-53` | BE chưa có endpoint `GET /users/me/reviews` nên FE tự lưu `localStorage` nhưng không tách theo `user_id` và không xóa khi logout | 1. Ngắn hạn: Xóa `taca_buyer_submitted_reviews` khi `LOGOUT` hoặc key theo `user_id`.<br>2. Dài hạn (đề xuất BE): Bổ sung `GET /users/me/reviews` ở `rating-comment-service` | `AuthProvider.jsx`, `review.api.js`, `ReviewsPage.jsx` | Không (ngắn hạn) / BE (dài hạn) | Đăng xuất và đổi tài khoản không bị lẫn review của user trước. |
| **RC-P1-04** | Nút `"Đánh giá"` ở `OrderCard` & `OrderDetailPage` thiếu trạng thái `DELIVERED` | `OrderCard.jsx:149`, `OrderDetailPage.jsx:450` | Chỉ check `order.status === 'COMPLETED'`, không khớp `ReviewsPage.jsx:25` (`DELIVERED \|\| COMPLETED`) | Đồng bộ điều kiện `order.status === 'DELIVERED' \|\| order.status === 'COMPLETED'`, truyền `orderId` query param khi điều hướng sang `/account/reviews` | `OrderCard.jsx`, `OrderDetailPage.jsx`, `ReviewsPage.jsx` | Không | Đơn `DELIVERED` và `COMPLETED` đều có nút `"Đánh giá"`. |
| **RC-P1-05** | *(Blocked by BE)* Upload ảnh review & Seller Reply | BE `MediaService`, `ReplyService` (`NotImplementedException`); `apps/seller` | BE chưa triển khai Controller cho Media và Seller Reply | Sau khi BE mở endpoint `/reviews/:id/media/*` và `/seller/reviews/:id/reply`, triển khai upload ảnh (presigned URL) ở `ReviewFormModal` và trang Quản lý đánh giá ở `apps/seller` | `ReviewFormModal.jsx`, `apps/seller/src/*` | Chờ BE implement `MediaController` & `ReplyController` | Buyer đính kèm được tối đa 6 ảnh; Seller phản hồi/sửa/xóa reply từ Seller Portal. |

---

## P2 — Medium (Trải nghiệm người dùng, Validation & Error Handling)

| Task ID | Vấn đề | Evidence | Nguyên nhân (Root Cause) | Giải pháp | File ảnh hưởng | Dependency | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **RC-P2-01** | Sai lệch validation `comment` và dùng `window.alert()` | `ReviewFormModal.jsx:29,33,84-85,93` | FE tự đặt `minLength={15}` và dùng `alert()` | Cho phép `comment` không bắt buộc (hoặc thống nhất rõ với PO), giới hạn `maxLength={5000}` kèm bộ đếm ký tự; thay `alert()` bằng inline banner / toast | `ReviewFormModal.jsx` | `RC-P0-01` | Người dùng có thể gửi đánh giá 1–5 sao không cần gõ đủ 15 ký tự; không còn `window.alert()`. |
| **RC-P2-02** | `ReviewsPage.jsx` nuốt lỗi khi tải đơn hàng & thiếu check auth | `ReviewsPage.jsx:77-79` | `catch` chỉ `setReviews([])` | Thêm state `error` hiển thị thông báo lỗi + nút `Thử lại`; kiểm tra `isAuthenticated` trước khi gọi API | `ReviewsPage.jsx` | Không | Khi API lỗi hiển thị giao diện Retry chuẩn. |
| **RC-P2-03** | Nút `"Hữu ích"` không có tác dụng & tab `"Đánh giá"` thừa ở `ProductContentTabs` | `ProductReviews.jsx:280-288`, `ProductContentTabs.jsx:48-56,84-88` | UI dựng sẵn theo mockup nhưng BE không có API vote | Ẩn/xóa nút `"Hữu ích"`; sửa tab `"Đánh giá"` trong `ProductContentTabs` thành nút cuộn xuống `#product-reviews` | `ProductReviews.jsx`, `ProductContentTabs.jsx` | Không | Không còn nút bấm chết trên UI. |
| **RC-P2-04** | Thiếu UI chọn `sort` và reset filter khi bấm sao | `ProductReviews.jsx:144-147` | Bấm chọn sao tự reset `withMediaOnly` | Giữ `withMediaOnly` độc lập với `selectedRating`; thêm dropdown sắp xếp (`Mới nhất` / `Đánh giá cao nhất`) | `ProductReviews.jsx` | `RC-P0-04` | Lọc kết hợp sao + có ảnh và sắp xếp hoạt động mượt mà. |

---

## P3 — Low (Tối ưu hiệu năng & Refactor)

| Task ID | Vấn đề | Evidence | Nguyên nhân (Root Cause) | Giải pháp | File ảnh hưởng | Dependency | Acceptance Criteria |
|---|---|---|---|---|---|---|---|
| **RC-P3-01** | Thiếu `AbortController` chống race condition khi đổi filter nhanh | `ProductReviews.jsx:20-54` | Không hủy request cũ khi dependency thay đổi | Dùng `AbortController` trong `useEffect` và truyền `signal` vào `apiClient.get` | `ProductReviews.jsx`, `review.api.js` | Không | Đổi filter nhanh không bị dữ liệu cũ ghi đè. |
| **RC-P3-02** | Tách Custom Hook `useProductReviews` & Skeleton Loading | `ProductReviews.jsx`, `ReviewsPage.jsx` | Logic API nằm lẫn trong component UI | Tách hook `useProductReviews.js`, thay text `"Đang tải..."` bằng Skeleton UI chuẩn Tailwind | `ProductReviews.jsx`, `hooks/useProductReviews.js` | `RC-P2-04` | Code gọn, dễ test và đồng bộ UX loading. |
