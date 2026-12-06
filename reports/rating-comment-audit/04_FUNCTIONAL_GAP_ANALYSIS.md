# 04 — PHÂN TÍCH KHOẢNG TRỐNG CHỨC NĂNG (FUNCTIONAL GAP ANALYSIS)

---

## A. Hiển thị đánh giá

### A.1. Điểm trung bình, tổng số lượt & phân bố số sao
1. **FE hiện tại:** `ProductReviews.jsx:78-118` hiển thị số sao trung bình lớn, 5 ngôi sao, tổng lượt đánh giá và 5 thanh progress bar (5★ → 1★). `ProductPurchase.jsx:197-203` hiển thị sao và số đánh giá ở đầu trang sản phẩm.
2. **Backend hỗ trợ:** `GET /api/v1/products/:productId/reviews` trả `aggregate: { avg, count, distribution: { '1'..'5' } }` (`avg = 0` khi chưa có đánh giá).
3. **Đã tích hợp đến đâu:** Đã nối API thật trong `ProductReviews.jsx`.
4. **Thiếu / Sai:**
   - `ProductReviews.jsx:9,35,81,88`: Khi `aggregate.avg === 0`, toán tử falsy (`aggregate.avg ? ... : '5.0'`) hiển thị sai thành **`5.0`** sao và tô vàng cả 5 sao.
   - `ProductPurchase.jsx:199`: `product.rating || 4.9` tự động điền **`4.9`** sao khi sản phẩm có `rating = 0`.
5. **Ảnh hưởng người dùng:** Sản phẩm mới chưa có đánh giá vẫn hiện `4.9` / `5.0` sao, gây hiểu nhầm nghiêm trọng về độ uy tín.
6. **Hướng khắc phục:** Dùng `aggregate.avg ?? 0` (hiển thị `0.0` hoặc `"Chưa có đánh giá"` khi `count === 0`), bỏ fallback `4.9` / `5.0`.

### A.2. Danh sách đánh giá, lọc, sắp xếp & phân trang
1. **FE hiện tại:** `ProductReviews.jsx:120-319` có bộ lọc `Tất cả`, `5 sao`..`1 sao`, `Có hình ảnh`, hiển thị tên tác giả, sao, ngày tạo, badge `Đã mua hàng`, phân loại hàng, nội dung, ảnh, `seller_reply`, và phân trang `Trang trước` / `Trang sau`.
2. **Backend hỗ trợ:** Hỗ trợ `rating`, `with_media`, `page`, `size`, `sort` (`newest` | `rating_desc`).
3. **Đã tích hợp đến đâu:** Đã gọi `rating`, `with_media`, `page`, `size: 10`.
4. **Thiếu / Sai:**
   - Thiếu UI chọn `sort` (`Mới nhất` / `Đánh giá cao nhất`).
   - Khi `with_media` không được bật (`undefined`), Backend `ReviewService.list` (`src/review/review.service.ts:78-84`) trả `media: []` nên ảnh đính kèm **không hiển thị** ở tab `"Tất cả"`.
   - `ProductReviews.jsx:144-147`: Nhấn nút sao (`5 sao`..`1 sao`) tự động reset `setWithMediaOnly(false)` (không cho lọc kết hợp sao + có ảnh dù nút `Có hình ảnh` vẫn cho bấm kết hợp ngược lại).
   - Nút `"Hữu ích"` (`ProductReviews.jsx:281-287`) không có chức năng (Backend không hỗ trợ).
5. **Ảnh hưởng:** Người dùng không xem được ảnh review ở chế độ mặc định, không sắp xếp được, bấm "Hữu ích" không có phản hồi.
6. **Hướng khắc phục:** Phối hợp BE sửa `ReviewService.list` (luôn trả `media` cho review có ảnh và sửa bug `sort`), đồng thời thêm dropdown `sort` và bỏ nút `"Hữu ích"` (hoặc ẩn đến khi BE có API).

---

## B. Tạo đánh giá

1. **FE hiện tại:** `ReviewsPage.jsx` liệt kê các item từ đơn hàng `DELIVERED` / `COMPLETED` chưa có trong `localStorage` (`taca_buyer_submitted_reviews`), mở `ReviewFormModal.jsx` để chọn sao (1–5) và nhập text, gọi `POST /products/:productId/reviews`.
2. **Backend hỗ trợ:** `POST /api/v1/products/:productId/reviews` yêu cầu `{ order_id, sku_id, rating, comment?, media_ids? }`, xác thực điều kiện qua `DeliveredOrderCache`.
3. **Đã tích hợp đến đâu:** Đã nối `POST /products/:productId/reviews` nhưng quy trình quanh nó phụ thuộc `localStorage`.
4. **Thiếu / Sai:**
   - **Không có cơ chế kiểm tra đã đánh giá từ Backend:** `ReviewsPage.jsx` chỉ so khớp `localStorage`. Xóa cache hoặc đổi thiết bị sẽ hiện lại nút `"Đánh giá"` cho đơn đã review (khi submit sẽ bị BE trả `409 REVIEW_ALREADY_EXISTS`).
   - **Lỗi `OrderCard.jsx:149` & `OrderDetailPage.jsx:450`:** Chỉ hiện nút `"Đánh giá"` khi `order.status === 'COMPLETED'`, bỏ sót `'DELIVERED'` (trong khi `ReviewsPage.jsx:25` chấp nhận cả `'DELIVERED'` và `'COMPLETED'`). Ngoài ra nút chỉ điều hướng về `/account/reviews` chứ không mở thẳng modal cho đơn/sản phẩm đó.
   - **Sai validation (`ReviewFormModal.jsx:84-85,93`):** Bắt buộc `comment` tối thiểu 15 ký tự, trong khi Backend cho phép `comment` không bắt buộc (chỉ giới hạn max `5000` ký tự) và không kiểm tra `trim()` / `maxLength`.
   - **Sai đọc lỗi (`ReviewFormModal.jsx:33`):** Đọc `error?.response?.data?.message` thay vì `error?.response?.data?.error?.message`.
   - **Thiếu upload ảnh:** `media_ids` luôn là `[]` (BE cũng chưa implement `MediaController`).
5. **Ảnh hưởng:** Người dùng bị ép nhập 15 ký tự dù chỉ muốn chấm sao; khi gặp lỗi `409 REVIEW_NOT_ELIGIBLE` / `REVIEW_ALREADY_EXISTS` chỉ thấy thông báo `"Request failed with status code 409"`; trạng thái "Chờ đánh giá" mất khi đổi trình duyệt.
6. **Hướng khắc phục:** Sửa error parser đọc `error?.response?.data?.error?.message`, đồng bộ validation với BE (`comment` optional, max 5000), bổ sung luồng kiểm tra eligibility/my-reviews từ BE hoặc xử lý `409 REVIEW_ALREADY_EXISTS` rõ ràng.

---

## C. Quản lý đánh giá (Sửa / Xóa)

1. **FE hiện tại:** Tab `"Đã đánh giá"` trong `ReviewsPage.jsx:134-184` chỉ hiển thị thẻ tĩnh với nhãn `"Đã đánh giá"`, **hoàn toàn không có nút Sửa hay Xóa**.
2. **Backend hỗ trợ:**
   - `PATCH /api/v1/reviews/:reviewId` (sửa `rating`, `comment`, `media_ids` trong vòng **30 ngày** từ `created_at`, yêu cầu `version`).
   - `DELETE /api/v1/reviews/:reviewId` (soft delete, yêu cầu `version` trong body).
3. **Đã tích hợp đến đâu:** **0%** (chưa có API service, chưa có UI).
4. **Thiếu:** Hàm `updateReview`, `deleteReview` trong `review.api.js`; nút Sửa/Xóa trên `ReviewsPage.jsx`; modal chỉnh sửa; dialog xác nhận xóa; lưu và truyền `version`.
5. **Ảnh hưởng:** Người dùng không thể sửa đánh giá sai sót hoặc xóa đánh giá của mình dù Backend đã hỗ trợ đầy đủ.
6. **Hướng khắc phục:** Bổ sung `updateReview` và `deleteReview` trong `review.api.js`, tái sử dụng `ReviewFormModal` ở chế độ Edit (hiển thị hạn 30 ngày) và thêm Confirm Modal xóa.

---

## D. Bình luận & Phản hồi (Seller Reply)

1. **FE hiện tại:**
   - `ProductReviews.jsx:261-278` và `ReviewsPage.jsx:165-170` có UI **đọc/hiển thị** `review.seller_reply`.
   - `apps/seller/src/*` **không có** màn hình quản lý đánh giá hay form phản hồi của người bán.
2. **Backend hỗ trợ:**
   - `ReplyService` (`src/reply/reply.service.ts`) chỉ là stub ném `NotImplementedException`, không có `ReplyController`.
   - `ReviewService.list` (`src/review/review.service.ts:98`) bỏ qua `seller_reply` khi trả danh sách.
   - Backend **không hỗ trợ** bình luận tự do (comment thread) giữa các buyer với nhau.
3. **Kết luận:** Tính năng Seller Reply chưa hoàn thiện ở cả BE lẫn FE Seller.

---

## E. Trải nghiệm người dùng (Loading, Empty, Error, Auth, Responsive)

| Trạng thái | Thực tế FE | Đánh giá |
|---|---|---|
| **Loading** | `ProductReviews.jsx:181-182` và `ReviewsPage.jsx:115-116` chỉ hiện text `"Đang tải..."` (chưa dùng Skeleton). `ReviewFormModal.jsx:94` disable nút submit khi đang gửi. | Trung bình |
| **Empty State** | `ProductReviews.jsx:292-294` và `ReviewsPage.jsx:190-192` có thông báo khi rỗng. | Đạt cơ bản |
| **Error State** | `ProductReviews.jsx:183-193` có nút `Thử lại`. `ReviewsPage.jsx:77-79` nuốt lỗi trong `catch` (`setReviews([])`) — **không hiện thông báo lỗi hay nút Retry**. `ReviewFormModal.jsx:33` dùng `window.alert()` và đọc sai trường lỗi BE. | Kém ở `ReviewsPage` và `ReviewFormModal` |
| **Chưa đăng nhập** | `ReviewsPage.jsx` nằm dưới `/account/reviews` (`AccountLayout.jsx`) nhưng không có route guard chuyển hướng hay prompt đăng nhập nếu chưa login — sẽ gọi `orderApi.getOrders` rồi fail `401` âm thầm. | Thiếu xử lý |
| **Responsive** | Dùng Tailwind `sm:`, `lg:` khá đầy đủ cho các card và filter. | Khá |
