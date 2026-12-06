# 01 — Phân tích hiện trạng Seller Portal (Current State Analysis)

## 1. Phạm vi & Ngữ cảnh đối chiếu
- **Frontend Workspace:** `apps/seller/src` (TACA Ecommerce Monorepo Micro-Frontend, nhánh `feature/inventory-integration`, base commit `85c453d`).
- **Tài liệu & Backend đối chiếu (`org:ecommerce-taca`):**
  - `user-auth-service` (`main@5193bf8db25c3e73ecbf32476c5144b40297a963`)
  - `Product-Catalog-Service` (`develop@b638f68cc8aea4e7b7bd24bf7d89fba920cb2675`)
  - `inventory-services` (`develop@1e6ee2197945e8e558f7d9088bbf9222ace6aad2`)
  - `payment-wallet-service` (`main@859b7b1eb5d9fb27492c391373549d6931df5e1c`)
  - `shipment-service` (`develop@6e487f02c892366aa868ddc68e42560cbd59e5a1`)
  - `order-commerce-service` (`main` — repository chỉ có `README.md`, dùng `docs/api/services/order-commerce.md` làm tham chiếu)
  - `rating-comment-service` (`develop` — `ReplyService` ném `NotImplementedException`)
  - `docs` (`main@ff3f1db4ad8c2d8f5c836d59c14758f6c8c778f6`)

## 2. Các nhóm vấn đề tồn đọng trước khi tinh chỉnh

### 2.1. Dữ liệu giả / Hardcoded rò rỉ ra UI thực tế
- **Layout & Header (`SellerLayout.jsx`, `SellerHeader.jsx`, `SellerLoginModal.jsx`):** Tên cửa hàng/nhân sự mặc định `'Minh Anh'`, slug cứng `shop_apple_001`, đường dẫn cứng `localhost:5173`, mật khẩu đăng nhập điền sẵn trong modal.
- **Dashboard (`DashboardPage.jsx`):** Dùng số liệu và biểu đồ tĩnh hoặc lệch khóa metric (`m1`/`m2` vs `rev`/`ord`), điều hướng tới route không tồn tại (`/chat`).
- **Sản phẩm (`ProductEditorModal.jsx`):** Form tạo mới điền sẵn mặc định kiểu iPhone (`SPU-NEW`, `29.490.000`, `256GB/512GB/1TB`, `Titan tự nhiên`), tự chọn danh mục `dien-thoai`.
- **Tồn kho (`InventoryPage.jsx`):** Hạt giống `FALLBACK_PRODUCT_TITLES` nạp sẵn ngay cả khi chạy chế độ Live API; modal `StockAdjustModal.jsx` mặc định điền `10`.
- **Đơn hàng (`OrderDetailModal.jsx`):** Hiển thị cứng tên `'Nguyễn Minh Anh · Taca Gold · 42 đơn'`, địa chỉ `'28 Nguyễn Huệ...'`, `'29.490.000 ₫'`, `'Kho sau đơn: 37 sản phẩm'` thay vì gọi API chi tiết đơn hàng.
- **Tài chính (`FinancePage.jsx`, `WithdrawModal.jsx`):** Khi API trả thiếu hoặc đang tải, rơi về `SELLER_MOCK_DATA.finance` (số liệu tháng 8/2026), biểu đồ cột cứng `01/08..30/08`, bảng lịch sử rút tiền tĩnh, `WithdrawModal` điền sẵn `'20.000.000'`, OTP `'123456'`, nút "Toàn bộ số dư" gán cứng `'42800000'`.

### 2.2. Sai lệch hợp đồng Backend & UI
- **Product Catalog:** `ProductsPage.jsx` hiển thị trạng thái `PENDING_APPROVAL` và `REJECTED` cùng nút `"Gửi duyệt"` dù BE `ProductRepository.findSellerProducts` chỉ hỗ trợ `DRAFT | ACTIVE | INACTIVE | BLOCKED | ARCHIVED`; sort chỉ gửi `'newest'` thay vì các key BE hỗ trợ (`updated_at:asc`, `created_at:asc|desc`, `title:asc|desc`). `ProductEditorModal.jsx` cho nhập tồn kho ở Bước 1 & Bước 3 dù DTO BE không nhận tồn kho tại Product Catalog.
- **Voucher (`CreateVoucherModal.jsx`):** Ô input `"Ngân sách / Lượt dùng"` bị bind vào chuỗi `estimatedBudget` (`"300.000.000 ₫ / 1.000"`), khiến việc gõ số làm biến dạng `usageLimit`; có các nút phạm vi `SPECIFIC_SPU`, `GROUP`, `CUSTOM_USERS` với danh sách user giả và `alert()`.
- **Settings (`SettingsPage.jsx`):** Gồm 7 tab nhưng 4 tab (`BrandingTab`, `ShippingTab`, `NotificationsTab`, `PermissionsTab`) là giao diện tĩnh không có endpoint lưu trữ, `ShippingTab` không lưu được dữ liệu do nút Save nằm ngoài tab hợp lệ.
- **Payment & Wallet:** `docs/api/services/payment-wallet.md` mô tả `/wallet/balance`, `/transactions`, `/revenue/report`, `/withdraw` trong khi code `payment-wallet-service` thực tế phục vụ `GET /api/v1/seller/wallet`, `GET /api/v1/seller/revenue` (bắt buộc `from`, `to`, `granularity`) và `GET /api/v1/seller/wallet/ledger`.

### 2.3. Kỹ thuật UI, Trợ năng & Nhất quán
- Còn dùng `window.alert`, `window.confirm`, emoji/ký tự Unicode (`⏳`, `🎉`, `⚠️`, `📋`, `＋`, `⌕`, `←`, `→`, `▴`, `▾`) thay cho `lucide-react` và `ConfirmDialog`.
- Sử dụng một số class Tailwind v4 (`shadow-2xs`, `backdrop-blur-xs`, `rounded-xs`) trên dự án Tailwind v3, gây mất hiệu ứng đổ bóng/mờ nền.
- Chuỗi kỹ thuật nội bộ lọt ra giao diện người bán (`(ACTIVE)`, `(DISABLED)`, `v{version}`, `§2.23`, `§3.8`, `Mock Mode`, `ADR-003`, `X-MFA-Step-Up`, `(API: GET /seller/orders/...)`).
