# Checkout & Voucher Service API Specification

> **Dịch vụ Upstream:** `checkout-service` (Spring Boot / Java 25)  
> **Prefix Gateway:** `/api/v1/checkout/**`, `/api/v1/vouchers/**`, `/api/v1/seller/vouchers/**`, `/api/v1/admin/vouchers/**`  
> **Nguồn đối chiếu:** `ecommerce-taca/checkout-service@develop` & `ecommerce-taca/docs@main/checkout-docs/docs/api/checkout.md`

---

## 1. Quy ước chung

- **Base Path**: `/api/v1` (mọi request đi qua API Gateway; tuyến `/api/v1/internal/**` và `/health/**` là internal-only, Frontend không bao giờ gọi).
- **Money**: Số nguyên VND (`currency = "VND"`), không dùng float. Thuế VAT (`tax`) đã bao gồm trong `subtotal` — tuyệt đối không cộng đè lên `grand_total`.
- **Timestamp**: ISO-8601 UTC (`Instant`).
- **Pagination**: `page` (từ 1), `size` (mặc định 20, tối đa 100).
- **Idempotency**: Header `Idempotency-Key` bắt buộc cho `POST /checkout` và toàn bộ mutation voucher (`POST`/`PUT`/`DELETE`). Hash của `POST /checkout` bao gồm cả `quote_token` → khi đổi `quote_token` bắt buộc sinh key mới; khi retry lỗi mạng / `5xx` / `409 CHECKOUT_IN_PROGRESS` với cùng payload + `quote_token` thì giữ nguyên key.
- **Actor & MFA Headers**: API Gateway inject `X-User-ID`, `X-User-Roles`, `X-User-Permissions`, `X-User-Shop-Scope`, `X-MFA-Step-Up`. Mutation của Admin yêu cầu quyền `VOUCHER_MANAGE` và xác thực Step-Up MFA.

---

## 2. Danh sách Endpoints (Public qua Gateway)

| # | Method & Path | Quyền | Mục đích |
| ---: | :--- | :--- | :--- |
| 1 | `GET /api/v1/checkout/shipping-fee` | Buyer | Tạm tính phí vận chuyển theo shop/địa chỉ/items (FE ưu tiên dùng `POST /checkout/preview`). |
| 2 | `POST /api/v1/checkout/preview` | Buyer | Tạm tính tổng tiền, giảm giá 3-slot, VAT, `warnings[]`, `quote_token`, `expires_at`. Không reserve kho. |
| 3 | `POST /api/v1/checkout` | Buyer + `Idempotency-Key` | Thực thi Saga đặt hàng (giữ voucher → reserve kho → tạo đơn ở `order-service`). |
| 4 | `GET /api/v1/checkout/{checkoutGroupId}/status` | Buyer | Tra cứu trạng thái Saga (`INITIATED`, `RESERVED`, `ORDERS_CREATED`, `FAILED`, `COMPENSATED`) và `payment_next_action` sau `RETRY_LATER`. |
| 5 | `GET /api/v1/vouchers` | Public (Auth tùy chọn) | Danh sách voucher khả dụng (`scope`, `cart_id`, `item_ids`, `page`, `size`). Không gửi `product_id` ở Live mode. |
| 6 | `GET /api/v1/vouchers/validate` | Buyer | Kiểm tra 1 mã nhập tay theo `code`, `cart_id` (bắt buộc), `item_ids?`, `shop_id?`. Hỗ trợ `AMBIGUOUS_CODE` (`candidates[]`). |
| 7 | `GET /api/v1/vouchers/redemptions` | Buyer | Lịch sử voucher đã dùng và tổng tiết kiệm. |
| 8 | `GET /api/v1/seller/vouchers` | Seller | Danh sách voucher của gian hàng (`status`: `ACTIVE\|INACTIVE\|EXPIRED`, `code`, `page`, `size`). |
| 9 | `POST /api/v1/seller/vouchers` | Seller + `Idempotency-Key` | Tạo voucher gian hàng (`scope = SHOP`). |
| 10 | `PUT /api/v1/seller/vouchers/{voucherId}` | Seller + `Idempotency-Key` | Cập nhật voucher gian hàng (bắt buộc `version` optimistic locking). |
| 11 | `DELETE /api/v1/seller/vouchers/{voucherId}` | Seller + `Idempotency-Key` | Dừng phát hành voucher gian hàng (body `{ version }`). |
| 12 | `GET /api/v1/admin/vouchers` | Admin (`VOUCHER_MANAGE`) | Danh sách voucher toàn sàn (`status`, `scope`, `code`, `page`, `size`). |
| 13 | `POST /api/v1/admin/vouchers` | Admin (`VOUCHER_MANAGE` + 2FA) | Tạo voucher `PLATFORM` hoặc `FREESHIP`. |
| 14 | `PUT /api/v1/admin/vouchers/{voucherId}` | Admin (`VOUCHER_MANAGE` + 2FA) | Cập nhật voucher toàn sàn (bắt buộc `version`). |
| 15 | `DELETE /api/v1/admin/vouchers/{voucherId}` | Admin (`VOUCHER_MANAGE` + 2FA) | Dừng phát hành voucher toàn sàn (body `{ version }`). |

---

## 3. Chi tiết Payload & State Machine

### 3.1 `POST /api/v1/checkout/preview`
- **Strict Request Body**:
  ```json
  {
    "cart_id": "cart-01912f80",
    "selected_item_ids": ["item-1", "item-2"],
    "address_id": "addr-01912f10",
    "voucher_ids": ["vch-shop-1", "vch-platform-1", "vch-freeship-1"]
  }
  ```
- **Response `200`**: Trả về `shops[]`, `summary` (`subtotal`, `shipping_fee`, `discount`, `tax`, `grand_total`, `currency`), `warnings[]` (`PRICE_CHANGED`, `STOCK_LOW`, `ITEM_UNAVAILABLE`, `VOUCHER_NOT_APPLICABLE`), `quote_token` (HMAC-signed), `expires_at`.

### 3.2 `POST /api/v1/checkout`
- **Headers**: `Idempotency-Key` (bắt buộc, `[A-Za-z0-9._:-]{1,128}`).
- **Strict Request Body** (không gửi thêm `note`, `voucher_codes`, `items_digest`):
  ```json
  {
    "cart_id": "cart-01912f80",
    "selected_item_ids": ["item-1", "item-2"],
    "address_id": "addr-01912f10",
    "payment_method": "VNPAY",
    "voucher_ids": ["vch-shop-1", "vch-platform-1"],
    "quote_token": "<signed-preview-token>"
  }
  ```
- **Quy tắc 3-slot Voucher**: Tối đa `1 PLATFORM` + `1 FREESHIP` + `1 SHOP` cho **mỗi `shop_id`** trong `selected_item_ids`.
- **Response `201`**:
  - **VNPAY**: `orders[].status = "PENDING_PAYMENT"`, `payment_status = "PENDING"`, `payment_next_action.type = "VNPAY_QR"` (hoặc `"RETRY_LATER"` khi payment-wallet tạm bận).
  - **COD**: `orders[].status = "PENDING_INVENTORY"`, `payment_status = "PENDING_COD"`, `payment_next_action.type = "NONE"`.

### 3.3 `GET /api/v1/checkout/{checkoutGroupId}/status`
- **Trạng thái Saga (`status`)**: `INITIATED` | `RESERVED` | `ORDERS_CREATED` | `FAILED` | `COMPENSATED`.
- Nếu `FAILED` hoặc `COMPENSATED`: đơn đã tự hủy (nhả kho/voucher), UI thông báo và mời đặt lại.

### 3.4 Voucher Management (Seller & Admin)
- **Seller DTO**: `{ code, title?, discount_type: "FIXED"|"PERCENT", value, max_discount_amount?, min_order, usage_limit, starts_at, expires_at, version? }` (`title <= 128` ký tự).
- **Admin DTO**: Thêm `scope: "PLATFORM"|"FREESHIP"`. Khi `scope === "FREESHIP"`, dùng `discount_type: "FREESHIP"|"PERCENT"`.
- Khi voucher đã có lượt dùng (`used_count > 0`), không được đổi `code` (BE trả `409 CHECKOUT_VOUCHER_CODE_LOCKED`).

---

## 4. Mã lỗi nghiệp vụ (`CHECKOUT_*`)

Tất cả mã lỗi đều được đăng ký tại `shared/utils/error-registry.js`:
`CHECKOUT_INVALID_INPUT`, `CHECKOUT_UNAUTHENTICATED`, `CHECKOUT_FORBIDDEN`, `CHECKOUT_CART_EMPTY`, `CHECKOUT_PRODUCT_UNAVAILABLE`, `CHECKOUT_PRICE_CHANGED`, `CHECKOUT_STOCK_UNAVAILABLE`, `CHECKOUT_RESERVATION_EXPIRED`, `CHECKOUT_VOUCHER_INVALID`, `CHECKOUT_VOUCHER_SLOT_CONFLICT`, `CHECKOUT_VOUCHER_LIMIT_REACHED`, `CHECKOUT_ADDRESS_INVALID`, `CHECKOUT_IN_PROGRESS`, `CHECKOUT_IDEMPOTENCY_CONFLICT`, `CHECKOUT_DEPENDENCY_UNAVAILABLE`, `CHECKOUT_INTERNAL_ERROR`, `CHECKOUT_COD_UNAVAILABLE`, `CHECKOUT_SHOP_WAREHOUSE_MISSING`, `CHECKOUT_GROUP_NOT_FOUND`, `CHECKOUT_VOUCHER_CODE_EXISTS`, `CHECKOUT_VOUCHER_CODE_LOCKED`, `CHECKOUT_FAILED`.
