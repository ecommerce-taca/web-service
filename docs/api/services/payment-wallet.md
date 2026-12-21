# Payment & Wallet Service API Specification

> **Dịch vụ Upstream:** `payment-wallet-service` (nhánh `main` — `ecommerce-taca/payment-wallet-service`)  
> **Prefix Gateway:** `/api/v1/payments/**`, `/api/v1/seller/wallet/**`, `/api/v1/seller/revenue`, `/api/v1/seller/payouts`, `/api/v1/admin/fees`, `/api/v1/admin/taxes`, `/api/v1/admin/payments/reconciliation`, `/api/v1/admin/settlements/**`, `/api/v1/admin/finance/summary/**`  
> **Quy tắc bất biến:** Mọi lời gọi từ Frontend Web/Mobile đều phải đi qua **API Gateway** (`/api/v1`) và tuân thủ Strict DTO của Backend.

---

## 1. Quy ước Chung & Phân quyền

- **Request Header bắt buộc tại Gateway:** `X-Request-ID` (Gateway tự gắn hoặc client truyền).
- **Idempotency:** Các thao tác ghi tài chính (`POST /payments/{paymentId}/refunds`) bắt buộc gắn `Idempotency-Key`.
- **RBAC (`SecurityRoles.java` & `FinanceOpsPolicy.java`):**
  - Nhóm Seller: yêu cầu vai trò `SELLER` kèm phạm vi gian hàng (`shopScope`).
  - Nhóm Admin Finance / Fees / Taxes / Settlements / Reconciliation / Refund: yêu cầu **đúng vai trò `FINANCE_OPS`** (Backend không tự cấp quyền cho `SUPER_ADMIN` nếu token không chứa `FINANCE_OPS`).
  - **2FA Step-Up (`MfaStepUpPolicy.java`):** Các thao tác cấu hình hoặc ghi tài chính (`PUT /admin/fees`, `PUT /admin/taxes`, `POST /admin/settlements/{batchId}/retry`, `POST /payments/{paymentId}/refunds`) yêu cầu header `X-MFA-Step-Up`. Khi thiếu hoặc chưa xác thực, Backend trả **HTTP `401`** với mã lỗi **`AUTH_MFA_REQUIRED`** (không được làm mới token hoặc đăng xuất).
- **Trạng thái thanh toán (`PaymentStatus.java`):**
  `PENDING` | `PENDING_COD` | `SUCCESS` | `FAILED` | `EXPIRED` | `PARTIALLY_REFUNDED` | `REFUNDED`

---

## 2. Thanh toán & Hoàn tiền (`PaymentController.java`)

### 2.1 `POST /api/v1/payments` *(Nội bộ `ORDER_COMMERCE` — FE không gọi trực tiếp)*
- Được `checkout-service` gọi nội bộ khi tạo phiên thanh toán. Frontend nhận `payment_id`, `payment_url`, `expires_at` từ response của `POST /api/v1/checkout`.

### 2.2 `GET /api/v1/payments/{paymentId}`
- **Quyền:** Chủ sở hữu đơn hàng (Buyer) hoặc Admin có quyền xem (`PaymentVisibilityPolicy`).
- **Path param:** `paymentId` (bắt buộc định dạng UUID hợp lệ).
- **Response `200` (`GetPaymentData.java`):**
  ```json
  {
    "data": {
      "payment_id": "01912fa1-0000-7000-8000-000000000001",
      "checkout_group_id": "01912fa0-0000-7000-8000-000000000001",
      "status": "SUCCESS",
      "method": "VNPAY",
      "amount": 1094000,
      "currency": "VND",
      "captured_amount": 1094000,
      "refunded_amount": 0,
      "expires_at": "2026-12-20T15:15:00Z",
      "paid_at": "2026-12-20T15:02:10Z",
      "orders": [
        {
          "order_id": "01912fa2-0000-7000-8000-000000000001",
          "shop_id": "01912f31-0000-7000-8000-000000000001",
          "merchandise_amount": 1064000,
          "shipping_fee": 30000,
          "amount": 1094000
        }
      ]
    },
    "meta": { "request_id": "..." }
  }
  ```
- **Lưu ý:** Endpoint này **không** trả về `qr_payload` hay `payment_url`; FE dùng để polling trạng thái giao dịch (2.5s → 5s → 10s, dừng ngay khi đạt trạng thái kết thúc hoặc `PENDING_COD`).

### 2.3 `POST /api/v1/payments/{paymentId}/refunds`
- **Quyền:** `FINANCE_OPS` (hoặc nội bộ `ORDER_COMMERCE`) + `X-MFA-Step-Up`.
- **Headers:** `Idempotency-Key` (bắt buộc), `X-MFA-Step-Up`.
- **Body (`RequestRefundRequest.java`):**
  ```json
  {
    "amount": 1094000,
    "reason": "Khách hàng hủy đơn / đối soát hoàn hàng"
  }
  ```
- **Response `202 Accepted` (`RequestRefundData.java`):** `{ refund_id, payment_id, amount, currency, status }`.

---

## 3. Ví & Tài chính Người bán (`Seller*Controller.java`)

### 3.1 `GET /api/v1/seller/wallet`
- **Response `200` (`SellerWalletData.java`):**
  ```json
  {
    "data": {
      "wallet_id": "uuid",
      "shop_id": "uuid",
      "available_balance": 42800000,
      "pending_balance": 5200000,
      "currency": "VND",
      "status": "ACTIVE",
      "as_of": "2026-12-20T15:00:00Z"
    }
  }
  ```

### 3.2 `GET /api/v1/seller/wallet/ledger`
- **Query params:** `page` (mặc định `1`), `size` (mặc định `20`), `type` (tùy chọn), `from` (ISO-8601 UTC `Instant`), `to` (ISO-8601 UTC `Instant`, exclusive).
- **Response `200` (`SellerLedgerData.java`):** Danh sách `{ entry_id, posting_id, entry_type, amount, balance_after, reference, description, created_at }` kèm `meta: { page, size, total, total_pages }`.

### 3.3 `GET /api/v1/seller/revenue`
- **Query params (BẮT BUỘC):** `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `granularity` (`DAY` | `WEEK` | `MONTH`).
- **Response `200` (`SellerRevenueData.java`):** `{ range, currency: "VND", summary, buckets[] }`.

### 3.4 `GET /api/v1/seller/payouts`
- **Query params:** `page`, `size`, `status` (tùy chọn).
- **Response `200` (`SellerPayoutData.java`):** Danh sách `{ payout_id, amount, bank_account_snapshot, status, requested_at, completed_at, failure_reason }`.

### 3.5 Các endpoint đang bị Gate theo `ADR-003` (trả `404` trên `main`)
- `POST /api/v1/seller/payouts`: **Đang khóa** — giải ngân tự động theo chu kỳ quyết toán T+2. FE Live ẩn nút rút tiền thủ công.
- `GET /api/v1/seller/revenue/export`: **Đang khóa** — FE Live ẩn nút tải báo cáo doanh thu để không gọi endpoint 404.

---

## 4. Quản trị Tài chính Sàn (`Admin*Controller.java`)

Tất cả các endpoint dưới đây yêu cầu vai trò **`FINANCE_OPS`**.

### 4.1 Biểu phí & Thuế (`GET/PUT /api/v1/admin/fees`, `GET/PUT /api/v1/admin/taxes`)
- **GET Response `200` (`AdminFeeConfigData.java` / `AdminTaxConfigData.java`):**
  Danh sách `{ id, scope ("PLATFORM" | "CATEGORY"), category_id (UUID | null), rate_bps, effective_from, note, created_by, created_at }`.
- **PUT Request (`AdminFeeConfigRequest.java` / `AdminTaxConfigRequest.java`, yêu cầu `X-MFA-Step-Up`):**
  ```json
  {
    "scope": "PLATFORM",
    "category_id": null,
    "rate_bps": 500,
    "effective_from": "2026-12-21T00:00:00Z",
    "note": "Cập nhật biểu phí hoa hồng sàn"
  }
  ```

### 4.2 Đối soát VNPAY (`GET /api/v1/admin/payments/reconciliation`)
- **Query params:** `page` (mặc định `1`), `size` (mặc định `20`).
- **Response `200` (`AdminPaymentReconciliationData.java`):**
  - `data[]`: `{ payment_id, provider, local_status, provider_status (lowercase), amount, match, checked_at }`
  - `meta`: `{ request_id, page, size, total, total_pages, mismatch_count }`

### 4.3 Quyết toán Cửa hàng (`AdminSettlementController.java`)
- **`GET /api/v1/admin/settlements`** *(không nhận query phân trang)*:
  Trả `List<AdminSettlementBatchData>`: `{ id, period_start, period_end, status, shop_count, total_gross, total_commission, total_tax, total_net, total_released, total_held, created_at, closed_at, last_error }`.
- **`GET /api/v1/admin/settlements/{batchId}`** (`batchId` là UUID):
  Trả `AdminSettlementDetailData` gồm các trường tổng quan trên + `items[]` (`{ id, batch_id, shop_id, wallet_id, gross, commission, tax, net, released_amount, held_amount, status ("PENDING" | "COMPLETED" | "FAILED"), posting_id, created_at, lines[] }`).
- **`POST /api/v1/admin/settlements/{batchId}/retry`** (yêu cầu `X-MFA-Step-Up`):
  Trả `{ batch_id, status, retried_item_count }`.

### 4.4 Báo cáo Tổng quan & Xuất tệp (`AdminFinanceSummaryController.java`)
- **`GET /api/v1/admin/finance/summary`** *(không nhận `from`/`to`)*: Trả ảnh chụp tích lũy toàn sàn `AdminFinanceSummaryData` kèm `as_of`.
- **`GET /api/v1/admin/finance/summary/export`** *(không nhận `from`/`to`/`format`)*: Trả `{ download_url: "/api/v1/admin/finance/summary/exports/{token}", expires_at }`.
- **`GET /api/v1/admin/finance/summary/exports/{token}`**: Yêu cầu Bearer token (`FINANCE_OPS`), FE tải bằng `apiClient.get(path, { responseType: 'blob' })` rồi kích hoạt tải file từ `Blob` URL.

---

## 5. Mã lỗi chuẩn (`GlobalRestExceptionHandler.java`)

Toàn bộ mã lỗi dưới đây đã được ánh xạ sang thông báo tiếng Việt thân thiện tại [shared/utils/error-registry.js](file:///d:/di_hoc/taca_ecommerce/shared/utils/error-registry.js):

- **Xác thực & Quyền:** `AUTH_MFA_REQUIRED` (`401`), `PAYMENT_UNAUTHENTICATED` (`401`), `PAYMENT_FORBIDDEN` (`403`).
- **Thanh toán & Hoàn tiền:** `PAYMENT_INVALID_INPUT` (`400`), `UNSUPPORTED_PAYMENT_METHOD` (`400`), `INVALID_VNPAY_SIGNATURE` (`400`), `PAYMENT_NOT_FOUND` (`404`), `PAYMENT_ATTEMPT_NOT_FOUND` (`404`), `PAYMENT_AMOUNT_MISMATCH` (`409`), `PAYMENT_IDEMPOTENCY_CONFLICT` (`409`), `REFUND_AMOUNT_INVALID` (`409`), `REFUND_STATE_INVALID` (`409`), `REFUND_NOT_FOUND` (`404`), `REFUND_AMOUNT_MISMATCH` (`409`), `REQUEST_ALREADY_PROCESSING` (`409`).
- **Ví, Quyết toán & Báo cáo:** `WALLET_NOT_FOUND` (`404`), `SETTLEMENT_BATCH_NOT_FOUND` (`404`), `SETTLEMENT_BATCH_INVALID_STATE` (`409`), `FINANCE_EXPORT_NOT_FOUND` (`404`), `MISSING_REQUIRED_PARAMETER` (`400`), `MISSING_REQUIRED_HEADER` (`400`).
