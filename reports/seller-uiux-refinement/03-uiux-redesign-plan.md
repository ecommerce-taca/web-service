# 03 — Kế hoạch tinh chỉnh UI/UX Seller Portal (UI/UX Redesign Plan)

## 1. Mục tiêu thiết kế
- Thống nhất phong cách SaaS E-commerce tối giản, dễ quét thông tin, khoảng thở hợp lý, không nhồi nhét bảng điều khiển bằng thông tin kỹ thuật nội bộ.
- Đảm bảo 100% biểu tượng dùng `lucide-react`, loại bỏ ký tự Unicode/emoji giả icon.
- Tuân thủ tuyệt đối Tailwind CSS v3 và design tokens hiện có (`rounded-card`, `border-taca-border`, `shadow-sm`).
- Bắt buộc đủ 4 trạng thái UI (`Loading`, `Success`, `Empty`, `Error` kèm Retry) trên mọi màn hình dữ liệu.

## 2. Kế hoạch chia 6 Track thực thi

1. **Track A — Shell, Header, Navigation & Shared Modals:**
   - Tạo `ConfirmDialog.jsx` dùng `Modal` và `Button` từ `@taca/ui-components`.
   - Làm sạch `SellerLayout.jsx`, `SellerHeader.jsx`, `SellerNav.jsx`, `StatusBadge.jsx`, `SellerLoginModal.jsx`, `SellerPolicyModal.jsx`, `useSellerRealtimeStatus.js`, `seller-realtime.service.js`, `VIETNAM_BANK_CATALOG` trong `seller-shop.api.js`.
2. **Track B — Seller Dashboard (`DashboardPage.jsx`):**
   - Thống nhất tính KPI từ dữ liệu thật (`getRevenue`, `getWallet`, `getSellerOrders`, `getProducts`, `getSellerInventory`).
   - Biểu đồ 7 ngày dựng từ `revenue.buckets`, danh sách việc cần xử lý bỏ `/chat`, nút tải báo cáo gọi `exportRevenue`.
3. **Track C — Onboarding & Shop Settings:**
   - `OnboardingPage` và 4 step (`ProfileStep`, `KycStep`, `WarehouseStep`, `BankStep`): giữ đúng validation & payload DTO của `user-auth-service`, bỏ dữ liệu sandbox công khai và mã tham chiếu tài liệu.
   - `SettingsPage`: gom về 3 tab có API lưu thật (`Hồ sơ gian hàng`, `Kho lấy hàng & Vận chuyển`, `Tài khoản ngân hàng`), bổ sung cảnh báo chưa lưu (`isDirty`).
4. **Track D — Products & Inventory:**
   - `ProductsPage` & `ProductEditorModal` + steps + `ProductImportModal`: sort theo BE, phân trang, xuất file giữ filter hiện tại, bỏ trạng thái không tồn tại, form tạo mới sạch mặc định và dùng `ConfirmDialog` khi đóng/lưu trữ.
   - `InventoryPage` & `StockAdjustModal`: loại bỏ seed sản phẩm giả ở live mode, ẩn noise UUID/version và dùng nhãn nghiệp vụ tiếng Việt tự nhiên.
5. **Track E — Orders & Shipment:**
   - `OrdersPage`: đồng bộ query `?tab=`, thêm lọc theo khoảng ngày, sắp xếp, phân trang, checkbox xử lý hàng loạt có `ConfirmDialog`, Error state.
   - `OrderDetailModal`, `PrepareShipmentModal`, `CancelOrderModal`: đồng bộ dữ liệu chi tiết qua `getSellerOrderById`, bỏ dữ liệu giả và chuỗi API nội bộ.
6. **Track F — Vouchers & Finance:**
   - `VouchersPage`, `CreateVoucherModal`, `EditVoucherModal`: thêm lọc loại giảm giá, sort, phân trang, `ConfirmDialog` khi dừng voucher, sửa lỗi ô nhập `usageLimit`, dùng date picker chuẩn.
   - `FinancePage`, `WithdrawModal`: gỡ toàn bộ dữ liệu mock fallback tháng 8/2026 khỏi màn live, dựng chart & bảng đối soát từ API `wallet`/`revenue`/`ledger`/`payouts`, chặn rút vượt số dư khả dụng và bỏ mã OTP điền sẵn.
