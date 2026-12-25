# Rating & Comment Service API Specification

> **Dịch vụ Upstream:** `rating-comment-service` (NestJS, `ecommerce-taca/rating-comment-service@develop`)  
> **Prefix Gateway:** `/api/v1/products/{productId}/reviews`, `/api/v1/reviews/**`, `/api/v1/admin/reviews/**`  
> **Nguồn đối chiếu:** `ecommerce-taca/rating-comment-service@develop` (`review.controller.ts`, `admin-review.controller.ts`, `http-exception.filter.ts`)

---

## 1. Endpoints Đang Hoạt Động Trên Backend

### 1.1 Public Product Reviews — `GET /api/v1/products/{productId}/reviews`
- **Quyền:** Public
- **Query Params (strict whitelist):**
  - `page` (>= 1), `size` (1..100 — **không gửi `limit`**)
  - `rating` (1..5), `with_media` (`true` | `false`), `sort` (`newest` | `rating_desc` | `rating_asc`)
- **Response `200 OK`:**
  ```json
  {
    "data": {
      "aggregate": {
        "avg": 4.8,
        "count": 124,
        "distribution": { "5": 100, "4": 15, "3": 5, "2": 2, "1": 2 }
      },
      "reviews": [
        {
          "review_id": "019363f2-7c00-7000-8000-000000000101",
          "product_id": "prd-01912f31",
          "order_id": "ord-01912f31",
          "author": {
            "display_name": "Nguyễn V***"
          },
          "rating": 5,
          "comment": "Sản phẩm đúng mô tả, giao hàng nhanh.",
          "media": [],
          "version": 1,
          "status": "PUBLISHED",
          "created_at": "2026-12-20T09:00:00Z",
          "edited_at": null
        }
      ]
    },
    "meta": { "page": 1, "size": 10, "total": 124, "total_pages": 13 }
  }
  ```

### 1.2 Buyer Create Review — `POST /api/v1/products/{productId}/reviews`
- **Điều kiện:** Đơn hàng đã `DELIVERED` (BE xác minh qua `DeliveredOrderCache`). Mỗi `(order_id, product_id)` chỉ được gửi 1 đánh giá (`409 REVIEW_ALREADY_EXISTS`).
- **Request Body:** `{ order_id, sku_id?, rating (1..5), comment (<= 5000 ký tự) }`
- **Response `201 Created`:** Trả `review_id`, `version`, `status: "PUBLISHED"`, `created_at`.

### 1.3 Buyer Edit Review — `PATCH /api/v1/reviews/{reviewId}`
- **Điều kiện:** Trong cửa sổ **30 ngày** kể từ `created_at` (`409 REVIEW_EDIT_EXPIRED`), bắt buộc kèm `version` (`409 REVIEW_VERSION_CONFLICT`).
- **Request Body:** `{ version, rating?, comment? }`

### 1.4 Buyer Delete Review — `DELETE /api/v1/reviews/{reviewId}`
- **Request Body:** `{ version }` (gửi qua `axios.delete(url, { data: { version } })`).
- **Response:** `200 OK` / `204 No Content`.

### 1.5 Admin Review Moderation Read (Phase 3B)
- **RBAC:** `SUPER_ADMIN`, `RISK_MANAGER`, `CATALOG_ADMIN`, `SUPPORT_VIEWER` *(không mở cho role `ADMIN` chung)*.
- `GET /api/v1/admin/reviews`: Query `status?` (`PUBLISHED` | `HIDDEN` | `DELETED`), `product_id?`, `shop_id?`, `rating?`, `from?`, `to?` (ISO-8601 UTC), `page`, `size` (1..100).
- `GET /api/v1/admin/reviews/{reviewId}`: Xem chi tiết đánh giá kèm metadata kiểm duyệt.

---

## 2. Chức Năng BE Chưa Mở (Known BE Gaps — Không Tự Bịa Workaround)

- `GET /api/v1/users/me/reviews`: Chưa triển khai trên BE (FE chỉ hiển thị danh sách đã gửi theo `user_id` an toàn cục bộ hoặc từ đơn hàng đã giao, xóa sạch khi đăng xuất).
- `POST /api/v1/reviews/{reviewId}/media/upload-url` & `/complete`: `MediaService` hiện throw `501 NotImplementedException`.
- `POST/PATCH/DELETE /api/v1/seller/reviews/{reviewId}/reply`: `ReplyService` hiện throw `501 NotImplementedException` (Seller Web chưa bật UI phản hồi là khớp BE).

---

## 3. Mã Lỗi Chuẩn (`14 mã REVIEW_*`)

| HTTP | Code | Ý nghĩa |
| :--- | :--- | :--- |
| `400` | `REVIEW_INVALID_INPUT` | Dữ liệu đánh giá hoặc query param không hợp lệ |
| `400` | `REVIEW_MEDIA_INVALID` | Tệp hình ảnh đính kèm không hợp lệ |
| `401` | `REVIEW_UNAUTHENTICATED` | Chưa đăng nhập |
| `403` | `REVIEW_FORBIDDEN` | Không có quyền thao tác hoặc xem chi tiết quản trị |
| `404` | `REVIEW_NOT_FOUND` | Không tìm thấy đánh giá |
| `404` | `REVIEW_REPLY_NOT_FOUND` | Không tìm thấy phản hồi đánh giá |
| `409` | `REVIEW_NOT_ELIGIBLE` | Đơn hàng chưa ở trạng thái `DELIVERED` |
| `409` | `REVIEW_ALREADY_EXISTS` | Đã đánh giá sản phẩm trong đơn này |
| `409` | `REVIEW_EDIT_EXPIRED` | Quá hạn 30 ngày chỉnh sửa |
| `409` | `REVIEW_REPLY_ALREADY_EXISTS` | Đánh giá đã có phản hồi người bán |
| `409` | `REVIEW_MEDIA_LIMIT_EXCEEDED` | Vượt quá 6 ảnh đính kèm |
| `409` | `REVIEW_VERSION_CONFLICT` | Xung đột phiên bản lạc quan |
| `503` | `REVIEW_DEPENDENCY_UNAVAILABLE` | Hệ thống đồng bộ đơn hàng tạm gián đoạn |
| `500` | `REVIEW_INTERNAL_ERROR` | Lỗi nội bộ |
