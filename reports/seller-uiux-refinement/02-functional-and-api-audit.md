# 02 — Kiểm toán chức năng & API (Functional and API Audit)

## 1. Bảng phân loại quyết định chức năng Seller

| Khu vực / Chức năng | Thực trạng trước audit | Căn cứ BE / Tài liệu | Quyết định xử lý |
| :--- | :--- | :--- | :--- |
| Tổng quan (`DashboardPage`) | Thiếu Error/Empty state, `aq-` dẫn sang `/chat` chết | `payment-wallet-service`, `order-commerce.md`, `Product-Catalog-Service`, `inventory-services` | **Giữ & Tối ưu**: Nối KPI thực, chart từ `revenue.buckets`, xuất báo cáo thực, bỏ route `/chat` |
| Onboarding 4 bước (`OnboardingPage`) | Tự điền VNPAY sandbox công khai, lỗi KYC doc nuốt lỗi | `user-auth-service` (`UpdateSellerShopRequest`, `UpdateSellerWarehouseRequest`, `UpdateSellerBankRequest`) | **Giữ & Tối ưu**: Tách lỗi tải/network khỏi 404 chưa đăng ký, chuẩn hóa địa chỉ Province/Ward, `ConfirmDialog` xóa tài liệu |
| Cài đặt (`SettingsPage`) | 7 tab trong đó 4 tab không có BE | `user-auth-service` (`GET/PUT /seller/shop`, `GET /shops/{id}/followers/count`) | **Hợp nhất & Gỡ bỏ**: Còn 3 tab thật (`Hồ sơ gian hàng`, `Kho lấy hàng & Vận chuyển`, `Tài khoản ngân hàng`) |
| Sản phẩm (`ProductsPage`, `ProductEditorModal`) | Có `PENDING_APPROVAL`/`REJECTED`, input tồn kho giả trong Catalog, defaults iPhone | `Product-Catalog-Service` (`SellerProductController`, `SellerSkuController`, `SellerMediaController`, `SellerPublishController`) | **Giữ & Chuẩn hóa**: Bỏ status không tồn tại, bổ sung Sort/Pagination BE, bỏ input stock giả, sửa tracking `version` |
| Tồn kho (`InventoryPage`, `StockAdjustModal`) | Lọt `FALLBACK_PRODUCT_TITLES`, hiện UUID/version rác, mặc định `10` | `inventory-services` (`GET /seller/inventory`, `PATCH /seller/inventory/{skuId}/adjust`) | **Giữ & Tinh gọn**: Chỉ seed title mẫu trong Mock mode, bỏ jargon BE, default modal rỗng |
| Đơn hàng (`OrdersPage` & Modals) | Detail modal toàn số liệu cứng, thiếu date filter/sort/pagination | `docs/api/services/order-commerce.md`, `shipment-service` | **Giữ & Nâng cấp**: Đồng bộ `?tab=`, filter ngày + sort + pagination + bulk checkbox với `ConfirmDialog`, gọi `getSellerOrderById` |
| Khuyến mãi (`VouchersPage` & Modals) | Input ngân sách hỏng, chọn user giả (`CUSTOM_USERS`), nút Lưu nháp chết | `seller-voucher.api.js` (giữ nguyên endpoint contract) | **Giữ & Sửa lỗi**: Thêm filter loại giảm/sort/pagination, `<input type="date">`, sửa ô `usageLimit`, bỏ phần giả |
| Ví & Doanh thu (`FinancePage`, `WithdrawModal`) | Rơi về mock tháng 8/2026, chart cứng, Withdraw không chặn vượt số dư | `payment-wallet-service` (`GET /seller/wallet`, `/seller/revenue`, `/seller/wallet/ledger`) | **Giữ & Đấu nối thật**: Dùng `revenue.summary` & `revenue.buckets`, filter ngày + ledger, kiểm tra số dư khả dụng |
| Quản lý Đánh giá (Reply) | Chưa có tab ở Seller | `rating-comment-service` `ReplyService` ném `NotImplementedException` | **Không thêm**: Chờ BE triển khai scope shop |

## 2. Khác biệt phát hiện giữa Tài liệu và Backend thực tế
1. `docs/api/services/payment-wallet.md` ghi đường dẫn `/wallet/balance`, `/transactions`, `/revenue/report`, `/withdraw` trong khi `payment-wallet-service` (`main@859b7b1eb`) dùng:
   - `GET /api/v1/seller/wallet`
   - `GET /api/v1/seller/revenue` (`from`, `to`, `granularity`)
   - `GET /api/v1/seller/wallet/ledger` (`page`, `size`, `from`, `to`, `type`)
   - Chưa có controller cho `POST/GET /seller/payouts` và `GET /seller/revenue/export` (tầng service `seller-finance.api.js` đã xử lý fallback 404 sang lịch quyết toán T+2 và xuất CSV phía client).
2. `order-commerce-service` (`main`) trên GitHub hiện chỉ có `README.md`, nên toàn bộ endpoint/method/payload trong `seller-order.api.js` và `seller-voucher.api.js` được giữ nguyên 100%, chỉ chuẩn hóa lớp parse response và mở rộng bộ lọc hợp lệ.
