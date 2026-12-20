# Auth & User Service API Specification

> **Dịch vụ Upstream:** `user-auth-service` (Repo BE: `ecommerce-taca/user-auth-service@main`)  
> **Prefix Gateway:** `/api/v1/auth/**`, `/api/v1/users/**`, `/api/v1/locations/**`, `/api/v1/shops/**`, `/api/v1/seller/**`, `/api/v1/admin/**`  
> **Quy chuẩn chung:** Toàn bộ Request/Response JSON dùng `snake_case`, bọc trong envelope `{ data, meta }` (hoặc `{ error: { code, message, details } }` khi lỗi). Mọi yêu cầu từ Frontend đi qua API Gateway (`/api/v1`), không gọi trực tiếp port nội bộ.

---

## 1. Xác Thực, Google OAuth & Phục Hồi Mật Khẩu (`/api/v1/auth/**`)

### 1.1 `POST /api/v1/auth/signup`
- **Quyền:** Public
- **Body:** `{ email, password, full_name, phone? }`
  - `password`: 12–72 ký tự (không tự ý `.trim()`).
  - `phone`: định dạng E.164 Việt Nam (`+84...`) khi cung cấp.
- **Response `201`:** `{ data: { user, tokens? } }`. Khi `user.email_verified === false`, tài khoản cần xác thực email qua link `/verify?t=<token>` (TTL mặc định **30 phút**).

### 1.2 `POST /api/v1/auth/signin`
- **Quyền:** Public
- **Body:** `{ identifier, password, remember_me? }` (`identifier`: email hoặc SĐT `+84...`; `password`: 1–72 ký tự).
- **Response `200`:** `{ data: { user, tokens: { token_type, access_token, refresh_token, expires_in } } }`.
- **Response `403/428` (`AUTH_MFA_REQUIRED` / `RBAC_MFA_REQUIRED`):** Đối với Admin bật 2FA, BE trả `error.details: { challenge_id, methods: ["TOTP", "RECOVERY_CODE"], expires_at }` (khi `RESET_REQUIRED` chỉ trả `["RECOVERY_CODE"]`).

### 1.3 `POST /api/v1/auth/refresh` & `POST /api/v1/auth/signout`
- **`POST /api/v1/auth/refresh`**: Body `{ refresh_token }` → xoay vòng refresh token, trả `{ data: { tokens } }`.
- **`POST /api/v1/auth/signout`**: Authenticated. Body `{ refresh_token?, all_sessions? }` → trả `204` / `200`. Luôn gọi ngay cả khi không còn `refresh_token` cục bộ để thu hồi phiên trên máy chủ.

### 1.4 Xác Thực Email & Số Điện Thoại
- **`POST /api/v1/auth/email/verify`**: Body `{ token }` → trả `{ data: { user_id, email_verified: true, verified_at } }`. Frontend hỗ trợ cả 2 route `/verify` và `/verify-email` (đọc query `?t=` hoặc `?token=`).
- **`POST /api/v1/auth/email/resend`**: Yêu cầu Bearer access token của phiên chờ xác thực → gửi lại email xác thực (giới hạn tần suất `AUTH_RESEND_LIMIT_EXCEEDED`).
- **`POST /api/v1/auth/phone/request-otp`**: Authenticated. Body `{ phone }` (`+84...`) → trả `{ data: { challenge_id, expires_in } }`.
- **`POST /api/v1/auth/phone/verify-otp`**: Authenticated. Body `{ challenge_id, otp }` → xác nhận SĐT 6 số.

### 1.5 Google OAuth & Liên Kết Danh Tính
- **`POST /api/v1/auth/google`**: Public. Body `{ id_token }` → đăng nhập/đăng ký bằng Google Identity Services. Nếu email trùng tài khoản đã có chưa liên kết, BE trả `409 AUTH_GOOGLE_LINK_REQUIRED`.
- **`POST /api/v1/auth/identities/google/link`**: Authenticated. Body `{ id_token }` → liên kết tài khoản Google vào tài khoản Taca hiện tại (`409 AUTH_GOOGLE_IDENTITY_LINKED` nếu Google đã gắn với tài khoản khác).

### 1.6 Quên, Đặt Lại & Đổi Mật Khẩu
- **`POST /api/v1/auth/password/forgot`**: Public. Body `{ identifier }` (email hoặc SĐT `+84...`).
- **`POST /api/v1/auth/password/reset`**: Public. Body `{ token, new_password }` (12–72 ký tự).
- **`POST /api/v1/auth/password/change`**: Authenticated. Body `{ current_password, new_password }` (không `.trim()`).

### 1.7 Xác Thực 2 Lớp (2FA TOTP & Step-Up MFA — Admin)
- **`POST /api/v1/auth/2fa/setup`**: Admin Authenticated → trả `{ data: { setup_id, issuer, account, otpauth_uri, expires_at } }`. Trả `409 AUTH_MFA_ALREADY_ENABLED` nếu đã bật 2FA.
- **`POST /api/v1/auth/2fa/step-up/check`**: Admin Authenticated →
  - `200 { data: { step_up_valid: true } }` nếu phiên Step-Up còn hiệu lực.
  - `428 RBAC_MFA_REQUIRED` với `details: { challenge_id, methods, expires_at }` khi cần nhập OTP.
  - `428 RBAC_MFA_REQUIRED` với `details: null` khi Admin **chưa bật 2FA** (cần thiết lập 2FA trước).
- **`POST /api/v1/auth/2fa/verify`**: Body `{ purpose: "LOGIN"|"ENROLL"|"STEP_UP", method: "TOTP"|"RECOVERY_CODE", code, challenge_id?, setup_id? }`.
  - `LOGIN`: trả `{ data: { tokens } }` (sau đó gọi `GET /users/me`).
  - `ENROLL`: trả `{ data: { status: "ENABLED", recovery_codes: [...] } }`.
  - `STEP_UP`: trả `{ data: { step_up_token } }` để truyền vào header **`X-MFA-Step-Up`** cho các thao tác quản trị nhạy cảm.

---

## 2. Hồ Sơ Người Dùng, Địa Chỉ & Danh Mục Hành Chính

### 2.1 Hồ Sơ Cá Nhân (`/api/v1/users/me`)
- **`GET /api/v1/users/me`**: Trả `{ id, email, email_verified, full_name, phone, phone_verified, date_of_birth, roles, status, ... }`.
- **`PUT /api/v1/users/me`**: Body `{ full_name, phone?, date_of_birth? }`.
  - `phone`: `+84...` hoặc `null` để xóa SĐT.
  - `date_of_birth`: `YYYY-MM-DD`, người dùng phải đủ **14 tuổi** tính theo ngày UTC (nếu sai trả `400 PROFILE_INVALID`).

### 2.2 Sổ Địa Chỉ Giao Hàng (`/api/v1/users/me/addresses`)
- **`GET /api/v1/users/me/addresses`**: Danh sách địa chỉ (tối đa **20 địa chỉ** — vượt giới hạn trả `ADDRESS_LIMIT_REACHED`).
- **`POST /api/v1/users/me/addresses`**: Strict DTO `{ recipient, phone, line1, line2?, postal_code?, country_code: "VN", province_code, ward_code, is_default }`.
- **`PUT /api/v1/users/me/addresses/{addressId}`**: Cùng strict DTO như trên. Không cho bỏ chọn `is_default` trên địa chỉ mặc định duy nhất (`409 ADDRESS_DEFAULT_REQUIRED`).
- **`DELETE /api/v1/users/me/addresses/{addressId}`**: Không thể xóa địa chỉ mặc định cuối cùng (`409 ADDRESS_DEFAULT_REQUIRED`).

### 2.3 Danh Mục Hành Chính Việt Nam (`/api/v1/locations/vn/**`)
- **`GET /api/v1/locations/vn/provinces`**: Danh sách tỉnh/thành phố (34 tỉnh/thành chuẩn).
- **`GET /api/v1/locations/vn/provinces/{provinceCode}/wards`**: Danh sách phường/xã thuộc tỉnh/thành.

### 2.4 Yêu Thích & Theo Dõi Shop
- **`GET /api/v1/users/me/favorites?page=1&size=20`**, **`POST /api/v1/users/me/favorites`**, **`DELETE /api/v1/users/me/favorites/{productId}`**, **`GET /api/v1/users/me/favorites/contains?product_ids=...`**
- **`GET /api/v1/shops/{shopId}`**, **`GET /api/v1/shops/{shopId}/followers/count`**, **`POST /api/v1/shops/{shopId}/follow`**, **`DELETE /api/v1/shops/{shopId}/follow`**, **`GET /api/v1/users/me/following`**

---

## 3. Kênh Người Bán: Đăng Ký, Onboarding 4 Bước & KYC (`/api/v1/seller/**`)

> **Lưu ý trạng thái:** `ShopStatus` gồm `DRAFT`, `ACTIVE`, `SUSPENDED`. `KycStatus` gồm `DRAFT`, `PENDING`, `NEEDS_INFO`, `APPROVED`, `REJECTED`, `EXPIRED`.  
> Các API `PUT /seller/onboarding/*` chỉ cho phép sửa khi gian hàng đang ở trạng thái `DRAFT` (khi đã `ACTIVE`, FE hiển thị tab Kho & Ngân hàng ở chế độ chỉ xem).

- **`POST /api/v1/users/register-seller`**: Tạo gian hàng `DRAFT`. Body `{ name, business_name, tax_code, slug?, description? }`.
- **`GET /api/v1/seller/onboarding`**: Lấy tiến độ Onboarding (`current_step`, `steps[]`, `shop_status`, `kyc_status`, `blockers[]`).
- **`PUT /api/v1/seller/onboarding/profile`**: Bước 1 — `{ name, business_name, tax_code, description? }` (bắt buộc đầy đủ `tax_code`).
- **`POST /api/v1/seller/onboarding/kyc/documents/presign`**: Bước 2a — Xin URL tải lên S3/MinIO. Body `{ document_type, filename, content_type, size_bytes, sha256 }`.
  - `document_type`: `BUSINESS_REGISTRATION` (bắt buộc), `TAX_CERTIFICATE`, `BANK_STATEMENT`, `AUTHORIZATION_LETTER`.
  - `content_type`: chỉ `application/pdf`, `image/jpeg`, `image/png` (tối đa `10 MiB`, `sha256` 64 ký tự hex chuẩn FIPS 180-4).
- **`POST /api/v1/seller/onboarding/kyc/documents/{documentId}/complete`**: Bước 2b — Xác nhận sau khi `PUT` tệp thành công.
- **`DELETE /api/v1/seller/onboarding/kyc/documents/{documentId}`**: Xóa tài liệu KYC (chỉ khả dụng khi hồ sơ chưa khóa `PENDING`/`APPROVED`).
- **`PUT /api/v1/seller/onboarding/warehouse`**: Bước 3 — `{ warehouse_name, contact_name, contact_phone, address, carrier_preferences, cod_enabled }`.
- **`PUT /api/v1/seller/onboarding/bank`**: Bước 4 — `{ bank_code, bank_name, account_number, account_holder }`.
  - **Danh mục ngân hàng BE hiện chấp nhận (`MockBankCatalogAdapter.java`)**: `NCB` (`Ngân hàng Quốc Dân (NCB - VNPAY Sandbox)`) và `MOCK_BANK` (`Mock Bank`).
- **`POST /api/v1/seller/onboarding/kyc/submit`**: Nộp hồ sơ KYC xét duyệt (yêu cầu hoàn tất đủ 4 bước trên server).
- **`GET /api/v1/seller/shop`** & **`PUT /api/v1/seller/shop`**: Xem và cập nhật thông tin hiển thị gian hàng (`{ name, description }`; `logo_object_key` hiện chưa bật trên BE).

---

## 4. Cổng Quản Trị: KYC, Phân Quyền RBAC & Audit Logs (`/api/v1/admin/**`)

### 4.1 Ma Trận Quyền RBAC (`V012__seed_rbac_baseline.sql`)
- **`KYC_READ` (`GET /admin/shops/kyc`, `GET /admin/shops/{shopId}/kyc`)**: `SUPER_ADMIN`, `RISK_MANAGER`.
- **`KYC_REVIEW` (`POST /admin/shops/{shopId}/kyc/review`)**: `SUPER_ADMIN`, `RISK_MANAGER` (**bắt buộc header `X-MFA-Step-Up`**).
- **`ROLE_READ` (`GET /admin/users/{userId}/roles`)**: `SUPER_ADMIN`, `SUPPORT_VIEWER`.
- **`ROLE_ASSIGN` & `USER_SUSPEND` (`PATCH /admin/users/{userId}/roles`, `PATCH /admin/users/{userId}/status`)**: Duy nhất **`SUPER_ADMIN`** (**bắt buộc header `X-MFA-Step-Up`**).
- **`GET /admin/audit-logs`**: `SUPER_ADMIN`, `RISK_MANAGER`, `SUPPORT_VIEWER` (`CATALOG_ADMIN` và `FINANCE_OPS` không có quyền trên `user-auth-service`).

### 4.2 Endpoints Quản Trị
- **`GET /api/v1/admin/shops/kyc`**: Query `{ status?: "PENDING"|"NEEDS_INFO"|"APPROVED"|"REJECTED"|"EXPIRED", q?, page, size }`. Mỗi bản ghi trả `{ shop_id, shop_name, owner_user_id, kyc_case_id, status, submitted_at, document_count, age_hours }`.
- **`GET /api/v1/admin/shops/{shopId}/kyc`**: Chi tiết gian hàng, `kyc_case` và danh sách `documents[]` kèm `download_url`.
- **`POST /api/v1/admin/shops/{shopId}/kyc/review`**: Header `X-MFA-Step-Up`. Body `{ decision: "APPROVED"|"NEEDS_INFO"|"REJECTED", reason }`.
  - Khi `decision` là `NEEDS_INFO` hoặc `REJECTED`, `reason` bắt buộc **10–1.000 ký tự**. Chỉ thẩm định được hồ sơ ở trạng thái `PENDING`.
- **`GET /api/v1/admin/users/{userId}/roles`**: Tra cứu danh sách `assignments[]` của một `userId` (UUID).
- **`PATCH /api/v1/admin/users/{userId}/roles`**: Header `X-MFA-Step-Up`. Body `{ action: "GRANT"|"REVOKE", role, shop_id?, reason }`.
  - Chỉ cho phép gán/thu hồi `SELLER_STAFF` (kèm UUID `shop_id`) và 5 vai trò Admin (`SUPER_ADMIN`, `RISK_MANAGER`, `CATALOG_ADMIN`, `FINANCE_OPS`, `SUPPORT_VIEWER`). `BUYER` và `SELLER` do hệ thống quản lý tự động (gửi lên sẽ trả `400 RBAC_INVALID_ROLE`).
- **`PATCH /api/v1/admin/users/{userId}/status`**: Header `X-MFA-Step-Up`. Body `{ status: "ACTIVE"|"SUSPENDED", reason }`.
- **`GET /api/v1/admin/audit-logs`**: Query `{ target_type?: "USER"|"SHOP"|"KYC"|"ROLE", actor_user_id?, target_id?, from?, to?, page, size }`.
