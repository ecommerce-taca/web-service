# Notification Service API Specification

> **Dịch vụ Upstream:** `notification-service` (NestJS, `ecommerce-taca/notification-service@develop`)  
> **Prefix Gateway:** `/api/v1/notifications/**`, `/api/v1/admin/notifications/**`  
> **Nguồn đối chiếu:** `ecommerce-taca/notification-service@develop` (`notifications.controller.ts`, `preferences.controller.ts`, `admin.controller.ts`, `error-code.ts`)

---

## 1. Enum Chuẩn Backend

### 1.1 `NotificationCategory` (8 loại)
- `ORDER` · `PAYMENT` · `SHIPMENT` · `REVIEW` · `CONVERSATION` · `SHOP` · `MARKETING` · `SECURITY`

### 1.2 `NotificationChannel` (2 kênh)
- `IN_APP` · `EMAIL`
> **Lưu ý:** Backend hiện chưa hỗ trợ `SMS` hay `PUSH` trong preference matrix.

### 1.3 `PreferenceStatus`
- `ENABLED` (mặc định nếu chưa có bản ghi ghi đè trong DB)
- `DISABLED` (bị từ chối `403 NOTIFICATION_PREFERENCE_LOCKED` đối với danh mục `SECURITY`)

### 1.4 `ReferenceType` (6 loại deep-link)
- `ORDER` · `PAYMENT` · `SHIPMENT` · `REVIEW` · `CONVERSATION` · `SHOP`

---

## 2. Endpoints Người Dùng (Buyer / Seller / Admin đã đăng nhập)

### 2.1 `GET /api/v1/notifications`
Lấy hộp thư thông báo in-app của người dùng hiện tại.
- **Query Params:**
  - `read_status`: `UNREAD` | `READ` *(tùy chọn; không gửi `ALL` hay `status`)*
  - `category`: thuộc 8 `NotificationCategory` *(tùy chọn)*
  - `page` (>= 1, mặc định `1`), `size` (1..100, mặc định `20`)
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "notification_id": "019363f2-7c00-7000-8000-000000000010",
        "category": "ORDER",
        "title": "Đơn hàng đã được xác nhận",
        "body": "Người bán đang chuẩn bị giao đơn hàng của bạn.",
        "read": false,
        "reference": { "type": "ORDER", "id": "ord-01912f31" },
        "created_at": "2026-12-25T10:00:00Z",
        "read_at": null
      }
    ],
    "meta": { "page": 1, "size": 20, "total": 1, "total_pages": 1 }
  }
  ```

### 2.2 `GET /api/v1/notifications/unread-count`
- **Response `200 OK`:** `{ "data": { "unread_count": 3 } }`

### 2.3 `PATCH /api/v1/notifications/{notificationId}/read`
- Đánh dấu đã đọc 1 thông báo (luôn `encodeURIComponent(notificationId)`).
- **Response `200 OK`:** `{ "data": { "notification_id": "...", "status": "READ", "read_at": "..." } }`

### 2.4 `PATCH /api/v1/notifications/read-all`
- Đánh dấu đã đọc tất cả thông báo chưa đọc của người dùng hiện tại.
- **Response `200 OK`:** `{ "data": { "updated_count": 3 } }`

### 2.5 `GET /api/v1/notifications/preferences`
- **Lưu ý quan trọng:** BE chỉ trả các dòng preference đã từng được người dùng ghi đè. Với tài khoản mới BE trả `data: []` — Frontend phải hydrate đủ ma trận mặc định `ENABLED` cho 8 `NotificationCategory × 2 NotificationChannel`, trong đó `SECURITY` bị khóa (`locked: true`).

### 2.6 `PUT /api/v1/notifications/preferences`
- **Request Body (phẳng — mỗi lần cập nhật 1 cặp `channel` + `category`):**
  ```json
  {
    "channel": "EMAIL",
    "category": "MARKETING",
    "status": "DISABLED"
  }
  ```
- **Response `200 OK`:** Trả lại bản ghi preference đã cập nhật. Gửi `SECURITY` với `DISABLED` sẽ bị từ chối `403 NOTIFICATION_PREFERENCE_LOCKED`.

---

## 3. Endpoints Quản Trị (Admin Phase 3B)

### 3.1 `GET /api/v1/admin/notifications/deliveries`
- **RBAC (`AdminGuard`):** `SUPER_ADMIN`, `RISK_MANAGER`, `CATALOG_ADMIN`, `FINANCE_OPS`, `SUPPORT_VIEWER` *(không mở cho role `ADMIN` chung)*.
- **Query Params:**
  - `channel`: `IN_APP` | `EMAIL`
  - `status`: `PENDING` | `SENT` | `FAILED` | `RETRY_EXHAUSTED` | `SKIPPED`
  - `template`: exact-match theo 12 `template_key` của BE (`order_created`, `order_confirmed`, `order_shipped`, `order_delivered`, `order_cancelled`, `payment_succeeded`, `payment_failed`, `refund_succeeded`, `kyc_approved`, `kyc_rejected`, `kyc_needs_info`, `security_alert`)
  - `recipient_hash`: chuỗi hash ẩn danh người nhận
  - `from`, `to`: **ISO-8601 UTC** (`YYYY-MM-DDTHH:mm:ss.sssZ`)
  - `page`, `size` (1..100)
- **Response `200 OK`:** Danh sách bản ghi giao nhận gồm `delivery_id`, `template_key`, `channel`, `status`, `provider_status`, `attempts`, `error_code`, `recipient_hash`, `created_at`.

---

## 4. Mã Lỗi Chuẩn (`error-code.ts` — 11 mã)

| HTTP | Code | Ý nghĩa |
| :--- | :--- | :--- |
| `400` | `NOTIFICATION_INVALID_INPUT` | Dữ liệu truy vấn hoặc cài đặt không hợp lệ |
| `401` | `NOTIFICATION_UNAUTHENTICATED` | Chưa xác thực JWT |
| `403` | `NOTIFICATION_FORBIDDEN` | Thiếu quyền quản trị hoặc phạm vi |
| `403` | `NOTIFICATION_PREFERENCE_LOCKED` | Cố tắt danh mục `SECURITY` bắt buộc |
| `404` | `NOTIFICATION_NOT_FOUND` | Không tìm thấy thông báo |
| `409` | `NOTIFICATION_TEMPLATE_NOT_FOUND` | Không tìm thấy mẫu thông báo |
| `409` | `NOTIFICATION_CHANNEL_DISABLED` | Kênh thông báo đang bị tắt |
| `409` | `NOTIFICATION_IDEMPOTENCY_CONFLICT` | Xung đột khóa idempotency |
| `502/503` | `NOTIFICATION_PROVIDER_UNAVAILABLE` | Nhà cung cấp gửi thông báo gián đoạn |
| `502` | `NOTIFICATION_DELIVERY_FAILED` | Gửi thông báo thất bại |
| `500` | `NOTIFICATION_INTERNAL_ERROR` | Lỗi hệ thống nội bộ |
