# Search Service API Specification

> **Dịch vụ Upstream:** `search-service` (NestJS + OpenSearch/Elasticsearch, `ecommerce-taca/search-service@main`)  
> **Prefix Gateway:** `/api/v1/products/search`, `/api/v1/search/suggest`, `/api/v1/admin/search/**`  
> **Nguồn đối chiếu:** `ecommerce-taca/search-service@main` (`search.controller.ts`, `admin-reindex.controller.ts`, `error-codes.ts`, `reindex/enums.ts`)

---

## 1. Public Storefront Search & Suggest

### 1.1 `GET /api/v1/products/search`
- **Quyền:** Public
- **Query Params (strict `ValidationPipe` — BE trả `400` khi vượt giới hạn, không tự clamp):**
  - `q`: Từ khóa tìm kiếm (tối đa **200 ký tự**)
  - `category_id`: UUID danh mục
  - `shop_id`: UUID gian hàng *(tùy chọn — dùng khi lọc/tìm trong shop)*
  - `brand`: Tên thương hiệu
  - `min_price`, `max_price`: Giá VND (`0 .. 10^12`, yêu cầu `min_price <= max_price`)
  - `attribute[<key>]`: Bộ lọc thuộc tính động theo `meta.facets.attributes`
  - **Lưu ý:** Không gửi `in_stock` lên query param (BE strict `ValidationPipe` trả `400 SEARCH_INVALID_INPUT`).
  - `sort`: `relevance` | `price_asc` | `price_desc` | `newest` | `rating_desc` *(không gửi `popular`, `sales`, `top_sales`)*
  - `page` (số nguyên >= 1), `size` (1..100 — **không gửi `limit`**), ràng buộc `page * size <= 10000`
- **Response `200 OK`:**
  ```json
  {
    "data": [
      {
        "product_id": "prd-01912f31",
        "title": "Apple iPhone 16 Pro Max 256GB",
        "price_min": 29490000,
        "price_max": 34990000,
        "rating_avg": 4.9,
        "rating_count": 320,
        "in_stock": true
      }
    ],
    "meta": {
      "page": 1,
      "size": 20,
      "total": 142,
      "total_pages": 8,
      "facets": {
        "brand": [{ "value": "Apple", "count": 85 }],
        "category": [{ "value": "cat-uuid", "count": 120 }],
        "price": [{ "from": 0, "to": 5000000, "count": 12 }],
        "attributes": {
          "color": [{ "value": "Đen", "count": 40 }]
        }
      }
    }
  }
  ```

### 1.2 `GET /api/v1/search/suggest`
- **Quyền:** Public
- **Query Params:**
  - `prefix`: Chuỗi gợi ý (**bắt buộc**, độ dài `1..100` — **không gửi `q`**)
  - `limit`: Số gợi ý (1..20 — **không gửi `size`**)
- **Response `200 OK`:** Trả danh sách gợi ý phân theo loại (`PRODUCT`, `BRAND`, `QUERY`).

---

## 2. Quản Trị Chỉ Mục Tìm Kiếm (Admin Phase 3B)

- **RBAC (`RolesGuard`):** Chỉ chấp nhận `SUPER_ADMIN` hoặc `SEARCH_ADMIN` *(không mở cho `ADMIN` hay `CATALOG_ADMIN`)*.
- **Step-Up MFA:** Các endpoint ghi (`POST /reindex`, `POST /reindex/{jobId}/cancel`) bắt buộc gửi header `X-MFA-Step-Up` hợp lệ (từ `StepUpMfaModal` với `skipAlreadyVerified`).

### 2.1 `GET /api/v1/admin/search/status`
- Trả thông tin vận hành chỉ mục: `active_index`, `alias`, `mapping_version`, `document_count`, `consumer_lag` (**Object `Record<string, number>`** theo partition/topic — FE cộng tổng các giá trị số, không ép `Number(consumer_lag)` trực tiếp), `dlq_count`, `reindex_state`, `last_event_at`.

### 2.2 `POST /api/v1/admin/search/reindex`
- **Request Body (`ReindexRequestDto`):**
  ```json
  {
    "source": "KAFKA_REPLAY",
    "mapping_version": 1,
    "reason": "Đồng bộ lại giá và tồn kho sau chiến dịch khuyến mãi"
  }
  ```
  - `source`: `KAFKA_REPLAY` | `INDEX_COPY`
  - `mapping_version`: BE hiện ràng buộc `@Equals(1)`
  - `reason`: 3..200 ký tự

### 2.3 `GET /api/v1/admin/search/reindex/{jobId}`
- Theo dõi tiến độ đồng bộ: `job_id`, `state`, `processed_count`, `total_estimate`, `failed_count`, `target_index`, `error_code`.
- **7 `ReindexState` chuẩn BE:** `IDLE` | `REQUESTED` | `RUNNING` | `VALIDATING` | `SWAPPED` | `CANCELLED` | `FAILED`.

### 2.4 `POST /api/v1/admin/search/reindex/{jobId}/cancel`
- Dừng tiến trình đang chạy (`REQUESTED` | `RUNNING` | `VALIDATING`).

---

## 3. Mã Lỗi Chuẩn (`9 SEARCH_*` + `6 REINDEX_*`)

| Code | Ý nghĩa |
| :--- | :--- |
| `SEARCH_INVALID_INPUT` | Query param không hợp lệ (`min > max`, `page * size > 10000`, `size > 100`) |
| `SEARCH_QUERY_TOO_LONG` | Từ khóa `q` vượt quá 200 ký tự |
| `SEARCH_UNAVAILABLE` | Cụm tìm kiếm tạm thời không khả dụng |
| `SEARCH_TIMEOUT` | Truy vấn quá thời gian phản hồi |
| `SEARCH_INDEX_NOT_READY` | Chỉ mục đang khởi tạo |
| `SEARCH_ADMIN_FORBIDDEN` | Không có quyền `SEARCH_ADMIN`/`SUPER_ADMIN` hoặc thiếu `X-MFA-Step-Up` |
| `SEARCH_REINDEX_CONFLICT` | Đang có job đồng bộ khác đang chạy |
| `SEARCH_REINDEX_NOT_FOUND` | Không tìm thấy `job_id` |
| `SEARCH_INTERNAL_ERROR` | Lỗi nội bộ |
| `REINDEX_GATE_COUNT_MISMATCH` | Số bản ghi chỉ mục mới không khớp nguồn |
| `REINDEX_GATE_VERSION_REGRESSION` | Phát hiện dữ liệu chỉ mục mới cũ hơn hiện tại |
| `REINDEX_GATE_SMOKE_FAILED` | Truy vấn kiểm thử mẫu sau đồng bộ thất bại |
| `REINDEX_SOURCE_UNAVAILABLE` | Nguồn dữ liệu đồng bộ không khả dụng |
| `REINDEX_TIMEOUT` | Quá thời gian cho phép |
| `REINDEX_WORKER_ERROR` | Lỗi nội bộ worker đồng bộ |
