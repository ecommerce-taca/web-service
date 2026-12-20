# Đặc Tả Xác Thực & Phân Quyền (Authentication & Authorization)

> **Phạm vi:** Cơ chế quản lý danh tính, phân quyền và bảo mật phiên đăng nhập trên toàn bộ nền tảng Taca Ecommerce.  
> **Nguồn đối chiếu:** `ecommerce-taca/docs/auth-user-docs` và `shared/utils/security.js`.

---

## 1. Kiến Trúc Xác Thực JWT

Toàn bộ hệ thống sử dụng cơ chế xác thực không trạng thái (Stateless Authentication) dựa trên chuẩn **JSON Web Token (JWT)** với thuật toán mã hóa bất đối xứng **RS256**:

```text
  [Client] (Buyer / Seller / Admin)
     │
     ├── 1. POST /api/v1/auth/signin { identifier, password, remember_me? }
     ▼
  [API Gateway] ──(Proxy)──► [Auth & User Service]
                                  │
                                  ├─ Xác thực mật khẩu (Argon2id/Bcrypt)
                                  ├─ Tạo cặp access_token + refresh_token
                                  ▼
  [Client] ◄────── Nhận { data: { user, tokens: { access_token, refresh_token } } }
     │
     ├── 2. Mọi Request kế tiếp kèm Header:
     │      Authorization: Bearer <access_token>
     ▼
  [API Gateway]
     │
     ├─ Xác thực chữ ký RS256 qua JWKS public key nội bộ (tốc độ < 1ms)
     ├─ Giải mã Claims: User ID, Roles, Permissions, Shop Scope
     ├─ Gán các header bảo mật: X-User-ID, X-User-Roles
     ▼
  [Microservices Upstream] (Order, Product, Payment...)
```

---

## 2. Cấu Trúc Token Payload (Claims Contract)

### 2.1 Access Token Claims
Access Token có thời hạn ngắn (mặc định **15 phút**) để giảm thiểu rủi ro khi bị rò rỉ:

```json
{
  "iss": "https://auth.taca.vn",
  "aud": "taca-ecommerce-api",
  "sub": "usr-01912f31-7a1b-7c12",
  "email": "seller.demo@taca.vn",
  "roles": ["SELLER"],
  "permissions": [
    "PRODUCT_CREATE",
    "PRODUCT_UPDATE",
    "ORDER_FULFILL",
    "WALLET_WITHDRAW"
  ],
  "shop_id": "shp-01912f31-99aa",
  "kyc_status": "APPROVED",
  "exp": 1792000900,
  "iat": 1792000000,
  "jti": "tok-01912f31-uuid"
}
```

### 2.2 Refresh Token Flow & Tự Động Làm Mới Phiên
- Refresh Token có thời hạn dài (**7 ngày**) và chỉ được dùng duy nhất để gọi endpoint `POST /api/v1/auth/refresh`.
- **Cơ chế Silent Refresh trong `shared/utils/create-api-client.js`**:
  1. Khi Access Token hết hạn, API Gateway trả về `401` (không kích hoạt refresh cho lỗi nghiệp vụ như `AUTH_INVALID_CREDENTIALS`, `AUTH_MFA_REQUIRED`, `CART_UNAUTHENTICATED`).
  2. Axios response interceptor đồng bộ khóa làm mới token đa tab (Cross-Tab Lock), kiểm tra JWT `sub` để tránh ghi đè chéo khi đổi tài khoản (`User A → Guest → User B`).
  3. Gọi `POST /api/v1/auth/refresh` với `{ refresh_token }` để nhận cặp token mới.
  4. Phát lại (Replay) tất cả các request trong hàng đợi với `access_token` mới.
  5. Chỉ đăng xuất cục bộ khi máy chủ xác nhận refresh token hết hạn/không hợp lệ (`401`/`403`); không xóa nhầm phiên trên lỗi mạng hoặc `5xx` tạm thời.

---

## 3. Ma Trận Phân Quyền (Role-Based Access Control - RBAC)

Hệ thống định nghĩa 4 cấp độ vai trò chính:

| Vai Trò | Quyền Hạn Trong Hệ Thống | Không Gian Làm Việc |
| :--- | :--- | :--- |
| **GUEST** (Chưa đăng nhập) | - Xem danh mục sản phẩm, tìm kiếm, xem trang chủ<br>- Thêm sản phẩm vào giỏ hàng cục bộ (Local Cart) | `apps/buyer` |
| **BUYER** (Khách hàng) | - Quản lý hồ sơ cá nhân, sổ địa chỉ nhận hàng<br>- Đặt hàng, thanh toán VNPAY QR, quản lý đơn hàng đã mua<br>- Viết đánh giá sản phẩm, lưu voucher, bấm theo dõi shop | `apps/buyer` |
| **SELLER** (Nhà bán hàng) | - Hoàn tất Onboarding 4 bước và nộp hồ sơ KYC<br>- Đăng bán và chỉnh sửa ma trận biến thể sản phẩm SKU<br>- Xác nhận đơn hàng, bàn giao vận chuyển, in vận đơn<br>- Quản lý số dư ví, gửi yêu cầu rút tiền về tài khoản ngân hàng | `apps/seller` |
| **ADMIN** (Quản trị viên) | - Thẩm định hồ sơ định danh KYC nhà bán (duyệt / từ chối)<br>- Quản lý tài khoản, khóa/mở tài khoản, phân quyền vai trò<br>- Cấu hình tỷ lệ phí sàn, bảng thuế khấu trừ<br>- Chạy đối soát lô thanh toán (Settlement Batches)<br>- Tra cứu nhật ký kiểm toán hệ thống (Audit Logs) | `apps/admin` |

> **Nguyên tắc bảo mật**: Việc ẩn/hiện nút bấm trên giao diện React chỉ phục vụ mục đích trải nghiệm người dùng (UX). **Toàn bộ quyết định cấp quyền thực tế nằm ở API Gateway và Microservices**.

---

## 4. Xác Thực Hai Yếu Tố (Two-Factor Authentication - 2FA & Step-Up MFA)

Áp dụng bắt buộc cho các tài khoản Quản trị viên (`SUPER_ADMIN`, `RISK_MANAGER`, `CATALOG_ADMIN`, `FINANCE_OPS`, `SUPPORT_VIEWER`) khi đăng nhập và thực hiện thao tác nhạy cảm:

1. **Khởi tạo 2FA (`POST /api/v1/auth/2fa/setup`)**:
   - Backend sinh `setup_id` và `otpauth_uri` chuẩn RFC 6238 TOTP (trả `409 AUTH_MFA_ALREADY_ENABLED` nếu đã bật).
   - Client hiển thị khóa bí mật cục bộ (tuyệt đối không gửi `otpauth_uri` lên dịch vụ tạo QR bên thứ ba).
2. **Kích hoạt 2FA (`POST /api/v1/auth/2fa/verify` với `purpose: "ENROLL"`)**:
   - Nhập mã TOTP 6 chữ số → nhận danh sách `recovery_codes` hiển thị một lần duy nhất.
3. **Xác thực Step-Up MFA trước thao tác nhạy cảm**:
   - Gọi `POST /api/v1/auth/2fa/step-up/check`:
     - Nếu phiên Step-Up còn hiệu lực: nhận `200 { data: { step_up_valid: true } }`.
     - Nếu cần nhập mã: nhận `428 RBAC_MFA_REQUIRED` kèm `details: { challenge_id, methods, expires_at }` (hoặc `details: null` nếu tài khoản chưa bật 2FA).
   - Gọi `POST /api/v1/auth/2fa/verify` với `purpose: "STEP_UP"` → nhận `step_up_token`.
   - Đính kèm header **`X-MFA-Step-Up: <step_up_token>`** cho các thao tác nhạy cảm: **Thẩm định KYC**, **Cấp/Thu hồi vai trò**, **Đình chỉ/Khôi phục tài khoản**, **Điều chỉnh phí/thuế/hoàn tiền/quyết toán**.

---

## 5. Quy Chuẩn Bảo Mật Mã Nguồn Phía Client

- **Không hardcode**: Không lưu giữ mật khẩu, API key bí mật, chữ ký HMAC hoặc private key trong source code JavaScript.
- **Che giấu nhật ký**: Tuyệt đối không `console.log()` mã OTP, mật khẩu người dùng hoặc chuỗi Token đầy đủ.
- **Xóa sạch phiên khi Đăng xuất**: Gọi `POST /auth/signout` đồng thời xóa sạch token trong bộ nhớ Client và giỏ hàng tạm.
