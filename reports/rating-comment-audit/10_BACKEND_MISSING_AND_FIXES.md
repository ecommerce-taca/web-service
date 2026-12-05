# 10 — CÁC PHẦN BACKEND CÒN THIẾU & CẦN KHẮC PHỤC (`rating-comment-service`)

- **Repository:** `https://github.com/ecommerce-taca/rating-comment-service`
- **Branch:** `develop`
- **Commit SHA:** `06c0c83840f731d01e10b0ba17569c2466624dbf`
- **Mục đích:** Tổng hợp đầy đủ các API chưa triển khai, bug trong code hiện tại và hạ tầng còn thiếu phía Backend để team BE xử lý đồng bộ với Frontend.

---

## 1. Bug trong API đã triển khai (`ReviewController` / `ReviewService`)

| Mã | Vị trí code | Vấn đề thực tế | Ảnh hưởng | Hướng khắc phục |
|---|---|---|---|---|
| **BE-BUG-01** | `src/review/review.service.ts:52-55` (`ReviewService.list`) | `sortOptions` kiểm tra biến filter `rating` (`rating ? { rating: -1, created_at: -1 } : { created_at: -1 }`) thay vì kiểm tra `sort === 'rating_desc'`. Tham số `sort` bị bỏ qua hoàn toàn. | FE chọn `"Đánh giá cao nhất"` (`sort=rating_desc`) nhưng BE vẫn trả theo `newest`. | Sửa điều kiện thành `sort === 'rating_desc' ? { rating: -1, created_at: -1 } : { created_at: -1 }`. |
| **BE-BUG-02** | `src/review/review.service.ts:78-84` (`ReviewService.list`) | `mediaItems` chỉ được map khi `withMedia` (`with_media=true`); khi không truyền `with_media`, `media` luôn trả về `[]` dù review có ảnh `READY`. | Xem tab `"Tất cả"` trên trang sản phẩm không thấy bất kỳ ảnh review nào. | Luôn map `media` cho review có ảnh; tham số `with_media=true` chỉ dùng để lọc các review có `media_ids` khác rỗng (`{ media_ids: { $exists: true, $ne: [] } }`). |
| **BE-BUG-03** | `src/review/review.service.ts:98` (`ReviewService.list`) | `seller_reply` bị bỏ qua (`// seller_reply is loaded separately for efficiency — omitted in list for now`). | Không khớp `docs/api/rating-comment.md` §3.1; UI không hiển thị được phản hồi của shop. | Query batch `SellerReply` theo `review_id: { $in: reviewIds }` (`status: ReplyStatus.PUBLISHED`) và gắn `seller_reply` vào từng item. |
| **BE-BUG-04** | `src/review/review.service.ts:456-479` (`validateMediaOwnership`) & `src/review/schemas/review-media.schema.ts` | `validateMediaOwnership` nhận `buyerUserId` nhưng không kiểm tra quyền sở hữu vì `ReviewMedia` schema chưa có field `buyer_user_id`. | Nguy cơ gắn nhầm `media_id` của người dùng khác nếu biết UUID. | Bổ sung `buyer_user_id` vào `ReviewMedia` và kiểm tra `m.buyer_user_id === buyerUserId`. |

---

## 2. Các Endpoint trong Spec nhưng CHƯA triển khai

### 2.1. Media Upload (`src/media/media.service.ts`)
- **Hiện trạng:** Không có `MediaController`. `MediaService.createUploadUrl()` và `MediaService.completeUpload()` đều ném `NotImplementedException`.
- **Cần bổ sung:**
  1. `POST /api/v1/reviews/:reviewId/media/upload-url` (trả signed URL S3/MinIO, kiểm tra `content_type` `image/jpeg|png|webp`, `size_bytes <= 10 MiB`, tối đa 6 file/review).
  2. `POST /api/v1/reviews/:reviewId/media/complete` (xác minh object HEAD/checksum/type/size và chuyển `status` sang `READY`).
  3. Cấu hình S3/MinIO adapter (`S3_ENABLED=true` khi sẵn sàng).

### 2.2. Seller Reply (`src/reply/reply.service.ts`)
- **Hiện trạng:** Không có `ReplyController`. `ReplyService.create()`, `update()`, `remove()` đều ném `NotImplementedException`.
- **Cần bổ sung:**
  1. `POST /api/v1/seller/reviews/:reviewId/reply` (1 reply/review, max 2000 ký tự, kiểm tra `SellerGuard` + `actor.shopScope` khớp `review.shop_id`).
  2. `PATCH /api/v1/seller/reviews/:reviewId/reply` (kiểm tra `version`, cập nhật `content`, tăng `version`).
  3. `DELETE /api/v1/seller/reviews/:reviewId/reply` (soft delete `status = DELETED`).

---

## 3. API cần bổ sung để đồng bộ dữ liệu Buyer (chưa có trong Spec lẫn Code)

| Endpoint đề xuất | Mục đích | Lý do cần thiết |
|---|---|---|
| `GET /api/v1/users/me/reviews` | Trả danh sách đánh giá của buyer đang đăng nhập (kèm `review_id`, `order_id`, `product_id`, `sku_id`, `rating`, `comment`, `version`, `created_at`, `edited_at`, `seller_reply`). | Hiện tại BE chỉ có `GET /products/:productId/reviews`. FE buộc phải lưu tạm `"Đã đánh giá"` trong `localStorage`, dẫn đến mất dữ liệu khi đổi trình duyệt/thiết bị và không lấy lại được `version` để Sửa/Xóa. |

---

## 4. Hạ tầng & Tích hợp liên dịch vụ còn thiếu

1. **Order Eligibility (`src/eligibility/eligibility.service.ts` & `src/kafka/`):**
   - `EligibilityService.verify` chỉ đọc collection `delivered_orders_cache`; nếu chưa có sẽ ném `503 REVIEW_DEPENDENCY_UNAVAILABLE`.
   - `KAFKA_ENABLED=false` trong `.env.example` và `src/kafka` mới chỉ có `kafka-producer.service.ts` — **chưa có Kafka consumer** lắng nghe sự kiện `order.delivered` từ `order-commerce-service` (cũng chưa có REST fallback).
2. **MongoDB Replica Set cho Transaction (`README.md` & `docker-compose.yml`):**
   - `ReviewService.create`, `update`, `remove` đều chạy trong `session.withTransaction(...)`, bắt buộc MongoDB phải chạy Replica Set.
   - `docker-compose.yml` local hiện chạy MongoDB standalone, dẫn đến mọi thao tác ghi (`POST`/`PATCH`/`DELETE`) sẽ lỗi nếu không cấu hình replica set.
3. **API Gateway (Kong DB-less):**
   - Chưa có repository Gateway triển khai trong `ecommerce-taca`. Cần cấu hình route `/api/v1/products/{productId}/reviews`, `/api/v1/reviews/**`, `/api/v1/seller/reviews/**` (`strip_path = false`) và plugin `taca-jwt` để strip `X-User-*` từ client rồi inject `X-User-ID`, `X-User-Roles`, `X-User-Permissions`, `X-User-Shop-Scope`.
