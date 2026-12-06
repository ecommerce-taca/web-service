# 04 — Danh mục thành phần đã gỡ bỏ & hợp nhất (Removed and Consolidated Features)

## 1. File đã xóa (Dead / Non-persisted Features)

| Đường dẫn file đã xóa | Lý do gỡ bỏ | Phương án thay thế / Hợp nhất |
| :--- | :--- | :--- |
| `apps/seller/src/features/settings/components/tabs/BrandingTab.jsx` | UI tĩnh mẫu (banner/màu sắc), không có endpoint Backend lưu cấu hình thương hiệu shop | Gỡ bỏ khỏi Settings để giữ đúng phạm vi `GET/PUT /seller/shop` |
| `apps/seller/src/features/settings/components/tabs/ShippingTab.jsx` | Trùng cấu hình COD/vận chuyển với `WarehouseTab`, nút Lưu ở `SettingsPage` không gọi xử lý lưu cho tab này | Hợp nhất lựa chọn COD & đối tác vận chuyển (`GHTK`, `GHN`, `SPX`) vào `WarehouseTab.jsx` dùng `updateOnboardingWarehouse` |
| `apps/seller/src/features/settings/components/tabs/NotificationsTab.jsx` | Toggle thông báo giả trên state cục bộ, không có API lưu cấu hình | Gỡ bỏ hoàn toàn |
| `apps/seller/src/features/settings/components/tabs/PermissionsTab.jsx` | Danh sách thành viên tĩnh giả định, Backend `user-auth-service` chưa hỗ trợ sub-account Seller | Gỡ bỏ hoàn toàn |

## 2. Chức năng / Thành phần dư thừa đã loại bỏ trong từng màn hình

| Vị trí | Thành phần / Hành vi đã loại bỏ | Lý do |
| :--- | :--- | :--- |
| `ProductsPage.jsx` | Trạng thái `PENDING_APPROVAL`, `REJECTED` và nhãn `"Gửi duyệt"` / `"Nộp duyệt lại"` | Product Catalog Service chỉ có `DRAFT`, `ACTIVE`, `INACTIVE`, `BLOCKED`, `ARCHIVED` |
| `BasicInfoStep.jsx` & `SkuMatrixStep.jsx` & `SkuMatrixRow.jsx` | Input chỉnh sửa tồn kho giả và nút `Kho nhanh` trong editor Catalog | `Product-Catalog-Service` không nhận trường tồn kho trong DTO tạo/sửa SPU/SKU; thay bằng ghi chú dẫn hướng sang mục **Kho hàng** |
| `OrderDetailModal.jsx` | Nút `Chat với buyer` gọi `window.alert(...)` | Chưa có tính năng Seller Chat trong hệ thống (`DashboardPage` cũng bỏ link `/chat`) |
| `CreateVoucherModal.jsx` | Phạm vi `SPECIFIC_SPU` (không có SPU picker), `GROUP`, `CUSTOM_USERS` (danh sách 3 user cứng + `alert()`), nút `Lưu nháp` chỉ đóng modal mà không lưu | Tránh tạo kỳ vọng chức năng giả không hoạt động |
| `InventoryPage.jsx` | Khởi tạo `FALLBACK_PRODUCT_TITLES` trong Live mode | Ngăn rò rỉ tên iPhone/MacBook mẫu khi chạy API thật |
| `FinancePage.jsx` | Dữ liệu fallback `SELLER_MOCK_DATA.finance`, chart cột cứng tháng 8/2026 | Đảm bảo số dư, đối soát và biểu đồ phản ánh đúng response thực từ API |
| Toàn bộ `apps/seller/src/**/*.jsx` | `window.confirm`, `window.alert`, mật khẩu/OTP điền sẵn, quick-fill sandbox công khai ngoài Mock mode, Unicode giả icon, thuật ngữ kỹ thuật (`§`, `.md`, `ADR-003`, `X-MFA-Step-Up`, `API:`) | Chuẩn hóa trải nghiệm SaaS thực tế và an toàn |
