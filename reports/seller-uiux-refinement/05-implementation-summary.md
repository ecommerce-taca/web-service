# 05 — Tổng hợp triển khai (Implementation Summary)

## 1. Thống kê thay đổi mã nguồn
- **Tạo mới (2 file mã nguồn + 8 file báo cáo):**
  - `apps/seller/src/components/common/ConfirmDialog.jsx`
  - `tests/seller-refinement.unit.test.mjs`
- **Xóa (4 file dead code):**
  - `apps/seller/src/features/settings/components/tabs/BrandingTab.jsx`
  - `apps/seller/src/features/settings/components/tabs/NotificationsTab.jsx`
  - `apps/seller/src/features/settings/components/tabs/PermissionsTab.jsx`
  - `apps/seller/src/features/settings/components/tabs/ShippingTab.jsx`
- **Cập nhật (44 file trong `apps/seller/src`):**
  - Layout & Common: `ConfirmDialog.jsx`, `SellerLoginModal.jsx`, `SellerPolicyModal.jsx`, `StatusBadge.jsx`, `SellerHeader.jsx`, `SellerLayout.jsx`, `SellerNav.jsx`, `useSellerRealtimeStatus.js`, `seller-realtime.service.js`, `seller-shop.api.js`.
  - Dashboard: `DashboardPage.jsx`.
  - Onboarding & Settings: `OnboardingPage.jsx`, `OnboardingAlerts.jsx`, `OnboardingStepper.jsx`, `ProfileStep.jsx`, `KycStep.jsx`, `WarehouseStep.jsx`, `BankStep.jsx`, `SettingsPage.jsx`, `SettingsSidebarNav.jsx`, `ShopInfoTab.jsx`, `WarehouseTab.jsx`, `PaymentTab.jsx`.
  - Products & Inventory: `ProductsPage.jsx`, `seller-product.api.js`, `ProductEditorModal.jsx`, `ProductImportModal.jsx`, `BasicInfoStep.jsx`, `AttributesStep.jsx`, `SkuMatrixStep.jsx`, `SkuMatrixRow.jsx`, `AddAttributeModal.jsx`, `InventoryPage.jsx`, `StockAdjustModal.jsx`.
  - Orders: `OrdersPage.jsx`, `OrderDetailModal.jsx`, `PrepareShipmentModal.jsx`, `CancelOrderModal.jsx`, `seller-order.api.js`.
  - Vouchers & Finance: `VouchersPage.jsx`, `CreateVoucherModal.jsx`, `EditVoucherModal.jsx`, `seller-voucher.api.js`, `FinancePage.jsx`, `WithdrawModal.jsx`.

## 2. Tóm tắt thay đổi trọng tâm theo từng Track
- **Track A (Core Shell & Shared):** Thay thế `BrandLogo`, biểu tượng `lucide-react`, ẩn `quickDemoLogin` khi không ở Mock mode, xóa `localhost:5173`, bổ sung `NCB` nâng tổng số ngân hàng lên 10+ trong `VIETNAM_BANK_CATALOG`.
- **Track B (Dashboard):** Tính KPI thật từ `wallet`, `revenue.summary`, `orders`, `products`, `inventory`, biểu đồ cột từ `revenue.buckets`, tải CSV qua `sellerFinanceApi.exportRevenue`.
- **Track C (Onboarding & Settings):** Tách rạch ròi lỗi mạng/401 khỏi `NOT_REGISTERED`, kiểm tra `tax_code`, SĐT VN, `account_number`, checkbox `confirm_account_name`, cảnh báo `isDirty`, tích hợp `getShopFollowersCount` và hợp nhất Settings thành 3 tab.
- **Track D (Products & Inventory):** Hỗ trợ `sort` theo Catalog BE (`updated_at:desc|asc`, `created_at:desc|asc`, `title:asc|desc`), phân trang server, giữ filter khi xuất Excel, bỏ trạng thái thừa, cập nhật `version` chính xác sau `replaceSkus` trước khi `publishProduct`, không tự chọn sẵn danh mục/dữ liệu mẫu khi tạo mới, gỡ `FALLBACK_PRODUCT_TITLES` khỏi Live mode trong `InventoryPage` và để rỗng ô nhập mặc định của `StockAdjustModal`.
- **Track E (Orders):** Đồng bộ tab từ URL `?tab=`, thêm lọc ngày, sắp xếp, phân trang, checkbox xử lý hàng loạt có `ConfirmDialog`, gọi `getSellerOrderById` trong `OrderDetailModal`, ghép `customNote` vào `reason` khi hủy đơn.
- **Track F (Vouchers & Finance):** Thêm lọc loại giảm giá, sort, phân trang, `ConfirmDialog` khi dừng voucher, sửa lỗi ô nhập `usageLimit`, dùng date picker chuẩn; ở Finance sử dụng dữ liệu `wallet`, `revenue.summary`, `revenue.buckets`, `getPayouts()`, sổ cái có lọc loại bút toán và phân trang, kiểm tra `numericAmount <= availableBalance` trong `WithdrawModal` và truyền `bank_summary` từ `getShopProfile()`.
