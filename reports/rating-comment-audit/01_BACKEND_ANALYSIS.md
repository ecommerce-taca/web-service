# 01 — PHÂN TÍCH BACKEND (`rating-comment-service`)

- **Repository:** `https://github.com/ecommerce-taca/rating-comment-service`
- **Branch:** `develop`
- **Commit SHA:** `06c0c83840f731d01e10b0ba17569c2466624dbf` (`feat: implement rating comment service`, 2026-11-08)
- **Tech Stack:** NestJS 11, TypeScript 5.7, MongoDB / Mongoose 8, `class-validator`, `kafkajs` (disabled by default)
- **API Prefix:** `/api/v1` (ngoại trừ `health/live`, `health/ready` trong `src/main.ts:14`)

---

## 1. Cấu trúc & Trạng thái Triển khai Thực tế

Kiểm tra toàn bộ thư mục `src/` cho thấy service mới chỉ triển khai **1 business controller** (`ReviewController`) và **1 health controller** (`HealthController`). Các module `ReplyModule` và `MediaModule` chỉ mới là stub ném `NotImplementedException`:

| Module | File chính | Trạng thái thực tế |
|---|---|---|
| **Review** | `src/review/review.controller.ts`, `src/review/review.service.ts` | **Đã triển khai** 4 endpoint (`GET`, `POST`, `PATCH`, `DELETE`) |
| **Eligibility** | `src/eligibility/eligibility.service.ts` | **Đã triển khai** kiểm tra qua `DeliveredOrderCache` (đồng bộ từ Kafka `order.delivered`) |
| **Aggregate** | `src/aggregate/aggregate.service.ts`, `ReviewService.recomputeAggregate` | **Đã triển khai** tính `avg`, `count`, `distribution` (`1..5`) |
| **Reply** | `src/reply/reply.service.ts` | **Chưa triển khai** — không có Controller; `create()`, `update()`, `remove()` đều ném `NotImplementedException` |
| **Media** | `src/media/media.service.ts` | **Chưa triển khai** — không có Controller; `createUploadUrl()`, `completeUpload()` đều ném `NotImplementedException` |
| **Observability** | `src/observability/health/health.controller.ts` | **Đã triển khai** `GET /health/live` và `GET /health/ready` |
| **Security** | `src/security/context/actor-context.decorator.ts`, `src/security/guards/*` | Đọc actor từ Gateway headers (`X-User-ID`, `X-User-Roles`, `X-User-Permissions`, `X-User-Shop-Scope`) |

---

## 2. Danh sách API Thực tế & Đặc tả Contract

### 2.1. `GET /api/v1/products/:productId/reviews`
- **Controller / Method:** `ReviewController.list` (`src/review/review.controller.ts:15-23`)
- **Auth:** Public (`@OptionalActor()`, không bắt buộc đăng nhập)
- **Query Params (`ListReviewsQueryDto` — `src/review/dto/list-reviews-query.dto.ts:5-31`):**
  - `rating?: number` (int, 1–5)
  - `with_media?: boolean`
  - `page: number = 1` (int, min 1)
  - `size: number = 20` (int, min 1, max `100`)
  - `sort: 'newest' | 'rating_desc' = 'newest'`
- **Response (`200 OK`):**
  ```json
  {
    "data": {
      "aggregate": {
        "avg": 0,
        "count": 0,
        "distribution": { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 }
      },
      "reviews": [
        {
          "review_id": "string (UUIDv7)",
          "product_id": "string",
          "sku_id": "string",
          "variant_label": "string | undefined",
          "rating": 5,
          "comment": "string | undefined",
          "media": [
            { "media_id": "string", "url": "string", "type": "IMAGE", "status": "READY" }
          ],
          "author": { "display_name": "string", "avatar_url": null },
          "is_verified_purchase": true,
          "created_at": "ISO-8601 Date",
          "edited_at": "ISO-8601 Date | null"
        }
      ]
    },
    "meta": {
      "request_id": "string",
      "page": 1,
      "size": 20,
      "total": 0,
      "total_pages": 0
    }
  }
  ```
- **Sai lệch đáng chú ý giữa Code và Tài liệu (`docs/api/rating-comment.md`):**
  1. **Bug logic sort (`src/review/review.service.ts:52-55`):** `sortOptions` kiểm tra biến filter `rating` (`rating ? { rating: -1, created_at: -1 } : { created_at: -1 }`) thay vì kiểm tra `sort === 'rating_desc'`. Tham số `sort` bị bỏ qua hoàn toàn.
  2. **Điều kiện trả về `media` (`src/review/review.service.ts:78-84`):** Backend chỉ map `media` khi `with_media=true`; nếu không truyền `with_media=true`, trường `media` luôn trả về `[]` dù review có ảnh `READY`.
  3. **Thiếu `seller_reply` (`src/review/review.service.ts:98`):** Code ghi chú `// seller_reply is loaded separately for efficiency — omitted in list for now`, nên response thực tế không có `seller_reply`.

### 2.2. `POST /api/v1/products/:productId/reviews`
- **Controller / Method:** `ReviewController.create` (`src/review/review.controller.ts:26-34`)
- **Auth:** Authenticated Buyer (`@Actor()` yêu cầu header `X-User-ID` do Gateway inject)
- **Request Body (`CreateReviewDto` — `src/review/dto/create-review.dto.ts:5-26`):**
  - `order_id: string` (**bắt buộc**)
  - `sku_id: string` (**bắt buộc**)
  - `rating: number` (**bắt buộc**, int 1–5)
  - `comment?: string` (không bắt buộc, max `5000` ký tự)
  - `media_ids?: string[]` (không bắt buộc, max `6` phần tử)
  - *Lưu ý:* `ValidationPipe` bật `whitelist: true, forbidNonWhitelisted: true` (`src/main.ts:18-23`) — gửi thừa bất kỳ field nào sẽ bị trả `400 REVIEW_INVALID_INPUT`.
- **Business Rules (`src/review/review.service.ts:126-226`):**
  - Kiểm tra `EligibilityService.verify`: đơn hàng `order_id` phải có trong `delivered_orders_cache`, `buyer_user_id === actor.userId`, và `(productId, skuId)` phải nằm trong `items` của đơn hàng.
  - Ràng buộc duy nhất trong MongoDB (`src/review/schemas/review.schema.ts:75-78`): `{ order_id: 1, product_id: 1, buyer_user_id: 1 }`. Trùng trả `409 REVIEW_ALREADY_EXISTS`.
  - `is_verified_purchase` luôn được gán `true` ở server.
  - `status` mặc định `PUBLISHED` ngay lập tức (không qua hàng đợi kiểm duyệt).
  - Dùng MongoDB transaction (`session.withTransaction`) để ghi `Review`, cập nhật `RatingAggregate`, ghi `ReviewAudit` và `OutboxEvent`.
- **Response (`201 Created`):**
  ```json
  {
    "data": {
      "review_id": "string",
      "product_id": "string",
      "sku_id": "string",
      "rating": 5,
      "comment": "string | undefined",
      "status": "PUBLISHED",
      "is_verified_purchase": true,
      "version": 1,
      "created_at": "ISO-8601 Date",
      "aggregate": { "avg": 5, "count": 1, "distribution": { "1": 0, "2": 0, "3": 0, "4": 0, "5": 1 } }
    },
    "meta": { "request_id": "string" }
  }
  ```

### 2.3. `PATCH /api/v1/reviews/:reviewId`
- **Controller / Method:** `ReviewController.update` (`src/review/review.controller.ts:37-45`)
- **Auth:** Authenticated Buyer Owner (`review.buyer_user_id === actor.userId`, sai trả `403 REVIEW_FORBIDDEN`)
- **Request Body (`UpdateReviewDto` — `src/review/dto/update-review.dto.ts:4-25`):**
  - `version: number` (**bắt buộc**, int `>= 1` — optimistic concurrency control)
  - `rating?: number` (int 1–5)
  - `comment?: string` (max `5000`)
  - `media_ids?: string[]` (max `6`)
- **Business Rules (`src/review/review.service.ts:232-343`):**
  - Chỉ cho phép sửa trong vòng **30 ngày** kể từ `created_at` (`REVIEW_LIMITS.editWindowDays = 30`), quá hạn trả `409 REVIEW_EDIT_EXPIRED`.
  - Sai `version` trả `409 REVIEW_VERSION_CONFLICT`.
  - Tính lại `RatingAggregate` chỉ khi `rating` thay đổi.
- **Response (`200 OK`):** `{ data: { review_id, rating, comment, version, edited_at, aggregate? }, meta: { request_id } }`.

### 2.4. `DELETE /api/v1/reviews/:reviewId`
- **Controller / Method:** `ReviewController.remove` (`src/review/review.controller.ts:48-56`)
- **Auth:** Authenticated Buyer Owner
- **Request Body (`DeleteReviewDto` — `src/review/dto/list-reviews-query.dto.ts:33-40`):**
  - `version: number` (**bắt buộc**, int `>= 1`)
  - `reason?: string`
- **Business Rules (`src/review/review.service.ts:349-424`):**
  - Soft delete (`status = 'DELETED'`, `deleted_at = new Date()`), idempotent nếu đã `DELETED`.
  - Tính lại `RatingAggregate` và ghi `ReviewAudit` + `OutboxEvent`.
- **Response (`200 OK`):** `{ data: { review_id, status: "DELETED", aggregate }, meta: { request_id } }`.

### 2.5. Các endpoint trong tài liệu thiết kế nhưng CHƯA triển khai ở Backend
- `POST /api/v1/reviews/:reviewId/media/upload-url` (chưa có Controller, `MediaService.createUploadUrl` ném `NotImplementedException`)
- `POST /api/v1/reviews/:reviewId/media/complete` (chưa có Controller, `MediaService.completeUpload` ném `NotImplementedException`)
- `POST /api/v1/seller/reviews/:reviewId/reply` (chưa có Controller, `ReplyService.create` ném `NotImplementedException`)
- `PATCH /api/v1/seller/reviews/:reviewId/reply` (chưa có Controller, `ReplyService.update` ném `NotImplementedException`)
- `DELETE /api/v1/seller/reviews/:reviewId/reply` (chưa có Controller, `ReplyService.remove` ném `NotImplementedException`)

### 2.6. Chuẩn lỗi (`ReviewExceptionFilter` — `src/common/filters/http-exception.filter.ts`)
Mọi lỗi trả về dạng:
```json
{
  "error": {
    "code": "REVIEW_NOT_ELIGIBLE",
    "message": "string",
    "details": "unknown",
    "trace_id": "string"
  }
}
```
Các mã HTTP chính: `400` (`REVIEW_INVALID_INPUT`, `REVIEW_MEDIA_INVALID`), `401` (`REVIEW_UNAUTHENTICATED`), `403` (`REVIEW_FORBIDDEN`), `404` (`REVIEW_NOT_FOUND`), `409` (`REVIEW_NOT_ELIGIBLE`, `REVIEW_ALREADY_EXISTS`, `REVIEW_EDIT_EXPIRED`, `REVIEW_MEDIA_LIMIT_EXCEEDED`, `REVIEW_VERSION_CONFLICT`), `503` (`REVIEW_DEPENDENCY_UNAVAILABLE`), `500` (`REVIEW_INTERNAL_ERROR`).
